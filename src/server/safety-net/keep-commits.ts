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

/** The end of 2099, for a point without an expiry. */
const NO_EXPIRY = 4_102_444_799;

/** The user is waiting for the operation this runs ahead of. */
const TIMEOUT_MS = 30_000;

/** What git before 2.30 says to several transactions in one process. */
const ONE_AT_A_TIME = /transaction is closed|unknown command/;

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

/** Writes these reflogs in one process, all with the latest date among them. */
async function write(repoPath: string, keepers: readonly Keeper[]): Promise<void> {
  const updates = keepers.flatMap(({ ref, oids }) => oids.map((oid) => `update ${ref} ${oid}\n`));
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
          GIT_COMMITTER_NAME: 'Multi-Git',
          GIT_COMMITTER_EMAIL: 'recovery@multi-git.invalid',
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
 * Has git keep the commits a point names.
 *
 * One process, however many commits there are. It throws when git refuses.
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
    // In a partial clone git would otherwise ask the remote for them.
    envOverrides: { GIT_NO_LAZY_FETCH: '1' }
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
