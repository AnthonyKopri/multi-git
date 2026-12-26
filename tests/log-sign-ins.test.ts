// What the Terminal Log must not show: the sign-in that can be written into an
// address, as in `https://name:token@host/repo.git`.
//
// Every token here is made up, and nothing goes over the network. Git is told
// that the address stands for a repository in a temp folder, and it only finds
// that when it is given the real address, sign-in included.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import type { Request, Response } from 'express';

import request from './helpers/request';
import { createApp } from '../src/server/app';
import { GitError, runGitCommand, tryGitCommand } from '../src/server/git/run';
import { clearLogBuffer, logBuffer } from '../src/server/logs';
import { errorHandler } from '../src/server/middleware/error-handler';
import { redactAddress, redactSignIns } from '../src/server/process/redact';
import { cleanupRepos, createRepoWithHistory, createTempDir, git } from './helpers/temp-repo';

const URL = 'https://shop:MADEUP-token@example.test/shop/web.git';
const SHOWN = 'https://***@example.test/shop/web.git';
const NO_PATH = 'https://shop:MADEUP@example.test';

let repo: string;
let elsewhere: string;

beforeAll(async () => {
  const server = createRepoWithHistory();
  elsewhere = createTempDir();
  // Into the global file of this test's own home folder.
  await runGitCommand(server, ['config', '--global', `url.${server}.insteadOf`, URL]);
  await runGitCommand(server, ['config', '--global', '--add', `url.${server}.insteadOf`, NO_PATH]);
  await runGitCommand(server, ['config', '--global', 'protocol.file.allow', 'always']);
});

beforeEach(() => {
  repo = createRepoWithHistory();
  clearLogBuffer();
});

afterAll(() => cleanupRepos());

const lastEntry = () => logBuffer().at(-1);

describe('a command that is given an address with a sign-in', () => {
  it.each([
    ['remote add', ['remote', 'add', 'shop', URL]],
    ['remote set-url', ['remote', 'set-url', 'origin', URL]],
    ['remote set-url --push', ['remote', 'set-url', '--push', 'origin', URL]],
    ['ls-remote', ['ls-remote', '--quiet', URL]],
    ['submodule add', ['submodule', 'add', '--', URL, 'libs/web']],
    ['config remote.*.url', ['config', '--local', '--replace-all', 'remote.origin.url', URL]],
    ['config remote.*.pushurl', ['config', 'remote.origin.pushurl', URL]],
    ['config url.*, as the value', ['config', 'url.https://example.test/.insteadOf', URL]]
  ])('logs %s without it, and runs with it', async (_name, args) => {
    git(repo, 'remote', 'add', 'origin', 'git@example.test:shop/web.git');

    await runGitCommand(repo, args);

    const expected = args.map((arg) => (arg === URL ? SHOWN : arg));
    expect(lastEntry()?.command?.argv).toEqual(['git', ...expected]);
    expect(lastEntry()?.text).toBe(`git ${expected.join(' ')}`);
    expect(JSON.stringify(logBuffer())).not.toContain('MADEUP');
    if (args[0] === 'remote' || args[0] === 'config') {
      expect(git(repo, 'config', '--local', '--list')).toContain(URL);
    }
  });

  it('logs clone without it, and runs with it', async () => {
    const target = path.join(elsewhere, 'clone');

    await runGitCommand(elsewhere, ['clone', '--progress', '--', URL, target]);

    expect(lastEntry()?.command?.argv).toEqual(['git', 'clone', '--progress', '--', SHOWN, target]);
    expect(lastEntry()?.text).toBe(`git clone --progress -- ${SHOWN} ${target}`);
    expect(git(target, 'config', 'remote.origin.url').trim()).toBe(URL);
  });

  it('does not name the folder of a clone after it', async () => {
    const response = await request(createApp())
      .post('/api/git/clone')
      .set('Host', '127.0.0.1')
      .send({ url: NO_PATH, parentDir: elsewhere })
      .expect(200);

    expect(path.basename(response.body.repoPath)).toBe('example.test');
    expect(JSON.stringify(logBuffer())).not.toContain('MADEUP');
  });

  it('logs config url.* without it when it is in the key', async () => {
    await runGitCommand(repo, ['config', 'url.https://MADEUP@example.test/.insteadOf', 'shop:']);

    expect(lastEntry()?.command?.argv[2]).toBe('url.https://***@example.test/.insteadOf');
    expect(lastEntry()?.text).not.toContain('MADEUP');
  });

  it.each([
    'https://MADEUP@example.test/web.git',
    'HTTPS://shop:MADEUP@KEN@example.test:8443/web.git',
    'https://example.test/web.git?private_token=MADEUP',
    'ssh://git:MADEUP@example.test:2222/web.git',
    'gcrypt::https://shop:MADEUP@example.test/web',
    // Not escaped or mistyped, so that it is not clear where the sign-in ends.
    'https://shop:MADEUP/KEN@example.test/web.git',
    'https://shop:MADEUP#KEN@example.test/web.git',
    'https://MADEUP?KEN@example.test/web.git',
    'https://shop:MADEUP KEN@example.test/web.git',
    'https://shop:MADEUP/example.test/web.git',
    'https://mirror.example.test/https://shop:MADEUP@example.test/web.git',
    'shop:MADEUP@example.test/web.git',
    'https:/shop:MADEUP@example.test/web.git',
    'https//shop:MADEUP@example.test/web.git',
    'htps://MADEUP@example.test/web.git'
  ])('logs nothing of the sign-in in %s', async (url) => {
    await runGitCommand(repo, ['remote', 'add', 'shop', url]);

    expect(JSON.stringify(logBuffer())).not.toMatch(/MADEUP|KEN/);
    expect(git(repo, 'config', 'remote.shop.url').trim()).toBe(url);
  });
});

describe('a command without one', () => {
  it.each([
    [['remote', 'add', 'a', 'https://github.com/owner/repo.git']],
    [['remote', 'add', 'a', 'https://example.test/~shop/web@2.git']],
    [['remote', 'add', 'a', 'https://github.com/owner/repo#readme']],
    [['remote', 'add', 'a', 'git@github.com:owner/repo.git']],
    [['remote', 'add', 'a', 'ssh://git@example.test:2222/~shop/web@2.git']],
    [['remote', 'add', 'a', 'codecommit::eu-west-1://profile@web']],
    [['remote', 'add', 'a', 'C:\\repos\\shop@home']],
    [['remote', 'add', 'a', 'file:///C:/repos/shop@home']],
    [['config', 'user.email', 'me@example.test']],
    [['commit', '--allow-empty', '-m', 'fix(auth): mail me@example.test, see https://example.test/a']],
    [['commit', '--allow-empty', '-m', 'docs: http://localhost:3000/@vite/client and /@types/node']],
    [['log', '--grep', 'https://www.npmjs.com/package/@types/node']],
    [['rev-parse', 'HEAD@{0}', 'stash@{0}']],
    [['show', 'HEAD:icon@2x.png']],
    [['add', '--', 'src/http/client@2.ts']]
  ])('is logged exactly as it ran: git %j', async (args) => {
    await tryGitCommand(repo, args);

    expect(lastEntry()?.command?.argv).toEqual(['git', ...args]);
    expect(lastEntry()?.text).toBe(`git ${args.join(' ')}`);
  });
});

describe('any other line', () => {
  it.each([
    // What Git 2.55 prints, with the token as the name and in a submodule.
    [
      "fatal: could not read Password for 'https://MADEUP@example.test': terminal prompts disabled",
      "fatal: could not read Password for 'https://***@example.test': terminal prompts disabled"
    ],
    [
      "Submodule 'x' (https://shop:MADEUP@example.test/x.git) registered for path 'x'",
      "Submodule 'x' (https://***@example.test/x.git) registered for path 'x'"
    ],
    [
      "fatal: unable to access 'https://shop:MADEUP/KEN@example.test/web.git/': URL rejected",
      "fatal: unable to access 'https://***@example.test/web.git/': URL rejected"
    ],
    [
      "fatal: 'https//shop:MADEUP@example.test/web.git' does not appear to be a git repository",
      "fatal: 'https//***@example.test/web.git' does not appear to be a git repository"
    ]
  ])('from the window is kept without the sign-in: %s', async (text, expected) => {
    await request(createApp())
      .post('/api/logs')
      .set('Host', '127.0.0.1')
      .send({ entries: [{ text, type: 'error' }] })
      .expect(200);

    expect(lastEntry()?.text).toBe(expected);
  });

  // The background server's console output ends up in backend.log.
  it('of a failed request reaches the console without it too', () => {
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = { headersSent: false, status: () => res, json: () => res };

    errorHandler(
      new GitError('git exited with code 128', {
        stderr: "fatal: could not read Password for 'https://MADEUP@example.test'\nhttps://shop:MADEUP@example.test/x"
      }),
      {} as Request,
      res as unknown as Response,
      () => {}
    );

    const [lines] = printed.mock.calls;
    printed.mockRestore();
    expect(lines?.join(' ')).toMatch(/^Request failed: GitError: git exited with code 128\n\s+at /);
    expect(lines?.join(' ')).toContain('https://***@example.test/x');
    expect(lines?.join(' ')).not.toContain('MADEUP');
  });

  // A server can put any text into what Git prints.
  it.each([
    ['letters', `@${'a-'.repeat(200_000)}`],
    ['mistyped addresses', `@${'https//'.repeat(60_000)}`],
    ['a long host', `https://${'a.'.repeat(200_000)}@`]
  ])('is not held up by a long run of %s', (_name, text) => {
    const started = Date.now();
    redactSignIns(text);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('stays the same when it is redacted twice', () => {
    expect(redactSignIns(SHOWN)).toBe(SHOWN);
    expect(redactAddress(SHOWN)).toBe(SHOWN);
  });
});
