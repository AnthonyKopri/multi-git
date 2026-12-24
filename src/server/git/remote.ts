// Recognises the remote URL shapes this app can rewrite between SSH and HTTPS.
import type { ParsedRemote } from '../../shared/git-types';

export function isLikelyHttpRemote(remoteUrl: string | null | undefined): boolean {
  if (!remoteUrl) {
    return false;
  }

  return /^https?:\/\//i.test(remoteUrl.trim());
}

/**
 * Classifies a remote URL. URLs with embedded credentials, a custom SSH user
 * or port, or a non-URL path are reported as 'other' with null fields, so the
 * protocol toggle never rewrites something it cannot round-trip safely.
 */
export function parseRemoteUrl(remoteUrl: string | null | undefined): ParsedRemote | null {
  if (!remoteUrl || typeof remoteUrl !== 'string') {
    return null;
  }

  const trimmed = remoteUrl.trim();

  const httpsMatch = trimmed.match(/^https?:\/\/([^/@:]+)\/(.+?)(\.git)?\/?$/i);
  if (httpsMatch?.[1] && httpsMatch[2]) {
    return { protocol: 'https', host: httpsMatch[1].toLowerCase(), repoPath: httpsMatch[2] };
  }

  // scp-like syntax: git@host:owner/repo.git
  const scpMatch = trimmed.match(/^git@([^/:]+):(.+?)(\.git)?$/i);
  if (scpMatch?.[1] && scpMatch[2]) {
    return { protocol: 'ssh', host: scpMatch[1].toLowerCase(), repoPath: scpMatch[2] };
  }

  // ssh:// URLs: only the plain git@host form, with no port, is toggle-safe.
  const sshUrlMatch = trimmed.match(/^ssh:\/\/git@([^/:]+)\/(.+?)(\.git)?\/?$/i);
  if (sshUrlMatch?.[1] && sshUrlMatch[2]) {
    return { protocol: 'ssh', host: sshUrlMatch[1].toLowerCase(), repoPath: sshUrlMatch[2] };
  }

  return { protocol: 'other', host: null, repoPath: null };
}

/** The same repository addressed over the other protocol, or null if unknown. */
export function getToggledRemoteUrl(remoteUrl: string | null | undefined): string | null {
  const parsed = parseRemoteUrl(remoteUrl);
  if (!parsed?.host || !parsed.repoPath) {
    return null;
  }

  if (parsed.protocol === 'https') {
    return `git@${parsed.host}:${parsed.repoPath}.git`;
  }
  if (parsed.protocol === 'ssh') {
    return `https://${parsed.host}/${parsed.repoPath}.git`;
  }

  return null;
}

/** What stands between a scheme and a path when it is only a host and a port. */
const HOST = /^(?:\[[0-9a-f:.]+\]|[^:[\]]*)(?::\d*)?$/i;

/**
 * What is neither a path nor `git@host:owner/repo`, although it is not written
 * as an address with a scheme either, such as `https//…` without its colon. A
 * mistyped address still has its token in it.
 */
const MISTYPED =
  /^(?!file:)(?:.*:\/\/|.*\/\/.*@|\s*(?:https?|ftps?)[:/]|[^/\\]*:[^/\\]*@)/is;

/**
 * The schemes in which the name in front of the host says whose account it is.
 * AWS writes a region in the place of the scheme, and a profile as the name.
 */
const NAMES_AN_ACCOUNT =
  /^(?:ssh|git|ssh\+git|(?:git|svn)\+ssh|sftp|rsync|codecommit|[a-z]{2}(?:-[a-z]+)+-\d+)$/i;

/**
 * An address without the sign-in that can be written into it, for anywhere an
 * address is kept or shown after its remote has gone.
 *
 * `https://name:token@host/…` is how a token ends up in a repository's config,
 * and some hosts take the token in the place of the name. Over HTTP all of that
 * goes, and so does a query, which can carry one too. Over SSH the name is part
 * of the address, as in `ssh://git@host/…`, and only a password goes.
 *
 * Null when it is not clear where the sign-in ends. A `/` or an `@` in a token
 * has to be escaped, and where it was not, the rest of the token looks like a
 * host or a path. The same goes for a name in a scheme that is not known here,
 * which can be a mistyped `https`.
 */
export function withoutSignIn(remoteUrl: string): string | null {
  // `gcrypt::ssh://…`: what follows the name of a remote helper is an address.
  const helper = /^[\w+.-]+::/.exec(remoteUrl)?.[0];
  if (helper !== undefined) {
    const address = withoutSignIn(remoteUrl.slice(helper.length));
    return address === null ? null : `${helper}${address}`;
  }

  const parts = /^(?!file:)([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(.*)$/is.exec(remoteUrl);
  if (!parts) {
    return MISTYPED.test(remoteUrl) ? null : remoteUrl;
  }

  const [, scheme = '', authority = '', path = ''] = parts;
  const at = authority.lastIndexOf('@');
  const host = authority.slice(at + 1);
  // An `@` can belong to the path, as in `/~shop/web@2.git`. After a colon it
  // can also end a sign-in, such as the one of a second address in there.
  const isInPath = at === -1 && path.startsWith('/') && !/:.*@/s.test(`${host}${path}`);

  if (!HOST.test(host) || (path.includes('@') && !isInPath)) {
    return null;
  }
  if (/^(?:https?|ftps?)$/i.test(scheme)) {
    return `${scheme}://${host}${path.replace(/[?#].*$/s, '')}`;
  }

  const [name = ''] = authority.slice(0, Math.max(at, 0)).split(':');
  if (!NAMES_AN_ACCOUNT.test(scheme) && (name !== '' || path.includes('?'))) {
    return null;
  }
  return `${scheme}://${name === '' ? '' : `${name}@`}${host}${path}`;
}

/** The `owner` of `owner/repo`, when the remote is one this app understands. */
export function ownerFromRemote(remoteUrl: string | null | undefined): string | null {
  const owner = parseRemoteUrl(remoteUrl)?.repoPath?.split('/')[0]?.trim();
  return owner ? owner : null;
}
