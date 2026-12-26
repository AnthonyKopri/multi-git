// The way back from removing a remote and from pruning one, against real
// repositories.
//
// The server is a bare repository in a temp folder. The branches under test are
// known to the clone only as the server's, each with a commit of its own, which
// is the case where losing the remote-tracking branch loses the work.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request, { type Test } from './helpers/request';
import type { Express } from 'express';

import { createApp } from '../src/server/app';
import { clearLogBuffer, logBuffer } from '../src/server/logs';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { clearCheckpoints, listCheckpoints } from '../src/server/safety-net/checkpoints';
import { clearRecoveryCache } from '../src/server/safety-net/recovery';
import type { ListedRecoveryPoint, RecoveryOperation } from '../src/shared/recovery-types';
import {
  cleanupRepos,
  createEmptyRepo,
  createRepoWithHistory,
  createTempDir,
  git,
  writeFile
} from './helpers/temp-repo';

const app: Express = createApp();

function api(repo: string) {
  const agent = request(app);
  const headers = (req: Test): Test => req.set('Host', '127.0.0.1').set('x-repo-path', repo);

  return {
    get: (url: string) => headers(agent.get(url)),
    post: (url: string) => headers(agent.post(url)),
    delete: (url: string) => headers(agent.delete(url))
  };
}

const removeRemote = (repo: string, name = 'origin'): Test =>
  api(repo).delete('/api/remotes').send({ name });
const prune = (repo: string, name = 'origin'): Test =>
  api(repo).post('/api/remotes/prune').send({ name });
const bringBack = (repo: string, body: object): Test =>
  api(repo).post('/api/git/recovery/bring-back').send(body);

async function points(repo: string): Promise<ListedRecoveryPoint[]> {
  const { body } = await api(repo).get('/api/git/recovery').expect(200);
  return body.points;
}

/** The newest point an operation recorded, as the recovery window receives it. */
async function pointFor(repo: string, operation: RecoveryOperation): Promise<ListedRecoveryPoint> {
  const point = (await points(repo)).find((candidate) => candidate.operation === operation);
  expect(point, `no ${operation} point was recorded`).toBeDefined();
  return point as ListedRecoveryPoint;
}

const journalFile = (repo: string): string =>
  path.join(repo, '.git', 'multi-git', 'recovery.json');

/** Puts a point in the journal the way an earlier version wrote it. */
function writeOldPoint(
  repo: string,
  operation: RecoveryOperation,
  label: string,
  refs: Record<string, string> = {}
): void {
  const head = git(repo, 'rev-parse', 'HEAD').trim();
  fs.mkdirSync(path.dirname(journalFile(repo)), { recursive: true });
  fs.writeFileSync(
    journalFile(repo),
    JSON.stringify([
      {
        id: 'from-before',
        operation,
        label,
        refs: { HEAD: head, 'refs/heads/main': head, ...refs },
        headRef: 'refs/heads/main',
        createdAt: new Date().toISOString(),
        expiresAt: null
      }
    ])
  );
}

/** A branch with a commit of its own, left behind for main. Returns its tip. */
function branchWithWork(repo: string, name: string): string {
  const file = `${name.replaceAll('/', '-')}.txt`;
  git(repo, 'checkout', '-q', '-b', name, 'main');
  writeFile(repo, file, `work on ${name}\n`);
  git(repo, 'add', file);
  git(repo, 'commit', '-q', '-m', `work on ${name}`);
  const tip = git(repo, 'rev-parse', 'HEAD').trim();
  git(repo, 'checkout', '-q', 'main');
  return tip;
}

/** The branches of the server that no local branch is on. */
const REMOTE_ONLY = ['fix/hours', 'holiday-menu'];

/** A server and a clone of it, made once and copied for each test. */
let original = '';
let tips: Record<string, string> = {};

beforeAll(() => {
  original = createTempDir('multi-git-shop-');
  const repo = path.join(original, 'web');
  fs.renameSync(createRepoWithHistory(), repo);
  git(original, 'init', '-q', '--bare', '--initial-branch=main', 'shop.git');

  tips = Object.fromEntries(REMOTE_ONLY.map((name) => [name, branchWithWork(repo, name)]));
  // A relative address, so that a copy of the two still belongs together.
  git(repo, 'remote', 'add', 'origin', '../shop.git');
  git(repo, 'push', '-q', 'origin', ...REMOTE_ONLY);
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  git(repo, 'branch', '-q', '-D', ...REMOTE_ONLY);
});

/** A repository that follows main on a server, and knows two more branches of it. */
function cloneOfServer(): { repo: string; server: string } {
  const copy = createTempDir('multi-git-shop-');
  fs.cpSync(original, copy, { recursive: true });
  return { repo: path.join(copy, 'web'), server: path.join(copy, 'shop.git') };
}

/** Where a ref points, or an empty string when there is no such ref. */
function tipOf(repo: string, ref: string): string {
  return git(repo, 'for-each-ref', ref, '--format=%(objectname)').trim();
}

/** Where the user is standing, which bringing something back must not touch. */
function standing(repo: string): { branch: string; head: string; status: string } {
  return {
    branch: git(repo, 'symbolic-ref', 'HEAD').trim(),
    head: git(repo, 'rev-parse', 'HEAD').trim(),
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

beforeEach(() => {
  clearRepoPathCache();
  clearCheckpoints();
  clearRecoveryCache();
});

afterAll(() => {
  cleanupRepos();
});

describe('the branches a prune deleted', () => {
  it('are listed by name, and come back as local branches that a fetch leaves alone', async () => {
    const { repo, server } = cloneOfServer();
    git(server, 'branch', '-D', ...REMOTE_ONLY);
    await prune(repo).expect(200);
    expect(tipOf(repo, 'refs/remotes/origin/holiday-menu')).toBe('');
    carryOnWorking(repo);
    const before = standing(repo);

    const point = await pointFor(repo, 'remote-prune');
    expect(point.removed).toEqual(
      REMOTE_ONLY.map((name) => ({
        kind: 'branch',
        name,
        remoteBranch: `origin/${name}`,
        oid: tips[name],
        subject: `work on ${name}`,
        state: 'gone'
      }))
    );

    const { body } = await bringBack(repo, { pointId: point.id }).expect(200);

    expect(body.restored).toBe(2);
    expect(body.results[1].label).toBe(
      `Brought back origin/holiday-menu at ${tips['holiday-menu']?.slice(0, 8)}, as the local branch holiday-menu.`
    );
    // A remote-tracking branch would be gone again after this.
    git(repo, 'fetch', '-q', '--prune', 'origin');
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
    expect(tipOf(repo, 'refs/heads/fix/hours')).toBe(tips['fix/hours']);
    expect(standing(repo)).toEqual(before);
  });

  it('come back one at a time, by either name', async () => {
    const { repo, server } = cloneOfServer();
    git(server, 'branch', '-D', ...REMOTE_ONLY);
    await prune(repo).expect(200);
    const { id } = await pointFor(repo, 'remote-prune');

    await bringBack(repo, { pointId: id, branches: ['origin/fix/hours'] }).expect(200);
    expect(tipOf(repo, 'refs/heads/fix/hours')).toBe(tips['fix/hours']);
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe('');

    await bringBack(repo, { pointId: id, branches: ['holiday-menu'] }).expect(200);
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
  });

  it('are told apart when one is called what the list calls another', async () => {
    const { repo, server } = cloneOfServer();
    // The server's own `origin/holiday-menu`, next to its `holiday-menu`.
    git(repo, 'update-ref', 'refs/remotes/origin/origin/holiday-menu', tips['fix/hours'] ?? '');
    git(server, 'branch', '-D', 'holiday-menu');
    await prune(repo).expect(200);
    const { id } = await pointFor(repo, 'remote-prune');

    await bringBack(repo, { pointId: id, branches: ['origin/holiday-menu'] }).expect(200);

    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
    expect(tipOf(repo, 'refs/heads/origin/holiday-menu')).toBe('');
  });

  it('lose the whole name of a remote that has a slash in it', async () => {
    const { repo, server } = cloneOfServer();
    git(repo, 'remote', 'rename', 'origin', 'team/fork');
    git(server, 'branch', '-D', 'fix/hours');
    await prune(repo, 'team/fork').expect(200);

    const { removed } = await pointFor(repo, 'remote-prune');
    expect(removed).toEqual([
      expect.objectContaining({ name: 'fix/hours', remoteBranch: 'team/fork/fix/hours' })
    ]);
  });

  it('are not mistaken for a local branch that is called the same', async () => {
    const { repo, server } = cloneOfServer();
    git(repo, 'branch', 'origin/holiday-menu', 'main');
    git(server, 'branch', '-D', 'holiday-menu');
    await prune(repo).expect(200);

    const point = await pointFor(repo, 'remote-prune');
    expect(point.refs['refs/remotes/origin/holiday-menu']).toBe(tips['holiday-menu']);
    expect(point.removed?.map((item) => item.oid)).toEqual([tips['holiday-menu']]);
  });

  it('leave a local branch that has the name by then as it is', async () => {
    const { repo, server } = cloneOfServer();
    git(server, 'branch', '-D', 'holiday-menu');
    await prune(repo).expect(200);
    git(repo, 'branch', 'holiday-menu', 'main');
    const main = git(repo, 'rev-parse', 'main').trim();

    const point = await pointFor(repo, 'remote-prune');
    expect(point.removed?.[0]).toMatchObject({ state: 'replaced', currentOid: main });

    const { body } = await bringBack(repo, { pointId: point.id }).expect(409);
    expect(body.error).toContain('To get origin/holiday-menu back, create a branch at');
    expect(body.error).toContain(tips['holiday-menu']?.slice(0, 8));
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(main);
  });

  it('need nothing once the server has them again', async () => {
    const { repo, server } = cloneOfServer();
    git(server, 'branch', '-D', 'holiday-menu');
    await prune(repo).expect(200);
    git(server, 'branch', 'holiday-menu', tips['holiday-menu'] ?? '');
    git(repo, 'fetch', '-q', 'origin');

    expect((await pointFor(repo, 'remote-prune')).removed?.[0]?.state).toBe('present');
  });

  it('are listed for a point from an earlier version too', async () => {
    const { repo } = cloneOfServer();
    writeOldPoint(repo, 'remote-prune', 'Pruned 1 stale ref(s) from origin', {
      'origin/holiday-menu': tips['holiday-menu'] ?? ''
    });
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/holiday-menu');

    const { removed } = await pointFor(repo, 'remote-prune');
    expect(removed).toEqual([
      expect.objectContaining({
        name: 'holiday-menu',
        remoteBranch: 'origin/holiday-menu',
        state: 'gone'
      })
    ]);

    await bringBack(repo, { pointId: 'from-before' }).expect(200);
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
  });

  it('leave no point when there were none', async () => {
    const { repo } = cloneOfServer();

    const { body } = await prune(repo).expect(200);

    expect(body.pruned).toEqual([]);
    expect(await points(repo)).toEqual([]);
  });
});

describe('a removed remote', () => {
  /** Everything removing a remote can change: the settings and its branches. */
  function configured(repo: string): { settings: string[]; branches: string[] } {
    const lines = (text: string): string[] => text.split('\n').filter(Boolean);
    return {
      settings: lines(git(repo, 'config', '--local', '--list')).sort(),
      branches: lines(
        git(repo, 'for-each-ref', 'refs/remotes', '--format=%(refname) %(objectname) %(symref)')
      )
    };
  }

  it('comes back with its settings, its branches and the branches that followed it', async () => {
    const { repo } = cloneOfServer();
    git(repo, 'remote', 'set-head', 'origin', 'main');
    git(repo, 'config', '--add', 'remote.origin.fetch', '+refs/pull/*:refs/remotes/origin/pull/*');
    git(repo, 'config', 'remote.origin.pushurl', 'git@example.com:shop/web.git');
    git(repo, 'config', 'remote.origin.prune', 'true');
    git(repo, 'config', 'remote.pushDefault', 'origin');
    git(repo, 'branch', 'mine');
    git(repo, 'config', 'branch.mine.pushRemote', 'origin');
    const before = configured(repo);

    await removeRemote(repo).expect(200);
    expect(configured(repo).branches).toEqual([]);
    carryOnWorking(repo);
    const here = standing(repo);

    const point = await pointFor(repo, 'remote-remove');
    expect(point.remoteState).toBe('gone');
    expect(point.removed?.map((item) => item.remoteBranch)).toEqual([
      'origin/fix/hours',
      'origin/holiday-menu',
      'origin/main'
    ]);

    const { body } = await bringBack(repo, { pointId: point.id }).expect(200);

    expect(body.results).toEqual([
      {
        kind: 'remote',
        name: 'origin',
        oid: '',
        outcome: 'restored',
        label: 'Added the remote origin again, with 3 branches. main follows it again.'
      }
    ]);
    expect(configured(repo)).toEqual(before);
    expect(standing(repo)).toEqual(here);
    // Nothing became a local branch: that is only for one asked for by name.
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe('');
    expect((await pointFor(repo, 'remote-remove')).remoteState).toBe('present');
    await bringBack(repo, { pointId: point.id }).expect(409);
  });

  it('gives back one branch without the remote', async () => {
    const { repo } = cloneOfServer();
    await removeRemote(repo).expect(200);

    const { id } = await pointFor(repo, 'remote-remove');
    await bringBack(repo, { pointId: id, branches: ['holiday-menu'] }).expect(200);

    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
    expect(git(repo, 'remote').trim()).toBe('');
  });

  it('keeps no sign-in, neither on disk nor in an answer', async () => {
    const repo = createRepoWithHistory();
    git(repo, 'remote', 'add', 'origin', 'https://shop:s3cret-token@example.com/shop/web.git');
    git(repo, 'config', 'remote.origin.pushurl', 'https://s3cret-token@example.com/shop/web.git');
    git(repo, 'config', 'remote.origin.proxy', 'http://shop:s3cret-token@proxy.example.com');
    await removeRemote(repo).expect(200);
    clearLogBuffer();

    const point = await pointFor(repo, 'remote-remove');
    expect(point.remote?.settings?.['url']).toEqual(['https://example.com/shop/web.git']);
    expect(point.remote?.leftOut).toEqual(['sign-in', 'proxy']);
    expect(JSON.stringify(point)).not.toContain('s3cret');
    expect(fs.readFileSync(journalFile(repo), 'utf8')).not.toContain('s3cret');

    const { body } = await bringBack(repo, { pointId: point.id }).expect(200);

    expect(body.results[0].label).toBe(
      'Added the remote origin again. Never saved, and so not set again: sign-in, proxy.'
    );
    expect(JSON.stringify(body)).not.toContain('s3cret');
    expect(JSON.stringify(logBuffer())).not.toContain('s3cret');
    expect(git(repo, 'config', '--get-regexp', '^remote\\.').trim().split('\n').sort()).toEqual([
      'remote.origin.fetch +refs/heads/*:refs/remotes/origin/*',
      'remote.origin.pushurl https://example.com/shop/web.git',
      'remote.origin.url https://example.com/shop/web.git'
    ]);
  });

  it('is only named when its address cannot be told apart from a sign-in', async () => {
    const { repo } = cloneOfServer();
    // A slash in a token has to be escaped, and here it was not.
    git(repo, 'config', 'remote.origin.url', 'https://shop:s3cret/token@example.com/web.git');
    await removeRemote(repo).expect(200);

    const point = await pointFor(repo, 'remote-remove');
    expect(point.wayBack).toBe('remotes');
    expect(point.remoteState).toBeUndefined();
    expect(fs.readFileSync(journalFile(repo), 'utf8')).not.toMatch(/s3cret|token/);

    // Its branches are on record all the same.
    await bringBack(repo, { pointId: point.id, branches: ['holiday-menu'] }).expect(200);
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(tips['holiday-menu']);
  });

  it('counts the local branches that follow it again when there are many', async () => {
    const { repo } = cloneOfServer();
    for (const name of ['one', 'two', 'three']) {
      git(repo, 'branch', '-q', '--track', name, 'origin/main');
    }
    await removeRemote(repo).expect(200);

    const { id } = await pointFor(repo, 'remote-remove');
    const { body } = await bringBack(repo, { pointId: id }).expect(200);

    expect(body.results[0].label).toContain('4 local branches follow it again.');
    expect(git(repo, 'config', 'branch.two.remote').trim()).toBe('origin');
  });

  it('leaves another remote that has the name by then as it is', async () => {
    const { repo } = cloneOfServer();
    await removeRemote(repo).expect(200);
    git(repo, 'remote', 'add', 'origin', 'https://shop:token@example.com/other.git');
    const before = configured(repo);

    const point = await pointFor(repo, 'remote-remove');
    expect(point.remoteState).toBe('replaced');

    const { body } = await bringBack(repo, { pointId: point.id }).expect(409);
    expect(body.error).toMatch(/already a remote named origin, so it was left as it is/);
    expect(configured(repo)).toEqual(before);
  });

  it('leaves a branch that follows something else by then as it is', async () => {
    const { repo } = cloneOfServer();
    await removeRemote(repo).expect(200);
    git(repo, 'remote', 'add', 'backup', createTempDir());
    git(repo, 'config', 'branch.main.remote', 'backup');
    git(repo, 'config', 'branch.main.merge', 'refs/heads/copy');

    const { id } = await pointFor(repo, 'remote-remove');
    await bringBack(repo, { pointId: id }).expect(200);

    expect(git(repo, 'config', 'branch.main.remote').trim()).toBe('backup');
    expect(git(repo, 'config', '--get-all', 'branch.main.merge').trim()).toBe('refs/heads/copy');
  });

  it("comes back whole after Git's own clean-up, for as long as its point lasts", async () => {
    const { repo } = cloneOfServer();
    await removeRemote(repo).expect(200);
    // Branches that were only ever fetched are not in the reflog of HEAD. These
    // are, because they were made here, and that alone would keep them.
    git(repo, 'reflog', 'expire', '--expire=now', 'HEAD');
    git(repo, 'gc', '-q', '--prune=now');

    const { id } = await pointFor(repo, 'remote-remove');
    const { body } = await bringBack(repo, { pointId: id }).expect(200);

    expect(body.results[0].label).toBe(
      'Added the remote origin again, with 3 branches. main follows it again.'
    );
    for (const name of REMOTE_ONLY) {
      expect(tipOf(repo, `refs/remotes/origin/${name}`)).toBe(tips[name]);
    }
  });

  it('comes back without the branches whose commits Git has cleaned up, and says so', async () => {
    const { repo } = cloneOfServer();
    await removeRemote(repo).expect(200);
    git(repo, 'reflog', 'expire', '--expire=now', '--all');
    git(repo, 'gc', '-q', '--prune=now');

    const { id } = await pointFor(repo, 'remote-remove');
    const { body } = await bringBack(repo, { pointId: id }).expect(200);

    expect(body.results[0].label).toBe(
      'Added the remote origin again, with 1 branch. Git has cleaned up the commits of 2 more. A fetch gets back what the server still has. main follows it again.'
    );
    git(repo, 'fetch', '-q', 'origin');
    expect(tipOf(repo, 'refs/remotes/origin/holiday-menu')).not.toBe('');
  });

  it('comes back in a repository without commits', async () => {
    const repo = createEmptyRepo();
    git(repo, 'remote', 'add', 'origin', 'git@example.com:shop/web.git');
    await removeRemote(repo).expect(200);

    const { id } = await pointFor(repo, 'remote-remove');
    await bringBack(repo, { pointId: id }).expect(200);

    expect(git(repo, 'remote', 'get-url', 'origin').trim()).toBe('git@example.com:shop/web.git');
  });

  it('says where to add it again when an earlier version removed it', async () => {
    const repo = createRepoWithHistory();
    writeOldPoint(repo, 'remote-remove', 'Removed remote origin');

    const point = await pointFor(repo, 'remote-remove');
    expect(point).toMatchObject({ wayBack: 'remotes', removed: [] });

    const { body } = await bringBack(repo, { pointId: point.id }).expect(400);
    expect(body.error).toMatch(/does not record .* the address of a removed remote/);
  });

  it('leaves no point when there was no such remote', async () => {
    const repo = createRepoWithHistory();

    await removeRemote(repo, 'nope').expect(404);

    expect(await points(repo)).toEqual([]);
  });
});

it('puts neither of them in the one-click undo list, which can do nothing but reset', async () => {
  const { repo, server } = cloneOfServer();
  git(server, 'branch', '-D', 'holiday-menu');

  await prune(repo).expect(200);
  await removeRemote(repo).expect(200);

  expect((await points(repo)).map((point) => point.label)).toEqual([
    'Removed remote origin',
    'Pruned 1 stale ref(s) from origin'
  ]);
  expect(listCheckpoints(repo)).toEqual([]);
});
