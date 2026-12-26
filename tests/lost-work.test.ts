// Which branches held work that is nowhere else, against real repositories.
//
// Every way a branch is commonly merged is built here the way a server does it,
// with later changes to the same lines on top. That is what a fetch finds: the
// branch is gone, and the one it went to has moved on.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { withLostWork } from '../src/server/safety-net/lost-work';
import { cleanupRepos, createEmptyRepo, createTempDir, git, writeFile } from './helpers/temp-repo';

const LINES = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);

/** The file with these lines replaced, counted from 1. */
const edited = (changes: Record<number, string>): string =>
  `${LINES.map((line, index) => changes[index + 1] ?? line).join('\n')}\n`;

let original = '';
let repo = '';

const tip = (ref = 'HEAD'): string => git(repo, 'rev-parse', ref).trim();

function commit(message: string, files: Record<string, string>): string {
  for (const [file, contents] of Object.entries(files)) {
    writeFile(repo, file, contents);
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '-q', '-m', message);
  return tip();
}

/** Later work on main, on the same lines as the branch and right beside them. */
function moveOn(): void {
  commit('later', { 'menu.txt': edited({ 4: 'later', 5: 'later', 6: 'later' }), 'new.txt': 'x\n' });
}

/** What is lost once the branch is gone, compared with main as it is by then. */
async function lostWithout(branch: string, others = [tip('main')]): Promise<string[]> {
  const oid = tip(branch);
  git(repo, 'branch', '-q', '-D', branch);
  return Object.keys(await withLostWork(repo, { [`refs/remotes/origin/${branch}`]: oid }, others));
}

const LOST = ['refs/remotes/origin/topic'];

beforeAll(() => {
  original = createEmptyRepo();
  repo = original;
  commit('first', { 'menu.txt': edited({}) });
  git(repo, 'switch', '-q', '-c', 'topic');
  commit('one', { 'menu.txt': edited({ 5: 'five' }) });
  commit('two', { 'new.txt': 'new\n' });
  git(repo, 'switch', '-q', 'main');
  commit('meanwhile', { 'other.txt': 'other\n' });
});

beforeEach(() => {
  repo = path.join(createTempDir('multi-git-lost-work-'), 'repo');
  fs.cpSync(original, repo, { recursive: true });
});

afterAll(cleanupRepos);

describe('a branch that was merged is no loss', () => {
  it('with a merge commit', async () => {
    git(repo, 'merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    moveOn();
    expect(await lostWithout('topic')).toEqual([]);
  });

  it('by rebasing it, which gives every commit a new name', async () => {
    git(repo, 'cherry-pick', 'main..topic');
    moveOn();
    expect(await lostWithout('topic')).toEqual([]);
  });

  it('by squashing several commits into one', async () => {
    git(repo, 'merge', '-q', '--squash', 'topic');
    git(repo, 'commit', '-q', '-m', 'topic (#1)');
    moveOn();
    expect(await lostWithout('topic')).toEqual([]);
  });

  it('by squashing it after it was brought up to date with main', async () => {
    git(repo, 'switch', '-q', 'topic');
    git(repo, 'merge', '-q', '-m', 'update from main', 'main');
    commit('three', { 'menu.txt': edited({ 5: 'five', 20: 'twenty' }) });
    git(repo, 'switch', '-q', 'main');
    git(repo, 'merge', '-q', '--squash', 'topic');
    git(repo, 'commit', '-q', '-m', 'topic (#1)');
    moveOn();
    expect(await lostWithout('topic')).toEqual([]);
  });

  it('into another branch than the first one it is compared with', async () => {
    git(repo, 'switch', '-q', '-c', 'nightly');
    git(repo, 'cherry-pick', 'main..topic');
    git(repo, 'switch', '-q', 'main');
    moveOn();
    expect(await lostWithout('topic', [tip('main'), tip('nightly')])).toEqual([]);
  });

  it('or when a tag still has it', async () => {
    git(repo, 'tag', 'v1', 'topic');
    expect(await lostWithout('topic')).toEqual([]);
  });
});

describe('a branch with work that is nowhere else is a loss', () => {
  it('when it was never merged', async () => {
    moveOn();
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when only some of its commits were taken over', async () => {
    git(repo, 'cherry-pick', 'topic~1');
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when a commit came after the squash', async () => {
    git(repo, 'merge', '-q', '--squash', 'topic');
    git(repo, 'commit', '-q', '-m', 'topic (#1)');
    git(repo, 'switch', '-q', 'topic');
    commit('one more', { 'late.txt': 'late\n' });
    git(repo, 'switch', '-q', 'main');
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when something was changed in a merge commit alone', async () => {
    git(repo, 'switch', '-q', 'topic');
    git(repo, 'merge', '-q', '--no-commit', 'main');
    commit('merge with a change of its own', { 'only-here.txt': 'only here\n' });
    git(repo, 'switch', '-q', 'main');
    git(repo, 'cherry-pick', 'topic~2', 'topic~1');
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when it took back its own work, which leaves no difference to see', async () => {
    git(repo, 'switch', '-q', 'topic');
    git(repo, 'revert', '--no-edit', 'topic', 'topic~1');
    expect(git(repo, 'diff', 'topic', 'main~1')).toBe('');
    git(repo, 'switch', '-q', 'main');
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when only a detached HEAD is still on it', async () => {
    git(repo, 'switch', '-q', '--detach', 'topic');
    expect(await lostWithout('topic')).toEqual(LOST);
  });

  it('when there is nothing to compare it with, or git cannot', async () => {
    git(repo, 'cherry-pick', 'main..topic');
    const gone = { 'refs/remotes/origin/topic': tip('topic') };
    git(repo, 'branch', '-q', '-D', 'topic');

    expect(await withLostWork(repo, gone, [])).toEqual(gone);
    expect(await withLostWork(repo, gone, ['0'.repeat(40)])).toEqual(gone);
    expect(await withLostWork(createTempDir(), gone, [tip()])).toEqual(gone);
  });
});

it('tells branches that went together apart', async () => {
  git(repo, 'branch', 'also-here', 'topic');
  git(repo, 'branch', 'merged', 'main~1');
  const gone = {
    'refs/remotes/origin/topic': tip('topic'),
    'refs/remotes/origin/also-here': tip('topic'),
    'refs/remotes/origin/start-of-it': tip('topic~1'),
    'refs/remotes/origin/merged': tip('main~1')
  };
  git(repo, 'branch', '-q', '-D', 'topic', 'also-here', 'merged');

  expect(Object.keys(await withLostWork(repo, gone, [tip()]))).toEqual([
    'refs/remotes/origin/topic',
    'refs/remotes/origin/also-here',
    'refs/remotes/origin/start-of-it'
  ]);
});
