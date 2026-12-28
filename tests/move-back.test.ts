// Restore and the one-click undo, once another branch is checked out.
//
// Both used to hard-reset whatever was checked out. Right after a merge that is
// the branch that was merged into, so nothing looked wrong. After a switch it
// was a branch that had no part in the merge: that one lost its commits and its
// files, the one that had been merged into stayed where it was, and the answer
// named the wrong one.
//
// So every case here runs against a real repository, for both ways back, and
// asks what moved and whether everything else is exactly as it was.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from './helpers/request';
import type { Express } from 'express';

import { createApp } from '../src/server/app';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { clearCheckpoints } from '../src/server/safety-net/checkpoints';
import { clearRecoveryCache } from '../src/server/safety-net/recovery';
import { restoreQuestion, undoQuestion } from '../src/shared/move-back';
import type { MoveBackPlan } from '../src/shared/move-back';
import type { ListedRecoveryPoint } from '../src/shared/recovery-types';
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
    post: (url: string) => agent.post(url).set('Host', '127.0.0.1').set('x-repo-path', repo)
  };
}

const short = (oid: string): string => oid.substring(0, 8);
const head = (repo: string): string => git(repo, 'rev-parse', 'HEAD').trim();

/** Where a branch points, or an empty string when there is no such branch. */
const tipOf = (repo: string, branch: string): string =>
  git(repo, 'for-each-ref', `refs/heads/${branch}`, '--format=%(objectname)').trim();

/** Runs a git command that is expected to stop on a conflict. */
function gitStopping(cwd: string, ...args: string[]): void {
  try {
    git(cwd, ...args);
  } catch {
    // A conflict exits non-zero, which is the state under test.
  }
}

function commitFile(repo: string, file: string, contents: string): string {
  writeFile(repo, file, contents);
  git(repo, 'add', file);
  git(repo, 'commit', '-q', '-m', `add ${file}`);
  return head(repo);
}

/** Everything a hard reset could take: where HEAD is, the index and every file. */
function standing(repo: string): object {
  const files = fs
    .readdirSync(repo, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(repo, path.join(entry.parentPath, entry.name)))
    .filter((file) => !/^\.git([\\/]|$)/.test(file));

  return {
    // The branch, its commit, and the object name of everything in the index
    // that is not in that commit.
    git: git(repo, 'status', '--porcelain=v2', '--branch'),
    files: files.sort().map((file) => [file, fs.readFileSync(path.join(repo, file), 'utf8')])
  };
}

/** Work in progress in every form it takes: staged, not staged, and never added. */
function leaveWorkUnfinished(repo: string): void {
  writeFile(repo, 'staged.txt', 'staged and not committed\n');
  git(repo, 'add', 'staged.txt');
  writeFile(repo, 'README.md', '# Edited and not staged\n');
  writeFile(repo, 'untracked.txt', 'never added\n');
}

/** `main` checked out, and a branch `side` that is one commit ahead of it. */
let template: string;

interface Merged {
  repo: string;
  /** Where main was before the merge, which is where it has to go back to. */
  before: string;
  merged: string;
}

/** `side` merged into the branch that is checked out, through the app. */
async function mergeSide(detached = false): Promise<Merged> {
  // A copy, because making it again takes some twenty git processes each time.
  const repo = createTempDir('multi-git-move-back-');
  fs.cpSync(template, repo, { recursive: true });
  if (detached) {
    git(repo, 'checkout', '-q', '--detach');
  }

  const before = head(repo);
  await api(repo).post('/api/git/merge').send({ branch: 'side' }).expect(200);
  const merged = head(repo);
  expect(merged).not.toBe(before);
  return { repo, before, merged };
}

/** That merge, and then a switch to a new branch with work of its own. */
async function mergeAndSwitch(detached = false): Promise<Merged> {
  const result = await mergeSide(detached);
  git(result.repo, 'checkout', '-q', '-b', 'other');
  commitFile(result.repo, 'other.txt', 'work on other\n');
  leaveWorkUnfinished(result.repo);
  return result;
}

async function points(repo: string): Promise<ListedRecoveryPoint[]> {
  return (await api(repo).get('/api/git/recovery').expect(200)).body.points;
}

async function undoList(repo: string): Promise<{ id: string; label: string }[]> {
  return (await api(repo).get('/api/git/checkpoints').expect(200)).body.checkpoints;
}

interface Way {
  url: string;
  preview: string;
  question: (label: string, plan: MoveBackPlan) => string;
  /** What the window sends for the newest operation with this label. */
  find: (repo: string, label: string) => Promise<Record<string, string>>;
}

const WAYS: Record<'Restore' | 'Undo', Way> = {
  Restore: {
    url: '/api/git/recovery/restore',
    preview: '/api/git/recovery/restore-preview',
    question: restoreQuestion,
    find: async (repo, label) => {
      const point = (await points(repo)).find((candidate) => candidate.label === label);
      expect(point, `no recovery point for "${label}"`).toBeDefined();
      return {
        pointId: point?.id ?? '',
        ref: point?.movedRef ?? point?.headRef ?? 'HEAD'
      };
    }
  },
  Undo: {
    url: '/api/git/undo-operation',
    preview: '/api/git/undo-preview',
    question: undoQuestion,
    find: async (repo, label) => {
      const entry = (await undoList(repo)).find((candidate) => candidate.label === label);
      expect(entry, `no undo for "${label}"`).toBeDefined();
      return { checkpointId: entry?.id ?? '' };
    }
  }
};

const MERGE = 'Merge side';

beforeAll(() => {
  template = createRepoWithHistory();
  git(template, 'checkout', '-q', '-b', 'side');
  commitFile(template, 'side.txt', 'work on side\n');
  git(template, 'checkout', '-q', 'main');
});

beforeEach(() => {
  clearRepoPathCache();
  clearRecoveryCache();
  clearCheckpoints();
});

afterAll(() => {
  cleanupRepos();
});

describe.each(['Restore', 'Undo'] as const)('%s', (name) => {
  const way = WAYS[name];

  /** Asks for the merge to be put back, and returns the answer. */
  async function putBack(repo: string, status = 200, extra: object = {}) {
    const body = { ...(await way.find(repo, MERGE)), ...extra };
    return (await api(repo).post(way.url).send(body).expect(status)).body;
  }

  /** What the window asks beforehand, worked out from this repository. */
  async function question(repo: string): Promise<string> {
    const { body } = await api(repo)
      .get(way.preview)
      .query(await way.find(repo, MERGE))
      .expect(200);
    return way.question(MERGE, body.plan);
  }

  it('moves the branch on record and leaves the one you switched to alone', async () => {
    const { repo, before } = await mergeAndSwitch();
    const untouched = standing(repo);

    const answer = await putBack(repo);

    expect(standing(repo)).toEqual(untouched);
    expect(tipOf(repo, 'main')).toBe(before);
    expect(answer.ref).toBe('refs/heads/main');
    expect(answer.label).toBe(
      `Moved main back to ${short(before)}. You are still on other, and your files are as they were.`
    );
  });

  it('says beforehand which branch moves and which one does not', async () => {
    const { repo, before, merged } = await mergeAndSwitch();
    const untouched = standing(repo);

    const asked = await question(repo);

    expect(asked).toContain(`main from ${short(merged)} back to ${short(before)}`);
    expect(asked).toContain('The branch you are on, other, and your files stay as they are.');
    expect(asked).not.toMatch(/hard|lost/);
    // Asking is all it did.
    expect(tipOf(repo, 'main')).toBe(merged);
    expect(standing(repo)).toEqual(untouched);
    expect(await points(repo)).toHaveLength(1);
  });

  it('records where the branch was first, so this can be undone as well', async () => {
    const { repo, before, merged } = await mergeAndSwitch();
    const untouched = standing(repo);
    await putBack(repo);

    const [point] = await points(repo);
    expect(point).toMatchObject({
      operation: 'restore',
      // Without quotes of its own, because the question puts it between quotes.
      label:
        name === 'Undo'
          ? `Before undoing: ${MERGE}`
          : `Before restoring refs/heads/main to ${short(before)}`,
      movedRef: 'refs/heads/main',
      refs: { 'refs/heads/main': merged }
    });

    // What the window sends for that row: the branch that moved, not the one
    // that was checked out while it did.
    await api(repo)
      .post(WAYS.Restore.url)
      .send({ pointId: point?.id, ref: point?.movedRef })
      .expect(200);
    expect(tipOf(repo, 'main')).toBe(merged);
    expect(before).not.toBe(merged);
    expect(standing(repo)).toEqual(untouched);
  });

  it('still resets the branch, the index and the files while that branch is checked out', async () => {
    const { repo, before } = await mergeSide();
    leaveWorkUnfinished(repo);
    git(repo, 'rm', '-q', '--cached', 'staged.txt');
    expect(await question(repo)).toMatch(/^(Reset main back|Undo "Merge side"\? This hard-resets main back)/);

    const answer = await putBack(repo);

    expect(git(repo, 'symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
    expect(head(repo)).toBe(before);
    expect(git(repo, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect(fs.existsSync(path.join(repo, 'side.txt'))).toBe(false);
    expect(answer.label).toBe(`Restored main to ${short(before)}.`);
  });

  it('says that uncommitted work is lost with that reset, and it is', async () => {
    const { repo } = await mergeSide();
    const readme = git(repo, 'show', 'HEAD:README.md');
    leaveWorkUnfinished(repo);
    expect(await question(repo)).toContain('Uncommitted changes to tracked files are lost too');

    await putBack(repo);

    // Neither what was staged nor what was edited is left, while a file that git
    // was never told about is not touched.
    expect(fs.existsSync(path.join(repo, 'staged.txt'))).toBe(false);
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8').replace(/\r\n/g, '\n')).toBe(readme);
    expect(fs.readFileSync(path.join(repo, 'untracked.txt'), 'utf8')).toBe('never added\n');
    // No recovery point holds them either, which is what the question warns of.
    for (const point of await points(repo)) {
      expect(point.stashRef).toBeUndefined();
    }
  });

  it('moves the branch from a detached HEAD, which stays where it is', async () => {
    const { repo, before } = await mergeSide();
    git(repo, 'checkout', '-q', '--detach');
    commitFile(repo, 'loose.txt', 'a commit on no branch\n');
    leaveWorkUnfinished(repo);
    const untouched = standing(repo);
    expect(await question(repo)).toContain(
      'The commit you are on and your files stay as they are.'
    );

    await putBack(repo);

    expect(tipOf(repo, 'main')).toBe(before);
    expect(standing(repo)).toEqual(untouched);
  });

  it('creates the branch again when it has been deleted since', async () => {
    const { repo, before } = await mergeAndSwitch();
    git(repo, 'branch', '-q', '-D', 'main');
    const untouched = standing(repo);
    expect(await question(repo)).toMatch(/main.* again at /);

    const answer = await putBack(repo);

    expect(tipOf(repo, 'main')).toBe(before);
    expect(standing(repo)).toEqual(untouched);
    expect(answer.label).toMatch(/^Created main again at /);
    // It had no position to go back to, so there is nothing to record.
    expect(await points(repo)).toHaveLength(1);
  });

  it('refuses a branch that another worktree has checked out', async () => {
    const { repo, merged } = await mergeAndSwitch();
    const worktree = path.join(createTempDir('multi-git-move-back-'), 'linked');
    git(repo, 'worktree', 'add', '-q', worktree, 'main');
    const untouched = [standing(repo), standing(worktree)];

    const { error } = await putBack(repo, 409);

    expect(error).toContain(`main is checked out in another worktree, at ${worktree}`);
    expect(tipOf(repo, 'main')).toBe(merged);
    expect([standing(repo), standing(worktree)]).toEqual(untouched);
    expect(git(worktree, 'status', '--porcelain')).toBe('');
    // Nothing happened, so nothing is on record as having happened.
    expect(await points(repo)).toHaveLength(1);
  });

  it('refuses a branch that another worktree is in the middle of rebasing', async () => {
    const { repo, before, merged } = await mergeAndSwitch();
    git(repo, 'branch', 'clash', before);
    const worktree = path.join(createTempDir('multi-git-move-back-'), 'linked');
    git(repo, 'worktree', 'add', '-q', worktree, 'clash');
    commitFile(worktree, 'side.txt', 'the same file, another text\n');
    git(worktree, 'checkout', '-q', 'main');
    // HEAD is detached for the length of a rebase, so a listing of worktrees
    // does not name the branch.
    gitStopping(worktree, 'rebase', 'clash');
    expect(git(worktree, 'rev-parse', '--symbolic-full-name', 'HEAD').trim()).toBe('HEAD');
    const untouched = standing(repo);

    const { error } = await putBack(repo, 409);

    expect(error).toMatch(/^main could not be put back: .*linked/);
    expect(tipOf(repo, 'main')).toBe(merged);
    expect(standing(repo)).toEqual(untouched);
    // Not even a recovery point for something that never happened.
    expect(await points(repo)).toHaveLength(1);
  });

  it('never resets a branch for something done on a detached HEAD', async () => {
    const { repo, before } = await mergeAndSwitch(true);
    const untouched = standing(repo);
    const branches = git(repo, 'for-each-ref', 'refs/heads');

    const { error } = await putBack(repo, 409);

    expect(error).toContain('No branch was checked out when this was recorded');
    expect(error).toContain(`To return to ${short(before)}, create a branch there.`);
    expect(standing(repo)).toEqual(untouched);
    expect(git(repo, 'for-each-ref', 'refs/heads')).toBe(branches);
  });

  it('still resets a HEAD that was detached and is detached again', async () => {
    const { repo, before } = await mergeSide(true);
    const branches = git(repo, 'for-each-ref', 'refs/heads');

    const answer = await putBack(repo);

    expect(head(repo)).toBe(before);
    expect(fs.existsSync(path.join(repo, 'side.txt'))).toBe(false);
    expect(git(repo, 'for-each-ref', 'refs/heads')).toBe(branches);
    expect(answer.ref).toBe('HEAD');
  });

  it('refuses to touch the files once the question said that they stay', async () => {
    // The question was asked on another branch, and before the answer came the
    // recorded one was checked out in a terminal.
    const { repo, merged } = await mergeSide();
    leaveWorkUnfinished(repo);
    const untouched = standing(repo);

    const { error } = await putBack(repo, 409, { keepFiles: true });

    expect(error).toMatch(/^main has been checked out since you were asked/);
    expect(head(repo)).toBe(merged);
    expect(standing(repo)).toEqual(untouched);
  });

  it('refuses a branch whose name differs from the one you are on only in capitals', async () => {
    // `git checkout MAIN` works where file names ignore case, and leaves HEAD
    // on that spelling. Moving "main" would then move the branch you are on.
    const { repo, merged } = await mergeSide();
    git(repo, 'symbolic-ref', 'HEAD', 'refs/heads/MAIN');

    const { error } = await putBack(repo, 409);

    expect(error).toContain('Switch to main first.');
    expect(tipOf(repo, 'main')).toBe(merged);
  });

  it('follows a name that has become an alias to the branch it stands for', async () => {
    // What people do after renaming a branch, to keep the old name working.
    const { repo, before } = await mergeSide();
    git(repo, 'branch', '-m', 'main', 'trunk');
    git(repo, 'symbolic-ref', 'refs/heads/main', 'refs/heads/trunk');

    const answer = await putBack(repo);

    expect(answer.ref).toBe('refs/heads/trunk');
    expect(head(repo)).toBe(before);
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('says so when the branch is already there', async () => {
    const { repo, before } = await mergeAndSwitch();
    git(repo, 'branch', '-q', '-f', 'main', before);

    const { error } = await putBack(repo, 409);

    expect(error).toBe(`main is already at ${short(before)}, so there is nothing to put back.`);
  });
});

describe('a restore that does not name the branch', () => {
  it.each([{}, { ref: 'HEAD' }])('means the one on record, with %j', async (named) => {
    const { repo, before } = await mergeAndSwitch();
    const untouched = standing(repo);
    const [point] = await points(repo);

    const { body } = await api(repo)
      .post('/api/git/recovery/restore')
      .send({ pointId: point?.id, ...named })
      .expect(200);

    // HEAD on record is what was checked out then, not what is now.
    expect(body.ref).toBe('refs/heads/main');
    expect(tipOf(repo, 'main')).toBe(before);
    expect(standing(repo)).toEqual(untouched);
  });
});

describe('the one-click undo list', () => {
  it('names the branch of each entry', async () => {
    const { repo } = await mergeSide();
    expect(await undoList(repo)).toEqual([
      expect.objectContaining({ label: MERGE, headRef: 'refs/heads/main' })
    ]);
  });

  it('keeps what was done on another branch since, which still can be undone', async () => {
    const { repo, before } = await mergeSide();
    const undoFor = async (label: string): Promise<void> => {
      await api(repo)
        .post('/api/git/undo-operation')
        .send(await WAYS.Undo.find(repo, label))
        .expect(200);
    };
    const labels = async (): Promise<string[]> => (await undoList(repo)).map((entry) => entry.label);

    // Newer than the merge: one on another branch, and one on main itself.
    git(repo, 'checkout', '-q', '-b', 'other');
    const other = commitFile(repo, 'other.txt', 'work on other\n');
    await api(repo).post('/api/git/commit').send({ message: 'reworded', amend: true }).expect(200);
    git(repo, 'checkout', '-q', 'main');
    await api(repo).post('/api/git/reset').send({ hash: before, mode: 'soft' }).expect(200);
    git(repo, 'reset', '-q', '--hard', 'side');
    git(repo, 'checkout', '-q', 'other');
    const reset = `Reset (soft) to ${short(before)}`;
    expect(await labels()).toEqual([reset, 'Amend the last commit', MERGE]);

    await undoFor(MERGE);

    // The reset on main came after the merge that is now undone, so there is
    // nothing left of it to undo. The amend is on a branch that did not move.
    expect(await labels()).toEqual(['Amend the last commit']);
    await undoFor('Amend the last commit');
    expect(tipOf(repo, 'other')).toBe(other);
    expect(tipOf(repo, 'main')).toBe(before);
  });

  it('adds no recovery point for a plain undo, which the reflog of HEAD covers', async () => {
    const { repo } = await mergeSide();
    await api(repo)
      .post('/api/git/undo-operation')
      .send(await WAYS.Undo.find(repo, MERGE))
      .expect(200);

    expect((await points(repo)).map((point) => point.operation)).toEqual(['merge']);
  });
});
