// The way back to branches that a fetch removes, against real repositories.
//
// The server is a bare repository in a temp folder. Since the clone last saw it,
// a colleague has had one branch merged by rebase and has deleted both. The clone
// knows the two only as the server's, so the fetch takes its last trace of them.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request, { type Test } from './helpers/request';
import type { Express } from 'express';

import { createApp } from '../src/server/app';
import { readConfig, writeConfig } from '../src/server/config/store';
import { GitError, runGitCommand } from '../src/server/git/run';
import { clearRepoPathCache } from '../src/server/middleware/repo-path';
import { clearCheckpoints, listCheckpoints } from '../src/server/safety-net/checkpoints';
import { fetchWithWayBack } from '../src/server/safety-net/pruning-fetch';
import { clearRecoveryCache } from '../src/server/safety-net/recovery';
import type { ListedRecoveryPoint } from '../src/shared/recovery-types';
import {
  cleanupRepos,
  createRepoWithHistory,
  createTempDir,
  git,
  writeFile
} from './helpers/temp-repo';

// The real thing, except where a test stands in for an older git.
vi.mock('../src/server/git/run', async (original) => {
  const actual = await original<typeof import('../src/server/git/run')>();
  return { ...actual, runGitCommand: vi.fn(actual.runGitCommand) };
});

const app: Express = createApp();

const as = (repo: string, req: Test): Test => req.set('Host', '127.0.0.1').set('x-repo-path', repo);
const post = (repo: string, url: string, body: object = {}): Test =>
  as(repo, request(app).post(url)).send(body);

async function points(repo: string): Promise<ListedRecoveryPoint[]> {
  const { body } = await as(repo, request(app).get('/api/git/recovery')).expect(200);
  return body.points;
}

function commit(repo: string, file: string, contents: string): string {
  writeFile(repo, file, contents);
  git(repo, 'add', file);
  git(repo, 'commit', '-q', '-m', `work on ${file}`);
  return git(repo, 'rev-parse', 'HEAD').trim();
}

/** Where a ref points, or an empty string when there is no such ref. */
const tipOf = (repo: string, ref: string): string =>
  git(repo, 'for-each-ref', ref, '--format=%(objectname)').trim();

let original = '';
/** The tip of the branch that was never merged. */
let unmerged = '';

beforeAll(() => {
  original = createTempDir('multi-git-fetch-');
  const repo = path.join(original, 'web');
  const colleague = path.join(original, 'colleague');
  fs.renameSync(createRepoWithHistory(), repo);
  git(original, 'init', '-q', '--bare', '--initial-branch=main', 'shop.git');
  // A relative address, so that a copy of them all still belongs together.
  git(repo, 'remote', 'add', 'origin', '../shop.git');
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  fs.cpSync(repo, colleague, { recursive: true });

  git(colleague, 'switch', '-q', '-c', 'holiday-menu');
  unmerged = commit(colleague, 'menu.txt', 'goose\n');
  git(colleague, 'switch', '-q', '-c', 'opening-hours', 'main');
  commit(colleague, 'hours.txt', '9 to 5\n');
  commit(colleague, 'hours.txt', '9 to 6\n');
  git(colleague, 'push', '-q', 'origin', 'holiday-menu', 'opening-hours');
  git(repo, 'fetch', '-q', 'origin');

  git(colleague, 'switch', '-q', 'main');
  commit(colleague, 'prices.txt', '1\n');
  git(colleague, 'cherry-pick', 'main..opening-hours');
  commit(colleague, 'hours.txt', 'closed\n');
  git(colleague, 'push', '-q', 'origin', 'main');
  git(colleague, 'push', '-q', 'origin', '--delete', 'holiday-menu', 'opening-hours');
});

/** A copy of the clone, from before it heard of any of that, and of its server. */
function cloneOfServer(): { repo: string; server: string } {
  const copy = createTempDir('multi-git-fetch-');
  fs.cpSync(original, copy, { recursive: true });
  return { repo: path.join(copy, 'web'), server: path.join(copy, 'shop.git') };
}

function setAutoPull(enabled: boolean): void {
  const config = readConfig();
  config.settings = { ...(config.settings ?? { manageSshConfig: false }), autoPull: enabled };
  writeConfig(config);
}

async function fetchGroup(repo: string): Promise<void> {
  writeConfig({ ...readConfig(), recentRepos: [repo], repoGroups: [] });
  const { body } = await post(repo, '/api/repo-groups', { label: 'Shop', repos: [repo] }).expect(200);
  const [{ id }] = body.config.repoGroups;
  const fetched = await post(repo, '/api/repo-groups/fetch', { id }).expect(200);
  expect(fetched.body.results).toMatchObject([{ ok: true }]);
}

/** The one row there is, brought back the way the Recovery window does it. */
async function expectWayBack(repo: string): Promise<void> {
  expect(tipOf(repo, 'refs/remotes/origin/holiday-menu')).toBe('');
  expect(tipOf(repo, 'refs/remotes/origin/opening-hours')).toBe('');

  const [point, ...others] = await points(repo);
  expect(others).toEqual([]);
  expect(point).toMatchObject({
    operation: 'remote-prune',
    label: 'Fetch removed origin/holiday-menu, which is gone on the server',
    remote: { name: 'origin' },
    // The branch that was merged is not among them.
    removed: [
      {
        name: 'holiday-menu',
        remoteBranch: 'origin/holiday-menu',
        oid: unmerged,
        subject: 'work on menu.txt',
        state: 'gone'
      }
    ]
  });

  await post(repo, '/api/git/recovery/bring-back', { pointId: point?.id }).expect(200);
  expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(unmerged);
}

beforeEach(() => {
  clearRepoPathCache();
  clearCheckpoints();
  clearRecoveryCache();
  setAutoPull(false);
});

afterAll(cleanupRepos);

describe('a branch with work that is nowhere else comes back, and a merged one leaves no row', () => {
  it('after the Fetch button and the fetch in the background', async () => {
    const { repo } = cloneOfServer();
    await post(repo, '/api/workflows/fetch', { quiet: true }).expect(200);
    await expectWayBack(repo);
    // A reset would not return it, so it is no business of the one-click undo.
    expect(listCheckpoints(repo)).toEqual([]);
  });

  it('after an automatic pull', async () => {
    setAutoPull(true);
    const { repo, server } = cloneOfServer();
    const { body } = await post(repo, '/api/workflows/fetch', { quiet: true }).expect(200);
    expect(body.autoPull.state).toBe('pulled');
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(git(server, 'rev-parse', 'main'));
    await expectWayBack(repo);
  });

  it('after a plain fetch, which is what agents run', async () => {
    const { repo } = cloneOfServer();
    await post(repo, '/api/git/fetch').expect(200);
    await expectWayBack(repo);
  });

  it('after fetching a group', async () => {
    const { repo } = cloneOfServer();
    await fetchGroup(repo);
    await expectWayBack(repo);
  });

  it('after fetching all remotes with prune', async () => {
    const { repo } = cloneOfServer();
    await post(repo, '/api/remotes/fetch-all', { prune: true }).expect(200);
    await expectWayBack(repo);
  });

  it('after fetching all remotes without it, when the remote is set to prune', async () => {
    const { repo } = cloneOfServer();
    git(repo, 'config', 'remote.origin.prune', 'true');
    await post(repo, '/api/remotes/fetch-all').expect(200);
    await expectWayBack(repo);
  });

  it('after a pull, when git is set to prune', async () => {
    const { repo } = cloneOfServer();
    git(repo, 'config', 'fetch.prune', 'true');
    await post(repo, '/api/workflows/pull').expect(200);
    await expectWayBack(repo);
  });
});

describe('a fetch that did not get to its end', () => {
  it('still leaves a way back when it failed', async () => {
    const { repo, server } = cloneOfServer();
    // Git prunes first. Then the download breaks off, because the server has lost
    // a file of the newest commit.
    const blob = git(server, 'rev-parse', 'main:hours.txt').trim();
    fs.rmSync(path.join(server, 'objects', blob.slice(0, 2), blob.slice(2)));

    await post(repo, '/api/git/fetch').expect(500);
    await expectRecorded(repo);
  });

  it('still leaves a way back when it was cancelled, and passes that on', async () => {
    const { repo } = cloneOfServer();
    const cancelled = new GitError('The operation was cancelled.', { statusCode: 499 });
    const controller = new AbortController();

    await expect(
      fetchWithWayBack(repo, { prune: true, signal: controller.signal }, async (gitOptions) => {
        git(repo, ...gitOptions, 'fetch', '-q', '--prune', 'origin');
        controller.abort();
        throw cancelled;
      })
    ).rejects.toBe(cancelled);
    await expectRecorded(repo);
  });

  /** A merged branch may be in the row as well, for want of what it went into. */
  async function expectRecorded(repo: string): Promise<void> {
    const [point] = await points(repo);
    expect(point?.refs['refs/remotes/origin/holiday-menu']).toBe(unmerged);
    await post(repo, '/api/git/recovery/bring-back', {
      pointId: point?.id,
      branches: ['origin/holiday-menu']
    }).expect(200);
    expect(tipOf(repo, 'refs/heads/holiday-menu')).toBe(unmerged);
  }
});

describe("git's own clean-up at the end of a fetch", () => {
  const packs = (repo: string): string[] =>
    fs.readdirSync(path.join(repo, '.git', 'objects', 'pack')).filter((name) => name.endsWith('.pack'));

  /** Whether the pack from before the fetch was put together with the new one. */
  async function isCleanedUpBy(repo: string): Promise<boolean> {
    const [old = ''] = packs(repo);
    await post(repo, '/api/git/fetch').expect(200);
    return !packs(repo).includes(old);
  }

  /** Work from a month ago, in a repository where a clean-up is due after a fetch. */
  function overdue(): string {
    const { repo } = cloneOfServer();
    git(repo, 'repack', '-q', '-a', '-d');
    for (const [key, value] of Object.entries({
      'maintenance.strategy': 'gc',
      'maintenance.autoDetach': 'false',
      'gc.autoDetach': 'false',
      'gc.autoPackLimit': '1',
      'fetch.unpackLimit': '1'
    })) {
      git(repo, 'config', key, value);
    }

    const monthAgo = Date.now() / 1000 - 30 * 24 * 60 * 60;
    for (const name of fs.readdirSync(path.join(repo, '.git', 'objects', 'pack'))) {
      const file = path.join(repo, '.git', 'objects', 'pack', name);
      fs.chmodSync(file, 0o644);
      fs.utimesSync(file, monthAgo, monthAgo);
    }
    return repo;
  }

  it('does not take the commits of a branch the same fetch removed', async () => {
    const repo = overdue();
    await post(repo, '/api/git/fetch').expect(200);
    await expectWayBack(repo);
  });

  it('is not left out', async () => {
    expect(await isCleanedUpBy(overdue())).toBe(true);
  });

  it('stays off where the user has switched it off', async () => {
    const repo = overdue();
    git(repo, 'config', 'maintenance.auto', 'false');
    expect(await isCleanedUpBy(repo)).toBe(false);
  });

  it('runs with a git that cannot do it in the background', async () => {
    const { repo } = cloneOfServer();
    const actual = vi.mocked(runGitCommand).getMockImplementation() as typeof runGitCommand;
    const cleanUps: string[][] = [];
    vi.mocked(runGitCommand).mockImplementation((where, args, ...rest) => {
      if (args[0] === 'maintenance') {
        cleanUps.push(args.slice(1));
        if (args.includes('--detach')) {
          return Promise.reject(new GitError('git exited with code 129', { exitCode: 129 }));
        }
      }
      return actual(where, args, ...rest);
    });

    try {
      await post(repo, '/api/git/fetch').expect(200);
      await post(repo, '/api/git/fetch').expect(200);
    } finally {
      vi.mocked(runGitCommand).mockImplementation(actual);
    }

    const plain = ['run', '--auto', '--quiet'];
    // It is only asked once.
    expect(cleanUps).toEqual([[...plain, '--detach'], plain, plain]);
  });
});

describe('the rows', () => {
  it('are one for each remote', async () => {
    const { repo, server } = cloneOfServer();
    const fork = path.join(path.dirname(server), 'fork.git');
    fs.cpSync(server, fork, { recursive: true });
    git(repo, 'remote', 'add', 'team/fork', '../fork.git');
    git(repo, 'push', '-q', 'team/fork', 'origin/holiday-menu:refs/heads/their-menu');
    const tree = git(repo, 'rev-parse', 'main^{tree}').trim();
    const theirs = git(repo, 'commit-tree', tree, '-p', 'main', '-m', 'theirs').trim();
    git(repo, 'update-ref', 'refs/remotes/team/fork/their-menu', theirs);
    git(fork, 'branch', '-D', 'their-menu');

    await fetchGroup(repo);

    const found = await points(repo);
    expect(found.map((point) => point.label).sort()).toEqual([
      'Fetch removed origin/holiday-menu, which is gone on the server',
      'Fetch removed team/fork/their-menu, which is gone on the server'
    ]);
    expect(found.flatMap((point) => point.removed?.map((item) => item.name)).sort()).toEqual([
      'holiday-menu',
      'their-menu'
    ]);
  });

  it('list branches that went together in one', async () => {
    const { repo, server } = cloneOfServer();
    git(repo, 'push', '-q', 'origin', 'origin/holiday-menu:refs/heads/summer-menu');
    git(repo, 'update-ref', 'refs/remotes/origin/summer-menu', unmerged);
    git(server, 'branch', '-D', 'summer-menu');

    await post(repo, '/api/git/fetch').expect(200);

    const [point, ...others] = await points(repo);
    expect(others).toEqual([]);
    expect(point?.label).toBe('Fetch removed 2 branches of origin that are gone on the server');
    expect(point?.removed?.map((item) => item.name)).toEqual(['holiday-menu', 'summer-menu']);
  });

  it('are not doubled by two fetches at once', async () => {
    const { repo } = cloneOfServer();
    let waiting = 0;
    let arrived = (): void => {};
    const both = new Promise<void>((resolve) => (arrived = resolve));
    const fetch = async (gitOptions: readonly string[]): Promise<void> => {
      waiting += 1;
      if (waiting === 2) {
        git(repo, ...gitOptions, 'fetch', '-q', '--prune', 'origin');
        arrived();
      }
      await both;
    };

    await Promise.all([
      fetchWithWayBack(repo, { prune: true }, fetch),
      fetchWithWayBack(repo, { prune: true }, fetch)
    ]);

    await expectWayBack(repo);
  });

  it('do not repeat a remote that is removed in the meantime', async () => {
    const { repo } = cloneOfServer();
    await fetchWithWayBack(repo, { prune: true }, async () => {
      await as(repo, request(app).delete('/api/remotes')).send({ name: 'origin' }).expect(200);
    });
    expect((await points(repo)).map((point) => point.operation)).toEqual(['remote-remove']);
  });

  it('do not name origin/HEAD, which only stands for a branch', async () => {
    const { repo } = cloneOfServer();
    git(repo, 'remote', 'set-head', 'origin', 'holiday-menu');
    await post(repo, '/api/git/fetch').expect(200);
    await expectWayBack(repo);
  });

  it('are not made when nothing was removed, or git does not prune', async () => {
    const { repo } = cloneOfServer();
    await post(repo, '/api/workflows/pull').expect(200);
    expect(tipOf(repo, 'refs/remotes/origin/holiday-menu')).toBe(unmerged);

    git(repo, 'branch', '-q', 'mine', 'origin/holiday-menu');
    await post(repo, '/api/git/fetch').expect(200);
    expect(tipOf(repo, 'refs/remotes/origin/holiday-menu')).toBe('');
    expect(await points(repo)).toEqual([]);
  });
});
