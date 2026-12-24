import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';

import { withRepoLock } from '../git/lock';
import { resolveInsideRepo } from '../fs/paths';
import {
  consumeCheckpoint,
  findCheckpoint,
  listCheckpoints
} from '../safety-net/checkpoints';
import type { Checkpoint } from '../safety-net/checkpoints';
import { moveBack, planMoveBack } from '../safety-net/move-back';
import type { RecordedPosition } from '../safety-net/move-back';
import {
  readTrashIndex,
  repoTrashDir,
  pruneTrash,
  writeTrashIndex
} from '../safety-net/trash';
import { requireRepoPath } from '../middleware/repo-path';
import { HttpError } from '../middleware/error-handler';
import { isOperationInProgress } from '../git/operation-state';

export const safetyNetRouter: Router = Router();

safetyNetRouter.use(requireRepoPath);

safetyNetRouter.get('/api/git/checkpoints', (req, res) => {
  res.json({ success: true, checkpoints: listCheckpoints(req.repoPath as string) });
});

/** The checkpoint a request names, once nothing stands in the way of using it. */
async function requestedCheckpoint(repoPath: string, checkpointId: unknown): Promise<Checkpoint> {
  // Resetting mid-merge would leave the repository in a state the conflict
  // UI cannot describe.
  if (await isOperationInProgress(repoPath)) {
    throw new HttpError(
      'Finish or abort the in-progress merge/rebase first (use the conflict banner).',
      400
    );
  }

  const checkpoint = findCheckpoint(repoPath, String(checkpointId));
  if (!checkpoint) {
    throw new HttpError(
      'Checkpoint not found (checkpoints reset when the app restarts).',
      404
    );
  }
  return checkpoint;
}

const positionOf = ({ head, headRef }: Checkpoint): RecordedPosition => ({
  ref: headRef ?? 'HEAD',
  oid: head
});

/** What an undo would do, before it does it. A read, like every preview. */
safetyNetRouter.get(
  '/api/git/undo-preview',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const checkpoint = await requestedCheckpoint(repoPath, req.query['checkpointId']);

    res.json({
      success: true,
      label: checkpoint.label,
      plan: await planMoveBack(repoPath, positionOf(checkpoint))
    });
  }
);

safetyNetRouter.post(
  '/api/git/undo-operation',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { checkpointId, keepFiles } = (req.body ?? {}) as {
      checkpointId?: unknown;
      keepFiles?: unknown;
    };

    const checkpoint = await requestedCheckpoint(repoPath, checkpointId);

    const result = await withRepoLock(repoPath, () =>
      moveBack(repoPath, positionOf(checkpoint), {
        label: `Before undoing: ${checkpoint.label}`,
        // The reset itself is in the reflog of HEAD, which the Recovery window
        // lists. Moving a branch you are not on is only in that branch's own.
        recordReset: false,
        keepFiles: keepFiles === true
      })
    );

    consumeCheckpoint(repoPath, checkpoint.id);

    res.json({ success: true, restoredHead: checkpoint.head.substring(0, 8), ...result });
  }
);

safetyNetRouter.get('/api/git/trash', (req, res) => {
  const repoPath = req.repoPath as string;
  const trashDir = repoTrashDir(repoPath);

  const entries = readTrashIndex(trashDir);
  const pruned = pruneTrash(entries);
  if (pruned.length !== entries.length) {
    writeTrashIndex(trashDir, pruned);
  }

  res.json({
    success: true,
    // trashFile is a server-side path the client has no use for.
    entries: pruned.map((entry) => ({
      id: entry.id,
      path: entry.path,
      savedAt: entry.savedAt
    }))
  });
});

safetyNetRouter.post(
  '/api/git/trash/restore',
  (req, res) => {
    const repoPath = req.repoPath as string;
    const { id } = (req.body ?? {}) as { id?: unknown };

    const trashDir = repoTrashDir(repoPath);
    const entries = readTrashIndex(trashDir);
    const entry = entries.find((candidate) => candidate.id === id);

    if (!entry) {
      throw new HttpError('Trash entry not found (entries expire after 24 hours).', 404);
    }
    if (!fs.existsSync(entry.trashFile)) {
      throw new HttpError('The saved copy is no longer available.', 404);
    }

    // The recorded path is restored, so it must still resolve inside the
    // repository even though it was validated when the snapshot was taken.
    const targetPath = resolveInsideRepo(repoPath, entry.path, { allowMissing: true });
    if (!targetPath) {
      throw new HttpError('Access denied: path is outside the repository', 403);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(entry.trashFile, targetPath);
    fs.unlinkSync(entry.trashFile);
    writeTrashIndex(
      trashDir,
      entries.filter((candidate) => candidate.id !== id)
    );

    res.json({ success: true, restoredPath: entry.path });
  }
);
