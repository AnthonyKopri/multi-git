// Removes known secrets from anything that might be logged or shown.
//
// The values this exists for are passphrases, AskPass responses, host tokens,
// and private-key material. They reach a command as an argument, on stdin, or
// in the environment, and they come back out in the command's own error
// messages — `ssh-add` echoing the key it failed to load, `gh` quoting the
// token it rejected. Redacting only the arguments would miss every one of
// those, so this runs over stdout, stderr, and the recorded argv alike.

import { withoutSignIn } from '../git/remote';

export const REDACTED = '***';

/**
 * `scheme://`, and then everything up to the last `@` before a space, a quote
 * or the next address. `https//` and `https:/` are what a typo makes of one.
 *
 * Stopping at the next address also keeps this linear, which matters because a
 * server can put any text it likes into what Git prints.
 */
const BEFORE_AT =
  /(?<![a-z0-9+-])([a-z][a-z0-9+-]{0,20}:\/\/|https?(?::\/|;?\/\/))((?:(?!:\/\/|https?(?::\/|;?\/\/))[^\s"<>])*)@/gi;

/** HTTP and FTP, also as the end of a longer name or with a letter missing. */
const TAKES_TOKEN_AS_NAME = /^(?:[htps]*t[htps]*|.*(?:ht|f)tps?)\W*$/i;

/** A host and the start of a path. An `@` after that belongs to the path. */
const HOST_AND_PATH =
  /^(?:[^:@/?#]+|(?:localhost|(?=[^:@/?#]*\.)[^:@/?#]+|\[[^\]@]*\]):\d+)\//i;

/** Over SSH a name without a password is part of the address. */
const SSH_NAME_ONLY = /^ssh:\/\/[^:@/?#]+@[^@/?#]*\//i;

/**
 * Takes the sign-in out of every address in a text, such as Git's own output.
 *
 * Nobody registers these as a secret: `https://name:token@host/…` is simply how
 * a remote is written down. A sign-in always ends with an `@`, so everything in
 * front of the last one goes, unless that is plainly a host and a path.
 */
export function redactSignIns(text: string): string {
  if (!text.includes('@')) {
    return text;
  }

  return text.replace(BEFORE_AT, (found: string, scheme: string, before: string) => {
    const canBeSignIn = TAKES_TOKEN_AS_NAME.test(scheme) || /^[^@/?#]*:/.test(before);
    return canBeSignIn && !HOST_AND_PATH.test(before) ? `${scheme}${REDACTED}@` : found;
  });
}

/**
 * One address, given to a command as an argument, without its sign-in.
 *
 * Stricter than `redactSignIns`, because all of it is known to be an address:
 * a query goes too, since it can carry a token, and when it is not clear where
 * the sign-in ends, nothing of the address is shown.
 */
export function redactAddress(address: string): string {
  const clean = withoutSignIn(address);

  if (clean === address || SSH_NAME_ONLY.test(address)) {
    return address;
  }
  if (clean === null) {
    return REDACTED;
  }
  return address
    .replace(/:\/\/[^/?#]*@/, `://${REDACTED}@`)
    .replace(/\?.*$/s, `?${REDACTED}`);
}

/**
 * Secrets worth acting on.
 *
 * Empty strings would match at every position, and a secret made only of
 * asterisks would match the placeholder and make replacement non-idempotent —
 * which matters because the streaming redactor rewrites its buffer repeatedly.
 */
function usableSecrets(secrets: readonly string[]): string[] {
  const usable = secrets.filter((secret) => secret !== '' && !REDACTED.includes(secret));

  // Longest first, so a secret that contains another is replaced whole rather
  // than left as `***fix` after the shorter one is substituted inside it.
  return [...new Set(usable)].sort((a, b) => b.length - a.length);
}

/** Replaces every occurrence of every secret. Safe to apply more than once. */
export function redactText(text: string, secrets: readonly string[]): string {
  let result = text;

  for (const secret of usableSecrets(secrets)) {
    // split/join is a literal replace: no regex escaping to get wrong.
    result = result.split(secret).join(REDACTED);
  }

  return result;
}

export function redactArgs(
  args: readonly string[],
  secrets: readonly string[]
): readonly string[] {
  if (secrets.length === 0) {
    return args;
  }

  return args.map((arg) => redactText(arg, secrets));
}

/**
 * Redacts a stream that arrives in pieces.
 *
 * A secret split across two chunks — routine, since chunk boundaries fall
 * wherever the pipe buffer filled — matches neither piece on its own. This
 * holds back the last `longest - 1` characters until more arrives, so the
 * boundary is never where a match is decided.
 *
 * The held-back tail is kept already-redacted. Because replacement is
 * idempotent, re-running it over the joined buffer cannot re-expose anything,
 * and any unreplaced text left in the tail is at most a partial secret.
 */
export class StreamRedactor {
  private readonly secrets: readonly string[];
  private readonly holdback: number;
  private buffer = '';

  constructor(secrets: readonly string[]) {
    this.secrets = usableSecrets(secrets);
    this.holdback = this.secrets.reduce((longest, secret) => {
      return Math.max(longest, secret.length - 1);
    }, 0);
  }

  /** Returns the portion safe to emit now. May be empty. */
  push(chunk: string): string {
    if (this.secrets.length === 0) {
      return chunk;
    }

    this.buffer = redactText(this.buffer + chunk, this.secrets);

    const cut = Math.max(0, this.buffer.length - this.holdback);
    const emit = this.buffer.slice(0, cut);
    this.buffer = this.buffer.slice(cut);

    return emit;
  }

  /** Returns whatever is still held back. Call once, at end of stream. */
  flush(): string {
    const remaining = this.buffer;
    this.buffer = '';
    return remaining;
  }
}
