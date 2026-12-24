// The recovery browser: what was about to happen, and where everything was.
//
// Read-only except for four actions. Three are ways of getting back to a
// recorded position: branch from an object, bring back a branch, a stash or a
// remote that an operation removed, and restore a ref. The fourth forgets a
// point.
// Restoring is itself destructive, so it records a recovery point of its own
// first — undoing an undo has to be possible too.
import { Router } from 'express';

import { commitish, refArg } from '../git/args';
import { withRepoLock } from '../git/lock';
import { runGitCommand, tryGitCommand } from '../git/run';
import { readReflog } from '../git/reflog';
import {
  findRecoveryPoint,
  forgetRecoveryPoint,
  listRecoveryPoints,
  retentionDays
} from '../safety-net/recovery';
import { bringBack, describeRemoved, recordedItems } from '../safety-net/bring-back';
import type { RecordedItem } from '../safety-net/bring-back';
import { moveBack, planMoveBack } from '../safety-net/move-back';
import type { RecordedPosition } from '../safety-net/move-back';
import { addRemoteAgain } from '../safety-net/removed-remote';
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

/** What to bring back of a point. All of it when nothing is named. */
interface BringBackRequest {
  branches?: unknown;
  stash?: unknown;
  remote?: unknown;
}

function namesNothing({ branches, stash, remote }: BringBackRequest): boolean {
  return branches === undefined && stash === undefined && remote === undefined;
}

/**
 * Which of a point's items were asked for: the branches named, the stash when
 * `stash` is true, or everything the point recorded when nothing is named. A
 * remote's branch can be named with or without the remote in front.
 */
function requestedItems(
  recorded: readonly RecordedItem[],
  request: BringBackRequest
): RecordedItem[] {
  const { branches, stash } = request;
  if (namesNothing(request)) {
    return [...recorded];
  }

  if (
    branches !== undefined &&
    (!Array.isArray(branches) || branches.some((name) => typeof name !== 'string'))
  ) {
    throw new HttpError('branches must be an array of branch names.', 400);
  }

  const deleted = recorded.filter((item) => item.kind === 'branch');
  const byLocalName = new Map(deleted.map((item) => [item.name, item]));
  // The name in the list goes first. A remote can have a branch that is itself
  // called `origin/topic`, next to its `topic`.
  const byListedName = new Map(deleted.map((item) => [item.remoteBranch ?? item.name, item]));

  const named = new Set(
    ((branches ?? []) as string[]).map((name) => {
      const item = byListedName.get(name) ?? byLocalName.get(name);
      if (item === undefined) {
        throw new HttpError(`This recovery point does not record a deleted branch ${name}.`, 400);
      }
      return item;
    })
  );

  return recorded.filter((item) => (item.kind === 'stash' ? stash === true : named.has(item)));
}

/**
 * Brings back the branches, the stash or the remote an operation removed.
 *
 * What restore is for an operation that moved the current branch, this is for
 * one that removed something else. It only adds, so unlike restore it records
 * no point of its own and does not have to wait for an unfinished merge.
 */
recoveryRouter.post(
  '/api/git/recovery/bring-back',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { pointId, ...named } = (req.body ?? {}) as { pointId?: unknown } & BringBackRequest;

    const point = await findRecoveryPoint(repoPath, String(pointId));
    if (!point) {
      throw new HttpError('That recovery point is no longer in the journal.', 404);
    }

    const recorded = point.remote?.settings?.['url'] === undefined ? undefined : point.remote;
    // On its own a remote comes back as it was, so its branches are its own
    // again. Only the ones that are asked for by name become local branches.
    const request = recorded && namesNothing(named) ? { remote: true } : named;
    const remote = request.remote === true ? recorded : undefined;
    const items = requestedItems(recordedItems(point), request);
    if (items.length === 0 && remote === undefined) {
      throw new HttpError(
        'This recovery point does not record a deleted branch, a dropped stash or the address of a removed remote.',
        400
      );
    }

    const results = await withRepoLock(repoPath, async () => [
      ...(remote === undefined ? [] : [await addRemoteAgain(repoPath, point, remote)]),
      ...(await bringBack(repoPath, items))
    ]);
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

/**
 * What a request asks to put back: one of the refs its point recorded, or the
 * one the point is about when it names none.
 */
async function requestedPosition(
  repoPath: string,
  { pointId, ref }: { pointId?: unknown; ref?: unknown }
): Promise<{ recorded: RecordedPosition; pointLabel: string }> {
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

  const target = typeof ref === 'string' && ref !== '' ? ref : (point.movedRef ?? 'HEAD');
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

  return {
    // HEAD in a point is the branch that was checked out then, which need not
    // be the one that is checked out now.
    recorded: { ref: target === 'HEAD' ? (point.headRef ?? 'HEAD') : target, oid },
    pointLabel: point.label
  };
}

/**
 * What a restore would do, before it does it.
 *
 * A read: which branch moves depends on the point, and whether the files move
 * too depends on what is checked out by the time it is asked.
 */
recoveryRouter.get(
  '/api/git/recovery/restore-preview',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { recorded, pointLabel } = await requestedPosition(repoPath, req.query);

    res.json({ success: true, label: pointLabel, plan: await planMoveBack(repoPath, recorded) });
  }
);

recoveryRouter.post(
  '/api/git/recovery/restore',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { keepFiles, ...request } = (req.body ?? {}) as {
      pointId?: unknown;
      ref?: unknown;
      keepFiles?: unknown;
    };

    const { recorded } = await requestedPosition(repoPath, request);
    const shortOid = recorded.oid.substring(0, 8);

    const result = await withRepoLock(repoPath, () =>
      moveBack(repoPath, recorded, {
        // Undoing an undo has to be possible, so this records its own point first.
        label: `Before restoring ${recorded.ref} to ${shortOid}`,
        recordReset: true,
        keepFiles: keepFiles === true
      })
    );

    res.json({ success: true, oid: recorded.oid, shortOid, ...result });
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
