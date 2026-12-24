// What keeps a recovery point's commits there for as long as the point is.
//
// A point only names commits. Once nothing else in the repository mentions one,
// git is free to clean it up, and the two weeks it allows are counted from the
// age of the commit and not from the deletion. A stash that was three weeks old
// when it was dropped is gone at the next `git gc`, which runs by itself.
//
// Git does keep every commit that a reflog mentions, which is how all the
// stashes but the newest one survive. So each point gets a reflog of its own,
// on a ref beside ORIG_HEAD instead of one under refs/. That is what sets it
// apart from a hidden ref:
//
//   * It does not turn up. `git log --all` and even `git push --mirror` look
//     under refs/ only, so deleted work is not back in the history or on a
//     server. Whoever looks for lost work, with `git log --reflog` or
//     `git fsck`, does find it.
//   * Git keeps it per worktree, in the directory that holds the journal, and
//     removes both together with the worktree.
//   * `git reflog expire --expire=now --all`, the first half of the usual way to
//     wipe a leaked secret, clears it like any other reflog.
import crypto from 'node:crypto';

import { GitError, runGitCommand } from '../git/run';
import type { RecoveryPoint } from '../../shared/recovery-types';

const OBJECT_NAME = /^[0-9a-f]{40,64}$/i;

/** Who signs for all this. Git wants a name, and it is none of the user's. */
const WHO = { name: 'Multi-Git', email: 'recovery@multi-git.invalid' };

/** The end of 2099, for a point without an expiry. */
const NO_EXPIRY = 4_102_444_799;

/** The user is waiting for the operation this runs ahead of. */
const TIMEOUT_MS = 30_000;

/** What git before 2.30 says to several transactions in one process. */
const ONE_AT_A_TIME = /transaction is closed|unknown command/;

/**
 * How many commits get an entry each. A point with more of them has them tied
 * together first.
 *
 * An entry takes git about two milliseconds, a removed remote can have thousands
 * of branches, and the user is waiting.
 */
const AN_ENTRY_EACH = 100;

/** In a partial clone git would otherwise ask the remote for what is missing. */
const NO_FETCH = { GIT_NO_LAZY_FETCH: '1' };

/** One point's private reflog. */
interface Keeper {
  ref: string;
  /** The commits it mentions, once each. */
  oids: string[];
  /**
   * The date on its entries, in seconds.
   *
   * Git drops entries by age, after 30 to 90 days. Dated by the expiry of the
   * point they last as long as it does, even when that is ten years. And where
   * Multi-Git never runs again, git lets go by itself some weeks after that.
   */
  date: number;
}

/**
 * The ref that a point's reflog belongs to.
 *
 * Capital letters and underscores only. That spelling is what makes git keep a
 * ref outside refs/ per worktree, and one digit would put it in the directory
 * that all worktrees share. Digesting the id gets there, and means that nothing
 * written in the journal reaches git as part of a name.
 */
export function keeperRef(id: string): string {
  const digest = crypto.createHash('sha256').update(id).digest('hex').slice(0, 16);
  const letters = digest.replace(/./g, (digit) =>
    String.fromCharCode(65 + Number.parseInt(digit, 16))
  );
  return `MULTI_GIT_RECOVERY_${letters}_HEAD`;
}

function keeperOf(point: RecoveryPoint): Keeper {
  const named = [...Object.values(point.refs), point.stashRef ?? ''];

  return {
    ref: keeperRef(point.id),
    oids: [...new Set(named)].filter((oid) => OBJECT_NAME.test(oid)),
    date: point.expiresAt === null ? NO_EXPIRY : Math.ceil(Date.parse(point.expiresAt) / 1000)
  };
}

/**
 * Stores one commit that has all of these as its parents, since git keeps
 * whatever leads up to a commit it keeps. Returns what is left to mention.
 *
 * Only commits may be its parents. With anything else among them git takes it
 * for damaged, complains at every clean-up and keeps none of them. A ref can also
 * name the object of a tag, and that is mentioned by itself.
 */
async function tieTogether(repoPath: string, oids: readonly string[]): Promise<readonly string[]> {
  const { stdout } = await runGitCommand(
    repoPath,
    ['rev-list', '--no-walk=unsorted', '--format=%T', '--stdin'],
    null,
    { input: `${oids.join('\n')}\n`, timeoutMs: TIMEOUT_MS, envOverrides: NO_FETCH }
  );
  // Two lines for each: "commit" with its name, and then the name of its tree.
  const found = [...stdout.matchAll(/^commit (\S+)\n(\S+)$/gm)];
  const tree = found[0]?.[2];
  if (tree === undefined) {
    return oids;
  }

  const parents = new Set(found.map((match) => match[1] as string));
  const signature = `${WHO.name} <${WHO.email}> ${Math.floor(Date.now() / 1000)} +0000`;
  const tie = await runGitCommand(repoPath, ['hash-object', '-t', 'commit', '-w', '--stdin'], null, {
    input: [
      `tree ${tree}`,
      ...[...parents].map((oid) => `parent ${oid}`),
      `author ${signature}`,
      `committer ${signature}`,
      '',
      'Keeps the commits of a Multi-Git recovery point\n'
    ].join('\n'),
    timeoutMs: TIMEOUT_MS
  });

  return [tie.stdout.trim(), ...oids.filter((oid) => !parents.has(oid))];
}

/** Writes these reflogs in one process, all with the latest date among them. */
async function write(repoPath: string, keepers: readonly Keeper[]): Promise<void> {
  const updates: string[] = [];
  for (const { ref, oids } of keepers) {
    const mentioned = oids.length > AN_ENTRY_EACH ? await tieTogether(repoPath, oids) : oids;
    updates.push(...mentioned.map((oid) => `update ${ref} ${oid}\n`));
  }
  if (updates.length === 0) {
    return;
  }

  const run = (input: string): Promise<unknown> =>
    runGitCommand(
      repoPath,
      ['update-ref', '--create-reflog', '-m', 'kept for a recovery point', '--stdin'],
      null,
      {
        input,
        timeoutMs: TIMEOUT_MS,
        envOverrides: {
          GIT_COMMITTER_NAME: WHO.name,
          GIT_COMMITTER_EMAIL: WHO.email,
          GIT_COMMITTER_DATE: `@${Math.max(...keepers.map(({ date }) => date))} +0000`
        }
      }
    );

  try {
    // A transaction for each: a ref changes at most once in one, and it takes a
    // change to get an entry into its reflog.
    await run(updates.map((update) => `start\n${update}commit\n`).join(''));
  } catch (error) {
    if (!(error instanceof GitError) || !ONE_AT_A_TIME.test(error.stderr)) {
      throw error;
    }
    for (const update of updates) {
      await run(update);
    }
  }
}

/**
 * Has git keep the commits a point names. It throws when git refuses.
 *
 * One process, or three for more than `AN_ENTRY_EACH` commits.
 */
export async function keepCommits(repoPath: string, point: RecoveryPoint): Promise<void> {
  await write(repoPath, [keeperOf(point)]);
}

/** Which of these commits git no longer has. */
async function missingCommits(
  repoPath: string,
  oids: readonly string[]
): Promise<ReadonlySet<string>> {
  const { stdout } = await runGitCommand(repoPath, ['cat-file', '--batch-check'], null, {
    input: `${oids.join('\n')}\n`,
    envOverrides: NO_FETCH
  });

  return new Set(
    stdout
      .split('\n')
      .map((line) => line.trim().split(' '))
      .flatMap(([oid, state]) => (oid !== undefined && state === 'missing' ? [oid] : []))
  );
}

/**
 * The same for points that are in the journal already: the ones an earlier
 * version recorded, and any that git refused at the time.
 *
 * What git cleaned up in the meantime cannot be kept, and does not stop the rest.
 */
export async function keepWhatIsLeft(
  repoPath: string,
  points: readonly RecoveryPoint[]
): Promise<void> {
  const keepers = points.map(keeperOf);
  const oids = [...new Set(keepers.flatMap((keeper) => keeper.oids))];
  if (oids.length === 0) {
    return;
  }

  const missing = await missingCommits(repoPath, oids);
  const left = keepers.map((keeper) => ({
    ...keeper,
    oids: keeper.oids.filter((oid) => !missing.has(oid))
  }));

  // Apart from each other, because one process dates everything it writes the
  // same, and a point without an expiry must not lend its date to the rest.
  await write(repoPath, left.filter(({ date }) => date !== NO_EXPIRY));
  await write(repoPath, left.filter(({ date }) => date === NO_EXPIRY));
}

/**
 * Stops keeping the commits of these points: of all of them, or of none when it
 * throws.
 *
 * Only the reflogs are deleted. A commit that something else still uses stays,
 * and any other is git's to clean up. A point whose commits were never kept is
 * no problem.
 */
export async function letGo(repoPath: string, points: readonly RecoveryPoint[]): Promise<void> {
  if (points.length === 0) {
    return;
  }

  await runGitCommand(repoPath, ['update-ref', '--stdin'], null, {
    input: points.map((point) => `delete ${keeperRef(point.id)}\n`).join(''),
    timeoutMs: TIMEOUT_MS
  });
}
