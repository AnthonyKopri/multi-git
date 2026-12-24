// The recovery browser: what was about to happen, and where everything was.
//
// Read-only except for four actions. Three are ways of getting back to a
// recorded position: branch from an object, bring back a branch or a stash
// that an operation removed, and restore a ref. The fourth forgets a point.
// Restoring is itself destructive, so it records a recovery point of its own
// first — undoing an undo has to be possible too.
import { Router } from 'express';

import { commitish, refArg } from '../git/args';
import { withRepoLock } from '../git/lock';
import { runGitCommand, tryGitCommand } from '../git/run';
import { readReflog } from '../git/reflog';
import {
  captureRecoveryPoint,
  findRecoveryPoint,
  forgetRecoveryPoint,
  listRecoveryPoints,
  retentionDays
} from '../safety-net/recovery';
import { bringBack, describeRemoved, recordedItems } from '../safety-net/bring-back';
import type { RecordedItem } from '../safety-net/bring-back';
import { requireRepoPath } from '../middleware/repo-path';
import { HttpError } from '../middleware/error-handler';
import { isOperationInProgress } from '../git/operation-state';

export const recoveryRouter: Router = Router();

recoveryRouter.use(requireRepoPath);

recoveryRouter.get(
  '/api/git/recovery',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const operationInProgress = await isOperationInProgress(repoPath);

    const [points, reflog] = await Promise.all([
      listRecoveryPoints(repoPath, { skipExpiry: operationInProgress }).then((recorded) =>
        describeRemoved(repoPath, recorded)
      ),
      readReflog(repoPath, { limit: 100 })
    ]);

    res.json({
      success: true,
      points,
      reflog,
      retentionDays: retentionDays(),
      operationInProgress
    });
  }
);

recoveryRouter.post(
  '/api/git/recovery/branch',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { oid, branchName } = (req.body ?? {}) as { oid?: unknown; branchName?: unknown };

    const safeOid = commitish(oid, 'Object name');
    const safeBranch = refArg(branchName, 'Branch name');

    // Creating a branch is the non-destructive way out: it makes the object
    // reachable again without moving anything the user is standing on.
    const { stdout, stderr } = await withRepoLock(repoPath, () =>
      runGitCommand(repoPath, ['branch', safeBranch, safeOid])
    );

    res.json({ success: true, branch: safeBranch, oid: safeOid, stdout, stderr });
  }
);

/**
 * Which of a point's items were asked for: the branches named, the stash when
 * `stash` is true, or everything the point recorded when neither is given.
 */
function requestedItems(
  recorded: readonly RecordedItem[],
  request: { branches?: unknown; stash?: unknown }
): RecordedItem[] {
  const { branches, stash } = request;
  if (branches === undefined && stash === undefined) {
    return [...recorded];
  }

  if (
    branches !== undefined &&
    (!Array.isArray(branches) || branches.some((name) => typeof name !== 'string'))
  ) {
    throw new HttpError('branches must be an array of branch names.', 400);
  }

  const names = new Set((branches ?? []) as string[]);
  for (const name of names) {
    if (!recorded.some((item) => item.kind === 'branch' && item.name === name)) {
      throw new HttpError(`This recovery point does not record a deleted branch ${name}.`, 400);
    }
  }

  return recorded.filter((item) =>
    item.kind === 'stash' ? stash === true : names.has(item.name)
  );
}

/**
 * Brings back the branches or the stash an operation removed.
 *
 * What restore is for an operation that moved the current branch, this is for
 * one that removed something else. It only adds, so unlike restore it records
 * no point of its own and does not have to wait for an unfinished merge.
 */
recoveryRouter.post(
  '/api/git/recovery/bring-back',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { pointId, ...request } = (req.body ?? {}) as {
      pointId?: unknown;
      branches?: unknown;
      stash?: unknown;
    };

    const point = await findRecoveryPoint(repoPath, String(pointId));
    if (!point) {
      throw new HttpError('That recovery point is no longer in the journal.', 404);
    }

    const items = requestedItems(recordedItems(point), request);
    if (items.length === 0) {
      throw new HttpError(
        'This recovery point does not record a deleted branch or a dropped stash.',
        400
      );
    }

    const results = await withRepoLock(repoPath, () => bringBack(repoPath, items));
    const restored = results.filter((result) => result.outcome === 'restored').length;

    // Nothing came back, so this did not do what was asked, and a client that
    // only looks at the status has to hear that too.
    if (restored === 0) {
      throw new HttpError(
        results.map((result) => result.label).join('\n'),
        results.every((result) => result.outcome === 'collected') ? 410 : 409
      );
    }

    res.json({ success: true, results, restored });
  }
);

recoveryRouter.post(
  '/api/git/recovery/restore',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { pointId, ref } = (req.body ?? {}) as { pointId?: unknown; ref?: unknown };

    if (await isOperationInProgress(repoPath)) {
      throw new HttpError(
        'Finish or abort the in-progress merge or rebase before restoring a ref.',
        400
      );
    }

    const point = await findRecoveryPoint(repoPath, String(pointId));
    if (!point) {
      throw new HttpError('That recovery point is no longer in the journal.', 404);
    }

    const target = typeof ref === 'string' && ref !== '' ? ref : 'HEAD';
    const oid = point.refs[target];
    if (!oid) {
      throw new HttpError(`This recovery point does not record ${target}.`, 400);
    }

    // The object has to still exist. It normally does — the reflog keeps it
    // reachable — but a repository that has been aggressively collected will
    // not have it, and saying so beats a bare "unknown revision".
    const exists = await tryGitCommand(repoPath, ['cat-file', '-e', `${oid}^{commit}`]);
    if (exists === null) {
      throw new HttpError(
        `Commit ${oid.substring(0, 8)} is no longer in this repository, so it cannot be restored. Git may have collected it.`,
        410
      );
    }

    // Undoing an undo has to be possible, so this records its own point first.
    await captureRecoveryPoint(repoPath, {
      operation: 'restore',
      label: `Before restoring ${target} to ${oid.substring(0, 8)}`,
      retentionDays: retentionDays()
    });

    const result = await withRepoLock(repoPath, async () => {
      // Restoring the ref HEAD is on means moving the working tree with it;
      // any other ref is just a pointer, and moving it must not touch files.
      const movesTheWorkingTree = target === 'HEAD' || target === point.headRef;
      return movesTheWorkingTree
        ? runGitCommand(repoPath, ['reset', '--hard', oid])
        : runGitCommand(repoPath, ['update-ref', refArg(target, 'Ref'), oid]);
    });

    res.json({
      success: true,
      ref: target,
      oid,
      shortOid: oid.substring(0, 8),
      stdout: result.stdout,
      stderr: result.stderr
    });
  }
);

recoveryRouter.delete(
  '/api/git/recovery',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { id } = (req.body ?? {}) as { id?: unknown };

    const result = await forgetRecoveryPoint(repoPath, String(id));
    if (result.outcome === 'missing') {
      throw new HttpError('That recovery point is no longer in the journal.', 404);
    }
    if (result.outcome === 'refused') {
      throw new HttpError(
        `The recovery point was not removed, because Git did not let go of its commits: ${result.reason}`
      );
    }

    res.json({ success: true });
  }
);
