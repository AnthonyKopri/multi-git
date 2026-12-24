// Whether an auto-select rule is about a repository.
//
// A rule is a piece of an address, such as `github.com/acme/`, and Git writes
// one address in several ways:
//
//   https://github.com/acme/web.git
//   ssh://git@github.com/acme/web.git
//   git@github.com:acme/web.git
//
// Looking for the rule in the remote as it was written made the answer depend
// on the form. `github.com/acme/` never matched the last one, because of its
// colon, and nothing said so: the account was not selected, and pushing with
// the wrong one raised no warning.
//
// So the remote is spelled out in each form and the rule is looked for in all
// of them. The remote rather than the rule, because a remote has a grammar and
// a rule is whatever somebody typed: `:acme/` and `jane@github.com` are rules
// too, and taking those apart would change what they mean.

/** `scheme://user@`, the host, a port, and the path. */
const URL_REMOTE = /^([a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?)(\[[^\]]*\]|[^/:]*)(?::\d*)?(.*)$/;

/**
 * `user@`, the host, and the path after a colon. Git reads a remote this way
 * only when no slash comes before the colon, and takes a single letter there
 * for a Windows drive.
 */
const SCP_REMOTE = /^((?:[^/\\@:]*@)?)(\[[^\]]*\]|[^/\\@:]{2,}):(.*)$/;

/** The part of a rule that says how to connect rather than where to. */
const CONNECTION = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:git@)?/;

interface Spelling {
  text: string;
  /** Where the host lies in `text`: a dot separates names in there, not after. */
  hostStart: number;
  hostEnd: number;
}

/** The remote as written, then its bare address with a slash and with a colon. */
function spellings(remote: string): { written: Spelling; address: Spelling[] } {
  const [, before = '', host = '', path = ''] =
    URL_REMOTE.exec(remote) ?? SCP_REMOTE.exec(remote) ?? [];

  const written = {
    text: remote,
    hostStart: before.length,
    hostEnd: before.length + host.length
  };

  if (host === '') {
    // A folder on this computer has no other spelling.
    return { written, address: [] };
  }

  const repository = path.replace(/^[/:]+/, '').replace(/(?:\.git)?\/*$/, '');

  return {
    written,
    address: ['/', ':'].map((separator) => ({
      text: `${host}${separator}${repository}.git`,
      hostStart: 0,
      hostEnd: host.length
    }))
  };
}

/**
 * Whether `piece` is in the address without cutting a name in two.
 *
 * `acme` is not in `github.com/acme-labs`, although its letters are. That is a
 * different owner, and picking an account for it would be a wrong answer given
 * with confidence.
 */
function names({ text, hostStart, hostEnd }: Spelling, piece: string): boolean {
  const separates = (index: number): boolean => {
    const char = text.charAt(index);
    const inHost = index >= hostStart && index < hostEnd;

    if (char === '.') {
      // `gitlab.company.example` is three names, `web.github.io` is one, and
      // the `.git` at the end belongs to none.
      return inHost || /^\.git\/*$/.test(text.slice(index));
    }

    if (char === '-') {
      // The SSH alias `github.com-work` still names github.com. A real host
      // has no hyphen after its last dot, so `git.acme-labs.example` is safe.
      return (
        inHost &&
        text.slice(hostStart, index).includes('.') &&
        !text.slice(index, hostEnd).includes('.')
      );
    }

    // An empty character is either end of the address. The tilde is how
    // SourceHut writes an owner.
    return char === '' || '/\\:@~'.includes(char);
  };

  for (let start = text.indexOf(piece); start !== -1; start = text.indexOf(piece, start + 1)) {
    const end = start + piece.length;

    if (
      (separates(start - 1) || separates(start)) &&
      (separates(end - 1) || separates(end))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Whether the rule text `match` picks out the repository at `remoteUrl`.
 *
 * Case never matters. A rule with a user, a port or only a scheme in it says
 * more than an address does, so it is held to the remote as written.
 */
export function ruleMatchesRemote(match: string, remoteUrl: string): boolean {
  const rule = match.trim().toLowerCase();
  if (rule === '') {
    return false;
  }

  const { written, address } = spellings(remoteUrl.trim().toLowerCase());
  const place = rule.replace(CONNECTION, '');

  return (
    names(written, rule) || (place !== '' && address.some((spelling) => names(spelling, place)))
  );
}
