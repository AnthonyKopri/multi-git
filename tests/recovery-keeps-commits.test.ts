// A recovery point keeps the commits it names, for exactly as long as it lasts.
//
// Git counts its two weeks from the age of a commit and not from the deletion,
// so work that was already old went at the next clean-up while its point still
// said "expires in 14 days". Every object here is therefore made three weeks old
// before anything is deleted, and git's own clean-up runs for real. The other
// half matters as much: once the point is gone the work has to be able to go,
// and until then it must not turn up anywhere it was deleted from.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';

import request from './helpers/request';
import {
  cleanupRepos,
  createRepoWithHistory,
  createTempDir,
  git,
  writeFile
} from './helpers/temp-repo';
import { createApp } from '../src/server/app';
import { GitError, runGitCommand } from '../src/server/git/run';
import type { GitCommandOptions } from '../src/server/git/run';
import { clearLogBuffer, logBuffer } from '../src/server/logs';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { clearCheckpoints } from '../src/server/safety-net/checkpoints';
import { keepCommits, keeperRef, letGo } from '../src/server/safety-net/keep-commits';
import {
  MAX_RECOVERY_POINTS,
  captureRecoveryPoint,
  clearRecoveryCache,
  listRecoveryPoints
} from '../src/server/safety-net/recovery';
import type { ListedRecoveryPoint, RecoveryPoint } from '../src/shared/recovery-types';

// The real thing throughout, except where a test plays an older git.
vi.mock('../src/server/git/run', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/server/git/run')>();
  return { ...original, runGitCommand: vi.fn(original.runGitCommand) };
});

const DAY = 24 * 60 * 60;
const app: Express = createApp();

function api(repo: string) {
  const agent = request(app);
  return {
    get: (url: string) => agent.get(url).set('Host', '127.0.0.1').set('x-repo-path', repo),
    post: (url: string) => agent.post(url).set('Host', '127.0.0.1').set('x-repo-path', repo),
    delete: (url: string) => agent.delete(url).set('Host', '127.0.0.1').set('x-repo-path', repo)
  };
}

async function points(repo: string): Promise<ListedRecoveryPoint[]> {
  return (await api(repo).get('/api/git/recovery').expect(200)).body.points;
}

/** The newest point. */
async function newest(repo: string): Promise<ListedRecoveryPoint> {
  const [point] = await points(repo);
  expect(point, 'no point was recorded').toBeDefined();
  return point as ListedRecoveryPoint;
}

const gitDir = (folder: string): string => git(folder, 'rev-parse', '--absolute-git-dir').trim();

const journalFile = (folder: string): string =>
  path.join(gitDir(folder), 'multi-git', 'recovery.json');

const readJournal = (folder: string): RecoveryPoint[] =>
  JSON.parse(fs.readFileSync(journalFile(folder), 'utf8')) as RecoveryPoint[];

function writeJournal(folder: string, journal: RecoveryPoint[]): void {
  fs.mkdirSync(path.dirname(journalFile(folder)), { recursive: true });
  fs.writeFileSync(journalFile(folder), JSON.stringify(journal));
}

/** Three weeks old, all of it: the date of the file is what git goes by. */
function makeOld(repo: string): void {
  const then = Date.now() / 1000 - 21 * DAY;
  const objects = path.join(repo, '.git', 'objects');

  for (const entry of fs.readdirSync(objects, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      // Git writes its objects read-only, and Windows will not date such a file.
      fs.chmodSync(file, 0o644);
      fs.utimesSync(file, then, then);
    }
  }
}

/** What `git gc --auto` does by itself after ordinary commands. */
const cleanUp = (folder: string): string => git(folder, 'gc', '--quiet');

/** The same again another three weeks on: packing made every object young again. */
function cleanUpLater(repo: string): void {
  makeOld(repo);
  cleanUp(repo);
}

/** Which of these commits the repository still has. */
const left = (repo: string, tips: readonly string[]): string[] =>
  git(repo, 'rev-list', '--no-walk=unsorted', '--ignore-missing', ...tips)
    .split('\n')
    .filter((oid) => oid !== '');

const has = (repo: string, tip: string): boolean => left(repo, [tip]).length === 1;

/**
 * Old branches, each with a commit and a file of its own. Returns their tips.
 *
 * They are written straight into the repository. A branch that had been checked
 * out in this folder would be in HEAD's reflog, and stay for that reason.
 */
function oldBranches(repo: string, ...names: string[]): string[] {
  const made = Math.floor(Date.now() / 1000) - 21 * DAY;
  const input = names.flatMap((name, index) => [
    `commit refs/heads/${name}`,
    `mark :${index + 1}`,
    `committer Test User <test@example.com> ${made} +0000`,
    `data <<END\nwork on ${name}\nEND`,
    'from refs/heads/main^0',
    `M 100644 inline work.txt\ndata <<END\nwork on ${name}\nEND`,
    `get-mark :${index + 1}`
  ]);
  const tips = execFileSync('git', ['fast-import', '--quiet'], {
    cwd: repo,
    encoding: 'utf8',
    input: `${input.join('\n')}\n`
  });

  makeOld(repo);
  return tips.trim().split('\n');
}

const oldBranch = (repo: string, name: string): string => oldBranches(repo, name)[0] as string;

/** An old stash with an edit and a new file in it. Returns the stash commit. */
function oldStash(repo: string, message: string): string {
  writeFile(repo, 'README.md', `# ${message}\n`);
  writeFile(repo, 'untracked.txt', `${message}, never added\n`);
  git(repo, 'stash', 'push', '-q', '-u', '-m', message);

  makeOld(repo);
  return git(repo, 'rev-parse', 'stash@{0}').trim();
}

const deleteBranch = (folder: string, branch: string) =>
  api(folder).post('/api/git/delete-branch').send({ branch, force: true }).expect(200);

const dropStash = (repo: string) =>
  api(repo).post('/api/git/stash/drop').send({ ref: 'stash@{0}' }).expect(200);

const forget = (repo: string, id: string) =>
  api(repo).delete('/api/git/recovery').send({ id }).expect(200);

const bringBack = (repo: string, pointId: string) =>
  api(repo).post('/api/git/recovery/bring-back').send({ pointId }).expect(200);

/** Every private reflog in the repository, whichever worktree it belongs to. */
function keepers(repo: string): string[] {
  return fs
    .readdirSync(path.join(repo, '.git'), { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file).startsWith('MULTI_GIT_RECOVERY'));
}

/** The git commands run since the log was last cleared, by subcommand. */
const commands = (): (string | undefined)[] =>
  logBuffer().flatMap(({ command }) => (command === undefined ? [] : [command.argv[1]]));

beforeEach(() => {
  // Both ways of storing refs are tested, and this is the one that leaves files
  // to look at. Older versions of git do not know the name, or need it.
  vi.stubEnv('GIT_DEFAULT_REF_FORMAT', 'files');
  clearRepoPathCache();
  clearRecoveryCache();
  clearCheckpoints();
  clearLogBuffer();
});

afterAll(() => {
  vi.unstubAllEnvs();
  cleanupRepos();
});

describe('work that was already old when it was deleted', () => {
  it('is a branch that still comes back after git has cleaned up', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');

    cleanUp(repo);

    const point = await newest(repo);
    expect(point.removed).toEqual([
      expect.objectContaining({ name: 'holiday-menu', state: 'gone', oid: tip })
    ]);
    await bringBack(repo, point.id);
    expect(git(repo, 'rev-parse', 'holiday-menu').trim()).toBe(tip);
    // The commit is worth nothing without what it points to.
    expect(git(repo, 'show', 'holiday-menu:work.txt')).toBe('work on holiday-menu\n');
  });

  it('is a stash that still comes back with everything it held', async () => {
    const repo = createRepoWithHistory();
    oldStash(repo, 'menu ideas');
    await dropStash(repo);

    cleanUp(repo);

    await bringBack(repo, (await newest(repo)).id);
    git(repo, 'stash', 'pop', '-q');
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# menu ideas\n');
    expect(fs.readFileSync(path.join(repo, 'untracked.txt'), 'utf8')).toBe(
      'menu ideas, never added\n'
    );
  });

  it('is every one of several branches deleted together', async () => {
    const repo = createRepoWithHistory();
    const names = ['feature/cart', 'feature/orders', 'fix/hours'];
    const tips = oldBranches(repo, ...names);
    await api(repo)
      .post('/api/git/branches/delete-many')
      .send({ branches: names, force: true })
      .expect(200);

    cleanUp(repo);

    await bringBack(repo, (await newest(repo)).id);
    expect(names.map((name) => git(repo, 'rev-parse', name).trim())).toEqual(tips);
  });

  it('survives a clean-up that spares nothing, as long as the reflogs are spared', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');

    git(repo, 'gc', '--quiet', '--prune=now');
    git(repo, 'prune', '--expire=now');
    git(repo, 'repack', '-a', '-d', '-q');

    expect(has(repo, tip)).toBe(true);
  });
});

describe('once its point goes, the work can go', () => {
  it('when the point is removed by hand', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'leaked-password');
    await deleteBranch(repo, 'leaked-password');
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);

    await forget(repo, (await newest(repo)).id);

    expect(keepers(repo)).toEqual([]);
    cleanUpLater(repo);
    expect(has(repo, tip)).toBe(false);
  });

  it('when the point expires', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');
    writeJournal(
      repo,
      readJournal(repo).map((point) => ({ ...point, expiresAt: '2000-01-01T00:00:00Z' }))
    );

    // Not in the middle of a merge, which may be why somebody needs it.
    const merging = path.join(repo, '.git', 'MERGE_HEAD');
    fs.writeFileSync(merging, git(repo, 'rev-parse', 'HEAD'));
    expect(await points(repo)).toHaveLength(1);
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);

    fs.rmSync(merging);
    expect(await points(repo)).toEqual([]);
    expect(readJournal(repo)).toEqual([]);
    expect(keepers(repo)).toEqual([]);
    cleanUpLater(repo);
    expect(has(repo, tip)).toBe(false);
  });

  it('when newer points push it out, and only it', async () => {
    const repo = createRepoWithHistory();
    const [oldest, second] = oldBranches(repo, 'oldest', 'second') as [string, string];
    await deleteBranch(repo, 'oldest');
    await deleteBranch(repo, 'second');

    // As full as the journal gets, with these two at the end of it.
    const recorded = readJournal(repo);
    const filler = Array.from({ length: MAX_RECOVERY_POINTS - recorded.length }, (_, index) => ({
      ...(recorded[0] as RecoveryPoint),
      id: `filler-${index}`,
      refs: {}
    }));
    writeJournal(repo, [...filler, ...recorded]);

    // One more, recorded without anyone looking at the list.
    await captureRecoveryPoint(repo, { operation: 'reset', label: 'One more' });

    const journal = readJournal(repo);
    expect(journal).toHaveLength(MAX_RECOVERY_POINTS);
    expect(journal[0]?.label).toBe('One more');
    cleanUp(repo);
    expect(left(repo, [oldest, second])).toEqual([second]);
  });

  it('but not while another point names the same commit', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'twice');
    await deleteBranch(repo, 'twice');
    await bringBack(repo, (await newest(repo)).id);
    await deleteBranch(repo, 'twice');
    const [first, second] = await points(repo);

    await forget(repo, (first as ListedRecoveryPoint).id);
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);

    await forget(repo, (second as ListedRecoveryPoint).id);
    cleanUpLater(repo);
    expect(has(repo, tip)).toBe(false);
  });

  it('at once, with the usual commands for wiping a secret', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'leaked-password');
    await deleteBranch(repo, 'leaked-password');
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);

    git(repo, 'reflog', 'expire', '--expire=now', '--all');
    git(repo, 'gc', '--quiet', '--prune=now');

    expect(has(repo, tip)).toBe(false);
    expect((await newest(repo)).removed?.[0]?.state).toBe('collected');
  });
});

describe('how long git itself would keep it', () => {
  it('is as long as the point lasts, whatever the setting, and not much longer', async () => {
    const repo = createRepoWithHistory();
    // In days. 0 is until the point is removed by hand.
    const settings = [14, 365, 3650, 0];
    const names = settings.map((days) => `kept-${days}`);
    const tips = oldBranches(repo, ...names);
    for (const [index, name] of names.entries()) {
      await captureRecoveryPoint(repo, {
        operation: 'branch-delete',
        label: `Delete ${name}`,
        refs: [`refs/heads/${name}`],
        retentionDays: settings[index] as number
      });
    }
    git(repo, 'branch', '-D', ...names);

    /** Which are left after git's own expiry on a later day, if it spared nothing older. */
    const leftAfter = (days: number): (number | undefined)[] => {
      const then = `@${Math.floor(Date.now() / 1000) + days * DAY} +0000`;
      git(repo, 'reflog', 'expire', '--all', `--expire=${then}`, `--expire-unreachable=${then}`);
      git(repo, 'gc', '--quiet', '--prune=now');
      return left(repo, tips).map((tip) => settings[tips.indexOf(tip)]);
    };

    expect(leftAfter(13)).toEqual([14, 365, 3650, 0]);
    // The other half of it: a repository that Multi-Git never opens again does
    // not carry deleted work around for good.
    expect(leftAfter(15)).toEqual([365, 3650, 0]);
    expect(leftAfter(364)).toEqual([365, 3650, 0]);
    expect(leftAfter(366)).toEqual([3650, 0]);
    expect(leftAfter(3649)).toEqual([3650, 0]);
    expect(leftAfter(3651)).toEqual([0]);
    expect(leftAfter(40 * 365)).toEqual([0]);
  });
});

describe('where deleted work does not turn up again', () => {
  it('is history, search, the branch lists, the tags and every list of refs', async () => {
    const repo = createRepoWithHistory();
    oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');
    expect((await newest(repo)).kept).toBe(true);

    const { body: history } = await api(repo).get('/api/git/log?all=1&limit=500').expect(200);
    const messages = history.commits.map((commit: { message: string }) => commit.message);
    expect(messages).toEqual(['feat: add app', 'docs: add readme']);
    expect(history.commits.flatMap((commit: { refs: string[] }) => commit.refs)).toEqual([
      'HEAD -> main'
    ]);

    const { body: found } = await api(repo)
      .get('/api/git/search/commits?query=holiday-menu')
      .expect(200);
    expect(found.commits).toEqual([]);

    for (const list of ['/api/git/branches', '/api/git/branches/details', '/api/git/tags']) {
      const { text } = await api(repo).get(list).expect(200);
      expect(text, list).not.toMatch(/holiday-menu|MULTI_GIT/);
    }

    expect(git(repo, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main\n');
    expect(git(repo, 'log', '--all', '--format=%s').trim().split('\n')).toEqual(messages);
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('is a server, by an ordinary push or by a mirror', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);

    for (const args of [['--all'], ['--mirror']]) {
      const server = createTempDir('multi-git-server-');
      git(server, 'init', '-q', '--bare');
      git(repo, 'push', '-q', ...args, server);

      expect(git(server, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main\n');
      expect(has(server, tip)).toBe(false);
    }
  });
});

describe('a linked worktree', () => {
  /** A worktree that an old branch is deleted from. */
  async function deletedFromLinked(): Promise<{ repo: string; linked: string; tip: string }> {
    const repo = createRepoWithHistory();
    const linked = path.join(createTempDir('multi-git-linked-'), 'linked');
    git(repo, 'worktree', 'add', '-q', '-b', 'linked', linked);
    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(linked, 'holiday-menu');
    return { repo, linked, tip };
  }

  it('has its work kept through a clean-up of the main one, and the other way round', async () => {
    const { repo, linked, tip } = await deletedFromLinked();
    const other = oldBranch(repo, 'other');
    await deleteBranch(repo, 'other');

    git(repo, 'gc', '--quiet', '--prune=now');
    git(linked, 'gc', '--quiet', '--prune=now');

    expect(left(repo, [tip, other])).toEqual([tip, other]);
    // Each in the list of the folder it was deleted from.
    expect((await points(linked)).map((point) => point.label)).toEqual([
      'Delete branch holiday-menu'
    ]);
    expect((await points(repo)).map((point) => point.label)).toEqual(['Delete branch other']);
  });

  it('leaves nothing behind when it is removed', async () => {
    const { repo, linked, tip } = await deletedFromLinked();
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);
    expect(keepers(repo)).not.toEqual([]);

    git(repo, 'worktree', 'remove', linked);

    expect(keepers(repo)).toEqual([]);
    cleanUpLater(repo);
    expect(has(repo, tip)).toBe(false);
  });
});

describe('a repository that stores its refs as a reftable', () => {
  it('keeps the work and lets go of it all the same', async () => {
    vi.stubEnv('GIT_DEFAULT_REF_FORMAT', 'reftable');
    const repo = createRepoWithHistory();
    // Git before 2.45 has no such format and made an ordinary one.
    const isReftable = fs.existsSync(path.join(repo, '.git', 'reftable'));

    const tip = oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);
    expect(git(repo, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main\n');
    // Not as files, or this did not test what it says.
    expect(keepers(repo).length === 0).toBe(isReftable);

    await forget(repo, (await newest(repo)).id);
    cleanUpLater(repo);
    expect(has(repo, tip)).toBe(false);
  });
});

/** A point as 6.0.4 wrote it: the names of commits, and nothing that keeps those. */
const older = (id: string, refs: Record<string, string>): RecoveryPoint => ({
  id,
  operation: 'branch-delete',
  label: `Delete ${id}`,
  refs,
  headRef: 'refs/heads/main',
  createdAt: new Date(Date.now() - DAY * 1000).toISOString(),
  expiresAt: new Date(Date.now() + 13 * DAY * 1000).toISOString()
});

describe('points that an earlier version recorded', () => {
  it('are kept from the first time they are listed, except for what is gone', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    git(repo, 'branch', '-D', 'holiday-menu');
    writeJournal(repo, [
      older('gone-already', { 'refs/heads/gone': '1'.repeat(40) }),
      older('still-there', { 'refs/heads/holiday-menu': tip }),
      { ...older('for-good', { 'refs/heads/holiday-menu': tip }), expiresAt: null }
    ]);

    const listed = await points(repo);
    cleanUp(repo);

    expect(has(repo, tip)).toBe(true);
    expect(listed.map((point) => point.removed?.[0]?.state)).toEqual(['collected', 'gone', 'gone']);

    // Once is enough: git is not asked again, not even about the missing one.
    clearLogBuffer();
    await points(repo);
    expect(commands()).not.toContain('update-ref');
    expect(commands()).not.toContain('cat-file');

    // The first of the two is due long before the one without an expiry.
    await forget(repo, 'for-good');
    const due = `@${Math.floor(Date.now() / 1000) + 14 * DAY} +0000`;
    git(repo, 'reflog', 'expire', '--all', `--expire=${due}`, `--expire-unreachable=${due}`);
    git(repo, 'gc', '--quiet', '--prune=now');
    expect(has(repo, tip)).toBe(false);
  });

  it('are kept while a merge is unfinished too', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    git(repo, 'branch', '-D', 'holiday-menu');
    writeJournal(repo, [older('still-there', { 'refs/heads/holiday-menu': tip })]);
    fs.writeFileSync(path.join(repo, '.git', 'MERGE_HEAD'), git(repo, 'rev-parse', 'HEAD'));

    await points(repo);
    cleanUp(repo);

    expect(has(repo, tip)).toBe(true);
  });
});

describe('what it costs', () => {
  it('is one git process for an operation, however many commits it records', async () => {
    const repo = createRepoWithHistory();
    const names = ['one', 'two', 'three'];
    oldBranches(repo, ...names);

    clearLogBuffer();
    await api(repo)
      .post('/api/git/branches/delete-many')
      .send({ branches: names, force: true })
      .expect(200);

    expect(commands().filter((command) => command === 'update-ref')).toHaveLength(1);
  });

  it('is three for a point with a great many commits, such as a removed remote', async () => {
    const repo = createRepoWithHistory();
    const names = Array.from({ length: 150 }, (_, index) => `topic-${index}`);
    const tips = oldBranches(repo, ...names);
    // Not everything a ref names is a commit.
    git(repo, 'tag', '-a', '-m', 'first', 'v1', 'main');
    const tag = git(repo, 'rev-parse', 'refs/tags/v1').trim();
    const refs = names.map((name, index) => [`refs/remotes/old/${name}`, tips[index] as string]);
    const point = older('remote', Object.fromEntries([...refs, ['refs/remotes/old/v1', tag]]));

    clearLogBuffer();
    await keepCommits(repo, point);
    expect(commands()).toEqual(['rev-list', 'hash-object', 'update-ref']);

    git(repo, 'branch', '-D', ...names);
    git(repo, 'tag', '-d', 'v1');
    cleanUpLater(repo);
    expect(left(repo, tips)).toEqual(tips);
    expect(git(repo, 'cat-file', '-t', tag)).toBe('tag\n');
    expect(git(repo, 'log', '--all', '--format=%s')).toBe('feat: add app\ndocs: add readme\n');

    await letGo(repo, [point]);
    cleanUpLater(repo);
    expect(left(repo, tips)).toEqual([]);
  });

  it('is nothing for a refresh', async () => {
    const repo = createRepoWithHistory();
    oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');

    clearLogBuffer();
    await points(repo);

    // The reflog, and the two reads that say where the branch stands now.
    expect(commands().sort()).toEqual(['for-each-ref', 'reflog', 'rev-list']);
  });
});

describe('when git will not have it', () => {
  /** A hook of the user's that refuses every ref it does not know. */
  function refuseUnknownRefs(repo: string): () => void {
    const hook = path.join(repo, '.git', 'hooks', 'reference-transaction');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(
      hook,
      '#!/bin/sh\nif [ "$1" = prepared ] && grep -q MULTI_GIT; then exit 1; fi\nexit 0\n',
      { mode: 0o755 }
    );
    return () => fs.rmSync(hook);
  }

  const problems = (): string[] =>
    logBuffer()
      .map((entry) => entry.text)
      .filter((text) => text.startsWith('Safety Net could not keep'));

  it('goes ahead with the operation, says so, and does not ask on every refresh', async () => {
    const repo = createRepoWithHistory();
    const tip = oldBranch(repo, 'holiday-menu');
    const allow = refuseUnknownRefs(repo);

    await deleteBranch(repo, 'holiday-menu');
    expect(problems()).toHaveLength(1);
    expect((await newest(repo)).removed?.[0]).toMatchObject({ state: 'gone', oid: tip });

    // The first listing has another go at it, and the ones after that do not.
    await points(repo);
    await points(repo);
    expect(problems()).toHaveLength(2);

    // The next start does, and by then nothing is in the way.
    allow();
    clearRecoveryCache();
    expect((await newest(repo)).kept).toBe(true);
    cleanUp(repo);
    expect(has(repo, tip)).toBe(true);
  });

  it('does not say a point is gone while its commits are still kept', async () => {
    const repo = createRepoWithHistory();
    oldBranch(repo, 'leaked-password');
    await deleteBranch(repo, 'leaked-password');
    const { id } = await newest(repo);

    // What a git that was killed part-way leaves behind.
    git(repo, 'config', 'core.packedRefsTimeout', '0');
    const lock = path.join(repo, '.git', 'packed-refs.lock');
    fs.writeFileSync(lock, '');

    const { body } = await api(repo).delete('/api/git/recovery').send({ id }).expect(500);
    expect(body.error).toMatch(/^The recovery point was not removed.*packed-refs\.lock/s);
    expect((await points(repo)).map((point) => point.id)).toEqual([id]);

    fs.rmSync(lock);
    await forget(repo, id);
    expect(await points(repo)).toEqual([]);
    expect(keepers(repo)).toEqual([]);
  });

  it('drops an expired point later when it cannot be let go of now', async () => {
    const repo = createRepoWithHistory();
    oldBranch(repo, 'holiday-menu');
    await deleteBranch(repo, 'holiday-menu');
    const { id } = await newest(repo);
    const later = Date.now() + 15 * DAY * 1000;

    git(repo, 'config', 'core.packedRefsTimeout', '0');
    const lock = path.join(repo, '.git', 'packed-refs.lock');
    fs.writeFileSync(lock, '');

    // Not listed any more, but on record for as long as its commits are kept.
    expect(await listRecoveryPoints(repo, { now: later })).toEqual([]);
    expect(readJournal(repo).map((point) => point.id)).toEqual([id]);

    fs.rmSync(lock);
    clearRecoveryCache();
    expect(await listRecoveryPoints(repo, { now: later })).toEqual([]);
    expect(readJournal(repo)).toEqual([]);
    expect(keepers(repo)).toEqual([]);
  });

  it.each([
    { version: '2.25', refusal: 'fatal: unknown command: start\n' },
    { version: '2.29', refusal: 'fatal: transaction is closed\n' }
  ])('takes the commits one by one with git $version', async ({ refusal }) => {
    const repo = createRepoWithHistory();
    const names = ['one', 'two', 'three'];
    const tips = oldBranches(repo, ...names);

    const actual = vi.mocked(runGitCommand).getMockImplementation() as typeof runGitCommand;
    vi.mocked(runGitCommand).mockImplementation(
      async (folder, args, key, options: GitCommandOptions = {}) => {
        if (String(options.input ?? '').startsWith('start\n')) {
          throw new GitError('git exited with code 128', { stderr: refusal, exitCode: 128 });
        }
        return actual(folder, args, key, options);
      }
    );

    try {
      await api(repo)
        .post('/api/git/branches/delete-many')
        .send({ branches: names, force: true })
        .expect(200);
    } finally {
      vi.mocked(runGitCommand).mockImplementation(actual);
    }

    cleanUp(repo);
    expect(left(repo, tips)).toEqual(tips);
  });
});

describe('when the journal cannot be written', () => {
  it('goes ahead, and keeps nothing that no point would show for it', async () => {
    const repo = createRepoWithHistory();
    oldBranch(repo, 'holiday-menu');
    // Something else is in its place.
    fs.mkdirSync(journalFile(repo), { recursive: true });

    await deleteBranch(repo, 'holiday-menu');

    expect(await points(repo)).toEqual([]);
    expect(keepers(repo)).toEqual([]);
  });
});

describe('several things at once', () => {
  it('neither lose a point nor leave one without its commits', async () => {
    const repo = createRepoWithHistory();
    const names = ['one', 'two', 'three', 'four'];
    const tips = oldBranches(repo, ...names);

    await Promise.all([
      ...names.map((name) => deleteBranch(repo, name)),
      points(repo),
      points(repo)
    ]);

    const recorded = readJournal(repo);
    expect(recorded.map((point) => point.label).sort()).toEqual(
      names.map((name) => `Delete branch ${name}`).sort()
    );
    expect(recorded.every((point) => point.kept === true)).toBe(true);
    cleanUp(repo);
    expect(left(repo, tips)).toEqual(tips);
  });
});

describe('the name of the private reflog', () => {
  it('is one that git keeps per worktree, and never what the journal says', () => {
    // Capital letters and underscores: with anything else git would keep it for
    // all worktrees together, or read more than a name.
    for (const id of ['mjk3x9ab-f8k2zq', '0', 'x\ndelete refs/heads/main', '../../HEAD', '']) {
      expect(keeperRef(id)).toMatch(/^MULTI_GIT_RECOVERY_[A-P]{16}_HEAD$/);
    }
    expect(keeperRef('one')).not.toBe(keeperRef('two'));
  });
});
