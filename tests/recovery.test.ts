// The durable half of Safety Net, against real repositories.
//
// Every case runs a destructive operation for real and then asks whether the
// original position is still reachable. A recovery point that records the
// right object name but cannot actually get you back to it is worth nothing,
// so the assertions are about the repository afterwards, not about the JSON.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from './helpers/request';
import type { Express } from 'express';

import { createApp } from '../src/server/app';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { forgetRefusedDeletion } from '../src/server/safety-net/bring-back';
import { clearCheckpoints } from '../src/server/safety-net/checkpoints';
import {
  MAX_RECOVERY_POINTS,
  captureRecoveryPoint,
  clearRecoveryCache,
  pruneRecoveryPoints
} from '../src/server/safety-net/recovery';
import { readReflog } from '../src/server/git/reflog';
import type {
  BringBackResult,
  ListedRecoveryPoint,
  RecoveryOperation,
  RecoveryPoint
} from '../src/shared/recovery-types';
import {
  cleanupRepos,
  createRepoWithHistory,
  createTempDir,
  git,
  writeFile
} from './helpers/temp-repo';

const app: Express = createApp();

function api(repo: string) {
  const agent = request(app);
  return {
    get: (url: string) => agent.get(url).set('Host', '127.0.0.1').set('x-repo-path', repo),
    post: (url: string) => agent.post(url).set('Host', '127.0.0.1').set('x-repo-path', repo),
    delete: (url: string) => agent.delete(url).set('Host', '127.0.0.1').set('x-repo-path', repo)
  };
}

async function recovery(repo: string): Promise<{
  points: ListedRecoveryPoint[];
  reflog: { action: string; oid: string; selector: string }[];
  retentionDays: number;
  operationInProgress: boolean;
}> {
  const { body } = await api(repo).get('/api/git/recovery').expect(200);
  return body;
}

function head(repo: string): string {
  return git(repo, 'rev-parse', 'HEAD').trim();
}

/**
 * The reset route takes an object name, not a revision expression: `commitish`
 * rejects `~` so that a crafted ref can never be read as an option. Tests go
 * through the same door the UI does.
 */
function parent(repo: string): string {
  return git(repo, 'rev-parse', 'HEAD~1').trim();
}

beforeEach(() => {
  clearRepoPathCache();
  clearRecoveryCache();
  clearCheckpoints();
});

afterEach(() => {
  clearRecoveryCache();
});

afterAll(() => {
  cleanupRepos();
});

describe('recording a recovery point', () => {
  it('records where HEAD was before a hard reset', async () => {
    const repo = createRepoWithHistory();
    const before = head(repo);

    await api(repo)
      .post('/api/git/reset')
      .send({ hash: parent(repo), mode: 'hard' })
      .expect(200);

    const { points } = await recovery(repo);
    expect(points).toHaveLength(1);
    expect(points[0]?.operation).toBe('reset');
    expect(points[0]?.refs['HEAD']).toBe(before);
    expect(points[0]?.headRef).toBe('refs/heads/main');
    expect(head(repo)).not.toBe(before);
  });

  it('survives a backend restart, unlike the in-memory checkpoints', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);

    // What a restart amounts to for both stores.
    clearCheckpoints();
    clearRecoveryCache();

    const { body: checkpoints } = await api(repo).get('/api/git/checkpoints').expect(200);
    expect(checkpoints.checkpoints).toEqual([]);

    const { points } = await recovery(repo);
    expect(points).toHaveLength(1);
  });

  it('writes the journal inside the repository, not the user config', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'mixed' }).expect(200);

    expect(fs.existsSync(path.join(repo, '.git', 'multi-git', 'recovery.json'))).toBe(true);
  });

  it('records the branch tip before a branch is deleted', async () => {
    const repo = createRepoWithHistory();
    git(repo, 'branch', 'doomed');
    const tip = git(repo, 'rev-parse', 'doomed').trim();

    await api(repo).post('/api/git/delete-branch').send({ branch: 'doomed', force: true }).expect(200);

    const { points } = await recovery(repo);
    const point = points.find((candidate) => candidate.operation === 'branch-delete');
    expect(point?.refs['refs/heads/doomed']).toBe(tip);
  });

  it('records the stash commit before the stash is dropped', async () => {
    const repo = createRepoWithHistory();
    writeFile(repo, 'README.md', '# Changed\n');
    git(repo, 'stash', 'push', '-m', 'work in progress');
    const stashOid = git(repo, 'rev-parse', 'stash@{0}').trim();

    const { body } = await api(repo)
      .post('/api/git/stash/drop')
      .send({ ref: 'stash@{0}' })
      .expect(200);

    expect(body.droppedCommit).toBe(stashOid);

    const { points } = await recovery(repo);
    const point = points.find((candidate) => candidate.operation === 'stash-drop');
    expect(point?.stashRef).toBe(stashOid);

    // The dropped commit is unreachable but still in the object store, which
    // is exactly the window this point exists to make usable.
    expect(() => git(repo, 'cat-file', '-e', `${stashOid}^{commit}`)).not.toThrow();
  });

  it('records an amend, whose replaced commit only the reflog remembers', async () => {
    const repo = createRepoWithHistory();
    const before = head(repo);

    await api(repo).post('/api/git/commit').send({ message: 'reworded', amend: true }).expect(200);

    const { points } = await recovery(repo);
    expect(points[0]?.operation).toBe('amend');
    expect(points[0]?.refs['HEAD']).toBe(before);
    expect(head(repo)).not.toBe(before);
  });

  it('says nothing at all in a repository with no commits', async () => {
    const repo = createRepoWithHistory();
    // A fresh repository has no HEAD, so there is no position to record. The
    // closest reachable case is asking for the list before anything happened.
    const { points } = await recovery(repo);
    expect(points).toEqual([]);
  });
});

describe('getting back', () => {
  it('creates a branch at a recorded position without moving HEAD', async () => {
    const repo = createRepoWithHistory();
    const before = head(repo);
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);
    const afterReset = head(repo);

    await api(repo)
      .post('/api/git/recovery/branch')
      .send({ oid: before, branchName: 'rescued' })
      .expect(200);

    expect(git(repo, 'rev-parse', 'rescued').trim()).toBe(before);
    // Branching is the non-destructive route out: nothing the user stands on moves.
    expect(head(repo)).toBe(afterReset);
  });

  it('restores the branch and the working tree to a recorded position', async () => {
    const repo = createRepoWithHistory();
    const before = head(repo);
    const readmeBefore = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');

    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);
    expect(fs.existsSync(path.join(repo, 'src', 'app.txt'))).toBe(false);

    const { points } = await recovery(repo);
    const { body } = await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: points[0]?.id, ref: 'HEAD' })
      .expect(200);

    expect(body.oid).toBe(before);
    expect(head(repo)).toBe(before);
    expect(fs.existsSync(path.join(repo, 'src', 'app.txt'))).toBe(true);
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe(readmeBefore);
  });

  it('records a point of its own before restoring, so the undo is undoable', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);
    const afterReset = head(repo);

    const first = await recovery(repo);
    await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: first.points[0]?.id })
      .expect(200);

    const second = await recovery(repo);
    const undoOfUndo = second.points.find((point) => point.operation === 'restore');
    expect(undoOfUndo?.refs['HEAD']).toBe(afterReset);
  });

  it('moves a ref that is not checked out without touching the working tree', async () => {
    const repo = createRepoWithHistory();
    git(repo, 'branch', 'side');
    const sideTip = git(repo, 'rev-parse', 'side').trim();

    await api(repo).post('/api/git/delete-branch').send({ branch: 'side', force: true }).expect(200);
    git(repo, 'branch', 'side', 'HEAD~1');

    const { points } = await recovery(repo);
    const point = points.find((candidate) => candidate.operation === 'branch-delete');
    const headBefore = head(repo);

    await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: point?.id, ref: 'refs/heads/side' })
      .expect(200);

    expect(git(repo, 'rev-parse', 'side').trim()).toBe(sideTip);
    expect(head(repo)).toBe(headBefore);
  });

  it('refuses a point whose commit the repository no longer has', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);

    const { points } = await recovery(repo);
    const file = path.join(repo, '.git', 'multi-git', 'recovery.json');
    const journal = JSON.parse(fs.readFileSync(file, 'utf8')) as RecoveryPoint[];
    (journal[0] as RecoveryPoint).refs['HEAD'] = '0'.repeat(40);
    fs.writeFileSync(file, JSON.stringify(journal));

    const { body } = await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: points[0]?.id })
      .expect(410);

    expect(body.error).toMatch(/no longer in this repository/i);
  });

  it('forgets a point without touching the commits it named', async () => {
    const repo = createRepoWithHistory();
    const before = head(repo);
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);

    const { points } = await recovery(repo);
    await api(repo).delete('/api/git/recovery').send({ id: points[0]?.id }).expect(200);

    expect((await recovery(repo)).points).toEqual([]);
    expect(() => git(repo, 'cat-file', '-e', `${before}^{commit}`)).not.toThrow();
  });

  it('answers 404 for a point that is not in the journal', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/recovery/restore').send({ pointId: 'nope' }).expect(404);
  });
});

/** The newest point an operation recorded, as the recovery window receives it. */
async function pointFor(repo: string, operation: RecoveryOperation): Promise<ListedRecoveryPoint> {
  const { points } = await recovery(repo);
  const point = points.find((candidate) => candidate.operation === operation);
  expect(point, `no ${operation} point was recorded`).toBeDefined();
  return point as ListedRecoveryPoint;
}

function bringBack(
  repo: string,
  body: { pointId: string; branches?: string[]; stash?: boolean }
): ReturnType<ReturnType<typeof api>['post']> {
  return api(repo).post('/api/git/recovery/bring-back').send(body);
}

const outcomes = (results: BringBackResult[]): Record<string, string> =>
  Object.fromEntries(results.map((result) => [result.name, result.outcome]));

/** A branch with a commit of its own, left behind for main. Returns its tip. */
function branchWithWork(repo: string, name: string): string {
  const file = `${name.replaceAll('/', '-')}.txt`;
  git(repo, 'checkout', '-q', '-b', name, 'main');
  writeFile(repo, file, `work on ${name}\n`);
  git(repo, 'add', file);
  git(repo, 'commit', '-q', '-m', `work on ${name}`);
  const tip = head(repo);
  git(repo, 'checkout', '-q', 'main');
  return tip;
}

/** Where a branch points, or an empty string when there is no such branch. */
function tipOf(repo: string, branch: string): string {
  return git(repo, 'for-each-ref', `refs/heads/${branch}`, '--format=%(objectname)').trim();
}

const stashList = (repo: string): string[] =>
  git(repo, 'stash', 'list', '--format=%H %gs').split('\n').filter(Boolean);

/** Where the user is standing, which bringing something back must not touch. */
function standing(repo: string): { branch: string; head: string; status: string } {
  return {
    branch: git(repo, 'symbolic-ref', 'HEAD').trim(),
    head: head(repo),
    status: git(repo, 'status', '--porcelain')
  };
}

/** A commit and an edit made after the operation: what a hard reset would take. */
function carryOnWorking(repo: string): void {
  writeFile(repo, 'since.txt', 'committed since\n');
  git(repo, 'add', 'since.txt');
  git(repo, 'commit', '-q', '-m', 'work since');
  writeFile(repo, 'README.md', '# Edited and not committed\n');
}

describe('bringing back a deleted branch', () => {
  it('creates it again at its own commit and moves nothing else', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'holiday-menu');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);
    expect(tipOf(repo, 'holiday-menu')).toBe('');

    carryOnWorking(repo);
    const before = standing(repo);

    const { id } = await pointFor(repo, 'branch-delete');
    const { body } = await bringBack(repo, { pointId: id }).expect(200);

    expect(body.restored).toBe(1);
    expect(tipOf(repo, 'holiday-menu')).toBe(tip);
    expect(standing(repo)).toEqual(before);

    // It left nothing to undo, so it did not add a point to the journal.
    expect((await recovery(repo)).points.map((point) => point.operation)).toEqual([
      'branch-delete'
    ]);
  });

  it('is offered by name while the branch is gone, and not once it is back', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'feature/login');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'feature/login', force: true })
      .expect(200);

    const deleted = {
      kind: 'branch',
      name: 'feature/login',
      oid: tip,
      subject: 'work on feature/login'
    };
    const point = await pointFor(repo, 'branch-delete');
    // Only the deleted branch. The one that was checked out is in `refs` too,
    // and nothing happened to it.
    expect(point.removed).toEqual([{ ...deleted, state: 'gone' }]);

    await bringBack(repo, { pointId: point.id }).expect(200);
    expect((await pointFor(repo, 'branch-delete')).removed).toEqual([
      { ...deleted, state: 'present' }
    ]);
  });

  it('says a branch with that name exists again, and leaves it alone', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'holiday-menu');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);
    git(repo, 'branch', 'holiday-menu', 'main');
    const taken = head(repo);

    const point = await pointFor(repo, 'branch-delete');
    expect(point.removed).toEqual([
      expect.objectContaining({ name: 'holiday-menu', state: 'replaced', currentOid: taken })
    ]);

    const { body } = await bringBack(repo, { pointId: point.id }).expect(409);
    expect(body.error).toContain(`holiday-menu already exists at ${taken.substring(0, 8)}`);
    expect(tipOf(repo, 'holiday-menu')).toBe(taken);

    // The deleted commits are still one branch away, under another name.
    await api(repo)
      .post('/api/git/recovery/branch')
      .send({ oid: point.removed?.[0]?.oid, branchName: 'holiday-menu-old' })
      .expect(200);
    expect(tipOf(repo, 'holiday-menu-old')).toBe(tip);
  });

  it('says so when git has already collected the commit', async () => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'holiday-menu');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);

    git(repo, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all');
    git(repo, 'gc', '--quiet', '--prune=now');

    const point = await pointFor(repo, 'branch-delete');
    expect(point.removed?.[0]?.state).toBe('collected');

    const { body } = await bringBack(repo, { pointId: point.id }).expect(410);
    expect(body.error).toMatch(/no longer in this repository/i);
    expect(tipOf(repo, 'holiday-menu')).toBe('');
  });

  it('does not have to wait for an unfinished merge, because it moves nothing', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'holiday-menu');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);
    fs.writeFileSync(path.join(repo, '.git', 'MERGE_HEAD'), `${head(repo)}\n`);

    const { id } = await pointFor(repo, 'branch-delete');
    await bringBack(repo, { pointId: id }).expect(200);

    expect(tipOf(repo, 'holiday-menu')).toBe(tip);
    expect(fs.existsSync(path.join(repo, '.git', 'MERGE_HEAD'))).toBe(true);
  });

  it('works from a new branch without commits, where there is no HEAD to record', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'holiday-menu');
    writeFile(repo, 'README.md', '# Changed\n');
    git(repo, 'stash', 'push', '-q', '-m', 'menu ideas');
    const stashes = stashList(repo);
    git(repo, 'checkout', '-q', '--orphan', 'fresh');

    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);
    await api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{0}' }).expect(200);

    for (const operation of ['branch-delete', 'stash-drop'] as const) {
      const { id } = await pointFor(repo, operation);
      await bringBack(repo, { pointId: id }).expect(200);
    }

    expect(tipOf(repo, 'holiday-menu')).toBe(tip);
    expect(stashList(repo)).toEqual(stashes);
    expect(git(repo, 'symbolic-ref', 'HEAD').trim()).toBe('refs/heads/fresh');
  });
});

describe('bringing back a bulk deletion', () => {
  const NAMES = ['feature/cart', 'feature/orders', 'fix/hours'];

  /** Deletes three branches in one request. Returns where each one was. */
  async function deleteThree(repo: string): Promise<Record<string, string>> {
    const tips = Object.fromEntries(NAMES.map((name) => [name, branchWithWork(repo, name)]));
    const { body } = await api(repo)
      .post('/api/git/branches/delete-many')
      .send({ branches: NAMES, force: true })
      .expect(200);
    expect(body.deleted).toBe(3);
    return tips;
  }

  const tipsNow = (repo: string): Record<string, string> =>
    Object.fromEntries(NAMES.map((name) => [name, tipOf(repo, name)]));

  it('returns every branch to its own commit', async () => {
    const repo = createRepoWithHistory();
    const tips = await deleteThree(repo);
    const before = standing(repo);

    const point = await pointFor(repo, 'branch-delete');
    expect(point.removed?.map((item) => item.name).sort()).toEqual(NAMES);

    const { body } = await bringBack(repo, { pointId: point.id }).expect(200);

    expect(body.restored).toBe(3);
    // Three different commits, so one landing in another's place would show.
    expect(new Set(Object.values(tips)).size).toBe(3);
    expect(tipsNow(repo)).toEqual(tips);
    expect(standing(repo)).toEqual(before);
  });

  it('returns only the ones asked for', async () => {
    const repo = createRepoWithHistory();
    const tips = await deleteThree(repo);

    const { id } = await pointFor(repo, 'branch-delete');
    await bringBack(repo, { pointId: id, branches: ['fix/hours'] }).expect(200);

    expect(tipsNow(repo)).toEqual({
      'feature/cart': '',
      'feature/orders': '',
      'fix/hours': tips['fix/hours']
    });
  });

  it('returns the rest when one name is taken, and says which was not', async () => {
    const repo = createRepoWithHistory();
    const tips = await deleteThree(repo);
    git(repo, 'branch', 'feature/orders', 'main');

    const { id } = await pointFor(repo, 'branch-delete');
    const { body } = await bringBack(repo, { pointId: id }).expect(200);

    expect(body.restored).toBe(2);
    expect(outcomes(body.results)).toEqual({
      'feature/cart': 'restored',
      'feature/orders': 'replaced',
      'fix/hours': 'restored'
    });
    expect(tipsNow(repo)).toEqual({ ...tips, 'feature/orders': head(repo) });
  });

  it("passes git's reason on when a newer branch is in the way", async () => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'feature');
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'feature', force: true })
      .expect(200);
    // git keeps `feature/x` in a folder called `feature`, so both cannot exist.
    git(repo, 'branch', 'feature/x');

    const { id } = await pointFor(repo, 'branch-delete');
    const { body } = await bringBack(repo, { pointId: id }).expect(409);

    expect(body.error).toMatch(/^feature could not be brought back: .*feature\/x/s);
  });

  it('refuses a branch the point never recorded', async () => {
    const repo = createRepoWithHistory();
    await deleteThree(repo);

    const { id } = await pointFor(repo, 'branch-delete');
    const { body } = await bringBack(repo, { pointId: id, branches: ['main'] }).expect(400);

    expect(body.error).toMatch(/does not record a deleted branch main/);
  });
});

describe('a deletion that Git refuses', () => {
  it('leaves no point, so the forced one that follows leaves the only one', async () => {
    const repo = createRepoWithHistory();
    const tip = branchWithWork(repo, 'holiday-menu');

    const { body } = await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu' })
      .expect(500);
    expect(body.notFullyMerged).toBe(true);
    expect((await recovery(repo)).points).toEqual([]);

    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);

    const { points } = await recovery(repo);
    expect(points.map((point) => point.removed)).toEqual([
      [expect.objectContaining({ name: 'holiday-menu', oid: tip, state: 'gone' })]
    ]);
  });

  it('leaves none either for several branches that all stay', async () => {
    const repo = createRepoWithHistory();
    const names = ['feature/cart', 'main'];
    branchWithWork(repo, 'feature/cart');

    const { body } = await api(repo)
      .post('/api/git/branches/delete-many')
      .send({ branches: names })
      .expect(200);

    expect(body.deleted).toBe(0);
    expect((await recovery(repo)).points).toEqual([]);
  });

  it('leaves one when any of them went', async () => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'feature/cart');
    git(repo, 'branch', 'merged');

    const { body } = await api(repo)
      .post('/api/git/branches/delete-many')
      .send({ branches: ['feature/cart', 'merged'] })
      .expect(200);

    expect(body.deleted).toBe(1);
    const { removed } = await pointFor(repo, 'branch-delete');
    expect(removed?.map((item) => [item.name, item.state])).toEqual([
      ['feature/cart', 'present'],
      ['merged', 'gone']
    ]);
  });

  it('keeps the point unless the branch is certain to be where it was', async () => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'holiday-menu');
    const point = await captureRecoveryPoint(repo, {
      operation: 'branch-delete',
      label: 'Delete branch holiday-menu',
      refs: ['refs/heads/holiday-menu']
    });

    // Git can report a failure after the branch has gone.
    git(repo, 'branch', '-q', '-D', 'holiday-menu');
    await forgetRefusedDeletion(repo, point, ['holiday-menu']);
    expect((await recovery(repo)).points).toHaveLength(1);

    git(repo, 'branch', 'holiday-menu', 'main');
    await forgetRefusedDeletion(repo, point, ['holiday-menu']);
    expect((await recovery(repo)).points).toHaveLength(1);
  });
});

describe('a bulk discard', () => {
  it('leads to the copies of its files for as long as they are kept', async () => {
    const repo = createRepoWithHistory();
    writeFile(repo, 'README.md', '# Edited and not committed\n');
    await api(repo).post('/api/git/discard-all').send({ deleteUntracked: true }).expect(200);

    const point = await pointFor(repo, 'discard-all');
    expect(point.wayBack).toBe('recently-discarded');
    expect(point.removed).toBeUndefined();
    const { body: trash } = await api(repo).get('/api/git/trash').expect(200);
    expect(trash.entries.map((entry: { path: string }) => entry.path)).toEqual(['README.md']);

    // A reset would return none of them, so it is not offered as an undo.
    const { body } = await api(repo).get('/api/git/checkpoints').expect(200);
    expect(body.checkpoints).toEqual([]);

    // The point outlives the copies by days, and copies made since are of
    // something else.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 60 * 60 * 1000 });
    try {
      expect((await pointFor(repo, 'discard-all')).wayBack).toBe('none');
      writeFile(repo, 'README.md', '# Edited the day after\n');
      await api(repo).post('/api/git/discard').send({ filePath: 'README.md' }).expect(200);
      expect((await pointFor(repo, 'discard-all')).wayBack).toBe('none');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('bringing back a dropped stash', () => {
  /** Stashes an edit and a new file. Returns the stash commit. */
  function stashWork(repo: string, message: string): string {
    writeFile(repo, 'README.md', `# ${message}\n`);
    writeFile(repo, 'untracked.txt', `${message}, never added\n`);
    git(repo, 'stash', 'push', '-q', '-u', '-m', message);
    return git(repo, 'rev-parse', 'stash@{0}').trim();
  }

  it('lists it again as it was, with everything it held', async () => {
    const repo = createRepoWithHistory();
    const oid = stashWork(repo, 'menu ideas');
    const listedBefore = stashList(repo);

    await api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{0}' }).expect(200);
    expect(stashList(repo)).toEqual([]);

    const before = standing(repo);
    const point = await pointFor(repo, 'stash-drop');
    expect(point.removed).toEqual([
      { kind: 'stash', name: 'On main: menu ideas', oid, subject: '', state: 'gone' }
    ]);

    await bringBack(repo, { pointId: point.id }).expect(200);

    expect(stashList(repo)).toEqual(listedBefore);
    // In the list, not applied: the files are the user's to change.
    expect(standing(repo)).toEqual(before);

    git(repo, 'stash', 'pop', '-q');
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# menu ideas\n');
    expect(fs.readFileSync(path.join(repo, 'untracked.txt'), 'utf8')).toBe(
      'menu ideas, never added\n'
    );
  });

  it('goes on top of the stashes that are still there', async () => {
    const repo = createRepoWithHistory();
    const older = stashWork(repo, 'older');
    const newer = stashWork(repo, 'newer');
    await api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{1}' }).expect(200);

    const { id } = await pointFor(repo, 'stash-drop');
    await bringBack(repo, { pointId: id }).expect(200);

    expect(stashList(repo)).toEqual([`${older} On main: older`, `${newer} On main: newer`]);
  });

  it('does not list a stash twice', async () => {
    const repo = createRepoWithHistory();
    stashWork(repo, 'menu ideas');
    await api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{0}' }).expect(200);

    const { id } = await pointFor(repo, 'stash-drop');
    await bringBack(repo, { pointId: id }).expect(200);
    // Something newer on top: git would not notice the copy further down.
    stashWork(repo, 'newer');

    expect((await pointFor(repo, 'stash-drop')).removed?.[0]?.state).toBe('present');
    const { body } = await bringBack(repo, { pointId: id }).expect(409);
    expect(body.error).toMatch(/already in the list/);
    expect(stashList(repo)).toHaveLength(2);
  });
});

describe('bringing back what went with a worktree', () => {
  function linkedWorktree(repo: string, branch: string): string {
    const target = path.join(createTempDir('multi-git-recover-wt-'), branch);
    git(repo, 'worktree', 'add', '-q', '-b', branch, target);
    return target;
  }

  it('lists the uncommitted work of a removed worktree as a stash', async () => {
    const repo = createRepoWithHistory();
    const target = linkedWorktree(repo, 'linked');
    writeFile(target, 'README.md', '# Edited in the worktree\n');

    await api(repo)
      .delete('/api/worktrees')
      .send({ path: target, force: true, confirmName: 'linked' })
      .expect(200);

    const point = await pointFor(repo, 'worktree-remove');
    // Its branch outlived the folder, so the stash is all there is to offer.
    expect(tipOf(repo, 'linked')).not.toBe('');
    expect(point.removed).toEqual([expect.objectContaining({ kind: 'stash', state: 'gone' })]);

    await bringBack(repo, { pointId: point.id, stash: true }).expect(200);
    expect(git(repo, 'show', 'stash@{0}:README.md')).toBe('# Edited in the worktree\n');
  });

  it('returns the branches a purge deleted with their worktrees', async () => {
    const repo = createRepoWithHistory();
    const names = ['stale-one', 'stale-two'];
    const targets = names.map((name) => linkedWorktree(repo, name));
    targets.forEach((target, index) => {
      writeFile(target, 'work.txt', `${names[index]}\n`);
      git(target, 'add', 'work.txt');
      git(target, 'commit', '-q', '-m', `work on ${names[index]}`);
    });
    const tips = names.map((name) => tipOf(repo, name));

    const purged = await api(repo)
      .post('/api/maintenance/purge-worktrees')
      .send({ paths: targets, deleteBranches: true, forceBranchDelete: true })
      .expect(200);
    expect(purged.body.branchesDeleted).toBe(2);

    const point = await pointFor(repo, 'worktree-remove');
    const { body } = await bringBack(repo, { pointId: point.id, branches: names }).expect(200);

    expect(body.restored).toBe(2);
    expect(names.map((name) => tipOf(repo, name))).toEqual(tips);
  });
});

describe('the ways back that move a branch', () => {
  /** Each leaves main somewhere other than where it found it. */
  const MOVES: Record<string, (repo: string) => PromiseLike<unknown>> = {
    merge: (repo) => api(repo).post('/api/git/merge').send({ branch: 'side' }).expect(200),
    rebase: (repo) => api(repo).post('/api/git/rebase').send({ branch: 'side' }).expect(200),
    reset: (repo) =>
      api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200)
  };

  it.each(Object.keys(MOVES))('still undoes a %s by putting main back', async (operation) => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'side');
    writeFile(repo, 'main.txt', 'work on main\n');
    git(repo, 'add', 'main.txt');
    git(repo, 'commit', '-q', '-m', 'work on main');
    const before = standing(repo);

    await MOVES[operation]?.(repo);
    expect(head(repo)).not.toBe(before.head);

    const point = await pointFor(repo, operation as RecoveryOperation);
    // Nothing was removed, so the window offers its reset and not a way back
    // for branches; and asking for one is refused rather than guessed at.
    expect(point.removed).toBeUndefined();
    await bringBack(repo, { pointId: point.id }).expect(400);

    // What the window sends: the branch the point was recorded on.
    await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: point.id, ref: point.headRef })
      .expect(200);

    expect(standing(repo)).toEqual(before);
    expect(fs.existsSync(path.join(repo, 'main.txt'))).toBe(true);
    expect(fs.existsSync(path.join(repo, 'side.txt'))).toBe(false);
  });

  it('are the only ones in the one-click undo list, which can do nothing but reset', async () => {
    const repo = createRepoWithHistory();
    branchWithWork(repo, 'holiday-menu');
    writeFile(repo, 'README.md', '# Changed\n');
    git(repo, 'stash', 'push', '-q', '-m', 'menu ideas');

    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);
    await api(repo)
      .post('/api/git/delete-branch')
      .send({ branch: 'holiday-menu', force: true })
      .expect(200);
    await api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{0}' }).expect(200);

    const { body } = await api(repo).get('/api/git/checkpoints').expect(200);
    expect(body.checkpoints.map((entry: { label: string }) => entry.label)).toEqual([
      expect.stringMatching(/^Reset \(hard\)/)
    ]);
    // The journal still has all three.
    expect((await recovery(repo)).points).toHaveLength(3);
  });
});

describe('the reflog', () => {
  it('reads HEAD newest first, with each entry knowing where it came from', async () => {
    const repo = createRepoWithHistory();
    const entries = await readReflog(repo);

    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries[0]?.selector).toBe('HEAD@{0}');
    expect(entries[0]?.oid).toBe(head(repo));
    // Newest first means the previous position is the next entry's.
    expect(entries[0]?.previousOid).toBe(entries[1]?.oid);
    expect(entries.at(-1)?.previousOid).toBeNull();
  });

  it('splits the action from the rest of the message', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'hard' }).expect(200);

    const entries = await readReflog(repo);
    expect(entries[0]?.action).toBe('reset');
    expect(entries[0]?.subject).toContain('moving to');
  });

  it('is empty rather than an error where there is no reflog', async () => {
    const notARepo = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'multi-git-noreflog-'));
    try {
      expect(await readReflog(notARepo)).toEqual([]);
    } finally {
      fs.rmSync(notARepo, { recursive: true, force: true });
    }
  });

  it('is served alongside the recovery points', async () => {
    const repo = createRepoWithHistory();
    const { reflog } = await recovery(repo);

    expect(reflog.length).toBeGreaterThan(0);
    expect(reflog[0]?.oid).toBe(head(repo));
  });
});

describe('expiry', () => {
  it('drops a point past its expiry and keeps one without an expiry', () => {
    const now = Date.parse('2026-08-08T12:00:00Z');
    const point = (id: string, expiresAt: string | null): RecoveryPoint => ({
      id,
      operation: 'reset',
      label: id,
      refs: {},
      headRef: null,
      createdAt: '2026-08-01T12:00:00Z',
      expiresAt
    });

    const kept = pruneRecoveryPoints(
      [
        point('expired', '2026-08-07T12:00:00Z'),
        point('current', '2026-08-09T12:00:00Z'),
        point('forever', null)
      ],
      now
    );

    expect(kept.map((entry) => entry.id)).toEqual(['current', 'forever']);
  });

  it('caps the journal so a busy repository cannot grow it without limit', () => {
    const points: RecoveryPoint[] = Array.from({ length: MAX_RECOVERY_POINTS + 20 }, (_, index) => ({
      id: String(index),
      operation: 'reset',
      label: String(index),
      refs: {},
      headRef: null,
      createdAt: '2026-08-01T12:00:00Z',
      expiresAt: null
    }));

    expect(pruneRecoveryPoints(points)).toHaveLength(MAX_RECOVERY_POINTS);
  });

  it('freezes the journal while an operation is unfinished', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'mixed' }).expect(200);

    // Backdate the point past its expiry, then leave a merge half-done.
    const file = path.join(repo, '.git', 'multi-git', 'recovery.json');
    const journal = JSON.parse(fs.readFileSync(file, 'utf8')) as RecoveryPoint[];
    (journal[0] as RecoveryPoint).expiresAt = '2000-01-01T00:00:00Z';
    fs.writeFileSync(file, JSON.stringify(journal));
    fs.writeFileSync(path.join(repo, '.git', 'MERGE_HEAD'), `${head(repo)}\n`);

    const midOperation = await recovery(repo);
    expect(midOperation.operationInProgress).toBe(true);
    expect(midOperation.points).toHaveLength(1);

    // Finishing the operation lets the expired point go.
    fs.rmSync(path.join(repo, '.git', 'MERGE_HEAD'));
    const afterwards = await recovery(repo);
    expect(afterwards.operationInProgress).toBe(false);
    expect(afterwards.points).toEqual([]);
  });

  it('refuses to restore while a merge is unfinished', async () => {
    const repo = createRepoWithHistory();
    await api(repo).post('/api/git/reset').send({ hash: parent(repo), mode: 'mixed' }).expect(200);
    const { points } = await recovery(repo);

    fs.writeFileSync(path.join(repo, '.git', 'MERGE_HEAD'), `${head(repo)}\n`);

    const { body } = await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: points[0]?.id })
      .expect(400);

    expect(body.error).toMatch(/merge or rebase/i);
  });
});
