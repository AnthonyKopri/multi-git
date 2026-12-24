// The way back for what an operation moved: the branch it ran on.
//
// A merge, a rebase or a reset moves the branch that is checked out, and both
// Restore and the one-click undo put that branch back. By then another one can
// be checked out. Resetting whatever is there would take the commits and the
// files of a branch that had no part in it, so what happens here depends on
// where the branch on record is now:
//
//   - Checked out here: a hard reset, which takes the index and the files along.
//   - Not checked out: only the branch moves, and nothing you are standing on.
//   - Checked out in another worktree: refused. The files there would stay
//     behind and read as changes that nobody made.
//
// With no branch on record HEAD was detached, and no branch may move in its
// place. Only a HEAD that is detached now can be put back.
import { commitish, refArg } from '../git/args';
import { runGitCommand } from '../git/run';
import type { GitResult } from '../git/run';
import { listWorktrees } from '../git/worktrees';
import { HttpError } from '../middleware/error-handler';
import { movedBack, shortRef } from '../../shared/move-back';
import type { MoveBackPlan } from '../../shared/move-back';
import { reason } from './bring-back';
import { captureRecoveryPoint, forgetRecoveryPoint } from './recovery';

const HEADS = 'refs/heads/';

const FIELD = '\x1f';

/** A ref, and the commit an operation found it at. `HEAD` means a detached one. */
export interface RecordedPosition {
  ref: string;
  oid: string;
}

/**
 * Full name of the branch checked out here, or null on a detached HEAD.
 *
 * Git prints nothing for a detached HEAD and fails when it cannot tell, and
 * that failure is passed on: a hard reset lands on whatever this names, so not
 * knowing must never pass for detached.
 */
export async function checkedOutBranch(repoPath: string): Promise<string | null> {
  const { stdout } = await runGitCommand(repoPath, ['branch', '--show-current']);
  const name = stdout.trim();
  return name === '' ? null : `${HEADS}${name}`;
}

/**
 * Where a ref is now, or null when it does not exist.
 *
 * An alias, which people leave behind when they rename a branch, answers with
 * the branch it stands for: that is the one that would move.
 */
async function readRef(repoPath: string, name: string): Promise<RecordedPosition | null> {
  const { stdout } = await runGitCommand(repoPath, [
    'for-each-ref',
    `--format=%(refname)${FIELD}%(objectname)${FIELD}%(symref)`,
    '--',
    name
  ]);

  for (const line of stdout.split('\n')) {
    const [ref, oid, alias] = line.trim().split(FIELD);
    // Asked for `refs/heads/a`, git also lists `refs/heads/a/b`.
    if (ref === name && oid) {
      return { ref: alias || ref, oid };
    }
  }
  return null;
}

/**
 * What putting this back would do right now. Changes nothing.
 *
 * Rejects when it cannot be done from here, and says what can be done instead.
 */
export async function planMoveBack(
  repoPath: string,
  recorded: RecordedPosition
): Promise<MoveBackPlan> {
  const oid = commitish(recorded.oid);
  const short = oid.substring(0, 8);
  const current = await checkedOutBranch(repoPath);

  if (recorded.ref === 'HEAD') {
    if (current !== null) {
      throw new HttpError(
        `No branch was checked out when this was recorded, so there is no branch to put back. The one you are on, ${shortRef(current)}, stays as it is. To return to ${short}, create a branch there.`,
        409
      );
    }

    const { stdout } = await runGitCommand(repoPath, ['rev-parse', 'HEAD']);
    return { ref: 'HEAD', oid, from: stdout.trim(), current, movesFiles: true };
  }

  const found = await readRef(repoPath, recorded.ref);
  const ref = found?.ref ?? recorded.ref;
  const from = found?.oid ?? null;
  const name = shortRef(ref);

  if (ref === current) {
    return { ref, oid, from, current, movesFiles: true };
  }

  // Where file names ignore case, `git checkout Main` works on "main" and leaves
  // HEAD on that spelling. The two are one branch there and two branches
  // elsewhere, so what differs only in case is never taken for either.
  const isSpelledLike = (branch: string): boolean => branch.toLowerCase() === ref.toLowerCase();

  if (current !== null && isSpelledLike(current)) {
    throw new HttpError(
      `You are on ${shortRef(current)}, and this was recorded on ${name}. Those can be one and the same branch, so nothing was moved. Switch to ${name} first.`,
      409
    );
  }

  const holder = (await listWorktrees(repoPath)).find(
    (worktree) => worktree.branch !== undefined && isSpelledLike(worktree.branch)
  );
  if (holder) {
    throw new HttpError(
      `${name} is checked out in another worktree, at ${holder.path}, so it cannot be moved from here. Switch that worktree to another branch or remove it first, or create a branch at ${short} instead.`,
      409
    );
  }

  if (from === oid) {
    throw new HttpError(`${name} is already at ${short}, so there is nothing to put back.`, 409);
  }

  return { ref, oid, from, current, movesFiles: false };
}

/** Moves a ref that is checked out nowhere, or creates it again when it is gone. */
async function moveRef(repoPath: string, { ref, oid, from }: MoveBackPlan): Promise<GitResult> {
  try {
    if (!ref.startsWith(HEADS)) {
      return await runGitCommand(repoPath, ['update-ref', refArg(ref, 'Ref'), oid]);
    }

    // `git branch` rather than update-ref, because it refuses a branch that a
    // worktree is rebasing or bisecting. HEAD is detached for as long as that
    // takes, so the listing of worktrees does not name the branch.
    return await runGitCommand(repoPath, [
      'branch',
      ...(from === null ? [] : ['--force']),
      refArg(ref.slice(HEADS.length), 'Branch name'),
      oid
    ]);
  } catch (error) {
    throw new HttpError(`${shortRef(ref)} could not be put back: ${reason(error)}`, 409);
  }
}

export interface MoveBackOptions {
  /** What the recovery point recorded first is called. */
  label: string;
  /** Whether to record one before a hard reset as well. */
  recordReset: boolean;
  /** Refuse to touch the files, because the user was told that they stay. */
  keepFiles: boolean;
}

export interface MoveBackResult extends GitResult {
  /** Full name of what moved. */
  ref: string;
  /** What happened, as a sentence, so that every client says the same. */
  label: string;
}

/**
 * Puts it back. The caller holds the repository lock.
 *
 * What that means is worked out again here, not taken from the question that
 * was asked before: another branch can have been checked out in between.
 */
export async function moveBack(
  repoPath: string,
  recorded: RecordedPosition,
  options: MoveBackOptions
): Promise<MoveBackResult> {
  const plan = await planMoveBack(repoPath, recorded);

  if (plan.movesFiles && options.keepFiles) {
    throw new HttpError(
      `${shortRef(plan.ref)} has been checked out since you were asked, so this would reset your files too. Nothing was changed.`,
      409
    );
  }

  // A branch that is gone has no position to return to, so nothing is recorded
  // before it is created again.
  const point = (plan.movesFiles ? options.recordReset : plan.from !== null)
    ? await captureRecoveryPoint(repoPath, {
        operation: 'restore',
        label: options.label,
        ...(plan.movesFiles ? {} : { movedRef: plan.ref })
      })
    : null;

  try {
    const { stdout, stderr } = plan.movesFiles
      ? await runGitCommand(repoPath, ['reset', '--hard', plan.oid])
      : await moveRef(repoPath, plan);
    return { ref: plan.ref, label: movedBack(plan), stdout, stderr };
  } catch (error) {
    // A ref moves or it does not, so a refusal leaves nothing to return from. A
    // hard reset can stop half-way, and then the point is worth keeping.
    if (point !== null && !plan.movesFiles) {
      await forgetRecoveryPoint(repoPath, point.id);
    }
    throw error;
  }
}
