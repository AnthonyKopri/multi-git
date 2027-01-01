// Files whose names git does not print as they are.
//
// With `core.quotePath` on, which is the default, git prints `café.txt` as
// `"caf\303\251.txt"`. It also quotes a name with a space in `git status`. Every
// list the app shows is read from output like that, and whatever it shows is
// what it hands back to git, so a name that is not decoded is a file the app can
// display but not stage, compare, restore or back up.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from './helpers/request';
import type { Express } from 'express';

import { createApp } from '../src/server/app';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { listTrash } from '../src/server/safety-net/trash';
import { pathsInPatch } from '../src/server/git/patches';
import type { DiffFile } from '../src/shared/diff-types';
import { cleanupRepos, createRepoWithHistory, git, writeFile } from './helpers/temp-repo';

const app: Express = createApp();

const NAMES = ['café.txt', 'docs/日本語 notes.txt', 'naïve 🎉.txt'];

function api(repo: string) {
  const agent = request(app);
  return {
    get: (url: string) => agent.get(url).set('Host', '127.0.0.1').set('x-repo-path', repo),
    post: (url: string) => agent.post(url).set('Host', '127.0.0.1').set('x-repo-path', repo)
  };
}

/** The setting is git's default; set here so the machine's own cannot hide a bug. */
function newRepo(): string {
  const repo = createRepoWithHistory();
  git(repo, 'config', 'core.quotePath', 'true');
  return repo;
}

/** The names as git itself stores them, with no quoting to decode. */
function indexedNames(repo: string, ...args: string[]): string[] {
  return git(repo, 'diff', '--cached', '--name-only', '-z', ...args).split('\0').filter(Boolean).sort();
}

function commitNames(repo: string): void {
  for (const name of NAMES) {
    writeFile(repo, name, 'one\ntwo\n');
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', 'feat: names outside ASCII');
}

beforeEach(() => {
  clearRepoPathCache();
});

afterAll(() => {
  cleanupRepos();
});

describe('a file name outside ASCII', () => {
  it('is listed under its own name, and that name can be staged', async () => {
    const repo = newRepo();
    for (const name of NAMES) {
      writeFile(repo, name, 'one\n');
    }
    // Two of the folders are new, and git lists a new folder rather than its files.
    git(repo, 'config', 'status.showUntrackedFiles', 'all');

    const { body } = await api(repo).get('/api/git/status').expect(200);
    const listed = (body.unstaged as { path: string }[]).map((file) => file.path);
    expect([...listed].sort()).toEqual([...NAMES].sort());

    await api(repo).post('/api/git/stage').send({ files: listed }).expect(200);
    expect(indexedNames(repo)).toEqual([...NAMES].sort());
  });

  it('is backed up by Safety Net before a bulk discard', async () => {
    const repo = newRepo();
    commitNames(repo);
    writeFile(repo, 'café.txt', 'changed\n');
    writeFile(repo, 'señal.txt', 'never committed\n');

    await api(repo).post('/api/git/discard-all').send({ deleteUntracked: true }).expect(200);

    expect(fs.existsSync(path.join(repo, 'señal.txt'))).toBe(false);
    expect(listTrash(repo).map((entry) => entry.path).sort()).toEqual(['café.txt', 'señal.txt']);
  });

  it('is named in a commit, a comparison, a stash and the file list', async () => {
    const repo = newRepo();
    const base = git(repo, 'rev-parse', 'HEAD').trim();
    commitNames(repo);
    const expected = [...NAMES].sort();
    const paths = (files: { path: string }[]): string[] => files.map((file) => file.path).sort();

    const commit = await api(repo).get('/api/git/commit/details').query({ hash: 'HEAD' }).expect(200);
    expect(paths(commit.body.files)).toEqual(expected);

    const compared = await api(repo).get('/api/git/compare').query({ base, head: 'HEAD' }).expect(200);
    expect(paths(compared.body.files)).toEqual(expected);

    const files = await api(repo).get('/api/git/files').expect(200);
    expect(files.body.tracked).toEqual(expect.arrayContaining(NAMES));

    for (const name of NAMES) {
      writeFile(repo, name, 'one\nTWO\n');
    }
    git(repo, 'stash');
    const stash = await api(repo).get('/api/git/stash/show').query({ ref: 'stash@{0}' }).expect(200);
    expect(paths(stash.body.files)).toEqual(expected);
    expect((stash.body.diff as DiffFile[]).map((file) => file.newPath).sort()).toEqual(expected);
  });

  it('keeps its name when part of a new file is staged', async () => {
    const repo = newRepo();

    for (const name of NAMES) {
      writeFile(repo, name, 'first\nsecond\n');

      const { body } = await api(repo)
        .get('/api/git/diff/structured')
        .query({ path: name, source: 'working-tree' })
        .expect(200);
      const file = body.file as DiffFile;
      expect(file.newPath).toBe(name);

      await api(repo)
        .post('/api/git/diff/apply-selection')
        .send({ action: 'stage', filePath: name, lineIds: [file.hunks[0]?.lines[0]?.id] })
        .expect(200);
      expect(git(repo, 'show', `:${name}`)).toBe('first\n');
    }

    // Exactly these: the patch used to name a different file.
    expect(indexedNames(repo)).toEqual([...NAMES].sort());
  });

  it('is read from a patch, and a patch that deletes it can be applied', async () => {
    const repo = newRepo();
    commitNames(repo);
    git(repo, 'rm', '-q', 'café.txt');

    const created = await api(repo)
      .post('/api/patches/create')
      .send({ format: 'diff', source: 'staged' })
      .expect(200);
    expect(created.body.preview.paths).toEqual(['café.txt']);

    git(repo, 'reset', '--hard', '-q');
    await api(repo)
      .post('/api/patches/apply')
      .send({ patch: created.body.preview.text, mode: 'working-tree' })
      .expect(200);
    expect(fs.existsSync(path.join(repo, 'café.txt'))).toBe(false);
  });
});

describe('a quoted path in a patch', () => {
  it('is checked as the path git would write to', () => {
    const patch = ['--- /dev/null', '+++ "b/../caf\\303\\251.txt"', '@@ -0,0 +1 @@', '+x'].join('\n');

    // Read with its quotes on, this was a folder called `"b` and looked contained.
    expect(pathsInPatch(patch)).toEqual(['../café.txt']);
  });
});

describe('a renamed file', () => {
  it('keeps both names when git quotes them for their spaces', async () => {
    const repo = newRepo();
    writeFile(repo, 'old name.txt', 'some text to follow\nacross the rename\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-m', 'feat: a name with a space');
    git(repo, 'mv', 'old name.txt', 'new name.txt');

    const { body } = await api(repo).get('/api/git/status').expect(200);
    expect(body.staged).toEqual([{ path: 'new name.txt', status: 'R', origPath: 'old name.txt' }]);

    await api(repo).post('/api/git/unstage').send({ files: ['new name.txt'] }).expect(200);
  });
});
