// The terminal UI, rendered for real into a fake terminal.
//
// Keys go in the way a terminal sends them, frames come out, and the backend
// is the real API on a real repository. What is pinned is what the plan asked
// of it: Vim-style keys, a leader menu that shows its continuations, a palette
// that finds workflows by name or intent, and no key typed into an input ever
// reaching an action.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { Text, render } from 'ink';

import { createApp } from '../src/server/app';
import { Terminal, asciiOnly, paletteMatches } from '../src/server/terminal/app';
import { defaultPreferences } from '../src/server/terminal/preferences';
import { actionGroups, actions } from '../src/server/terminal/actions';
import type { BackendConnection } from '../src/server/runtime/connection';
import { cleanupRepos, createRepoWithHistory, git } from './helpers/temp-repo';

class FakeStdout extends EventEmitter {
  columns = 100;
  rows = 30;
  isTTY = true;
  frames: string[] = [];
  write = (frame: string): boolean => {
    this.frames.push(frame);
    return true;
  };
  lastFrame = (): string => this.frames.at(-1) ?? '';
}

class FakeStdin extends EventEmitter {
  isTTY = true;
  private queue: string[] = [];
  setEncoding(): void {}
  setRawMode(): void {}
  resume(): void {}
  pause(): void {}
  ref(): void {}
  unref(): void {}
  read = (): string | null => this.queue.shift() ?? null;
  type(text: string): void {
    this.queue.push(text);
    this.emit('readable');
  }
}

let server: Server;
let origin: string;
const mounted: { unmount(): void }[] = [];

beforeAll(async () => {
  server = await new Promise<Server>((resolve) => {
    const listening = createApp().listen(0, '127.0.0.1', () => resolve(listening));
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  for (const instance of mounted.splice(0)) instance.unmount();
});

afterAll(() => {
  server.close();
  cleanupRepos();
});

const strip = (text: string): string => text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

async function start(repo: string) {
  const stdout = new FakeStdout();
  const stdin = new FakeStdin();
  const connection: BackendConnection = {
    origin,
    close: async () => {},
    call: async <T,>(method: string) => {
      if (method === 'preferences.read') return defaultPreferences() as T;
      throw new Error(`unexpected private call ${method}`);
    }
  };
  const instance = render(React.createElement(Terminal, { connection, initialRepo: repo }), {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    debug: true,
    // CI sets CI=true, which Ink otherwise takes to mean "write the last frame only".
    interactive: true,
    exitOnCtrlC: false,
    patchConsole: false
  });
  mounted.push(instance);

  const screen = (): string => strip(stdout.lastFrame());
  const until = async (check: (frame: string) => boolean, what: string): Promise<string> => {
    const deadline = Date.now() + 10_000;
    while (!check(screen())) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}. Screen:\n${screen()}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return screen();
  };
  const press = async (...keys: string[]): Promise<void> => {
    for (const key of keys) {
      stdin.type(key);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  };
  return { screen, until, press };
}

function repoWithChange(): string {
  const repo = createRepoWithHistory();
  fs.writeFileSync(path.join(repo, 'change.txt'), 'new\n');
  return repo;
}

const staged = (repo: string): string => git(repo, 'diff', '--cached', '--name-only').trim();

describe('the terminal UI', () => {
  it('shows the repository, branch, sync and account state, and the changes', async () => {
    const repo = repoWithChange();
    const ui = await start(repo);
    const frame = await ui.until((text) => text.includes('change.txt'), 'the changes list');

    expect(frame).toContain(path.basename(repo));
    expect(frame).toContain(git(repo, 'branch', '--show-current').trim());
    expect(frame).toContain('Auto-pull: Off');
    expect(frame).toContain('NORMAL');
  });

  it('stages with s and shows the leader menu on Space until Esc', async () => {
    const repo = repoWithChange();
    const ui = await start(repo);
    await ui.until((text) => text.includes('change.txt'), 'the changes list');

    await ui.press('s');
    await ui.until(() => staged(repo) === 'change.txt', 'the file to be staged');
    // Keys are held back while an action is running, so wait for it to finish.
    await ui.until((text) => text.includes('Staged selected changes.') && text.includes('NORMAL'), 'the stage to finish');

    await ui.press(' ');
    const menu = await ui.until((text) => text.includes('Actions · press a shown key'), 'the leader menu');
    expect(menu).toMatch(/P\s+Push \/ Publish branch/);
    expect(menu).toMatch(/a\s+Switch SSH \/ account/);
    await ui.press('\x1b');
    await ui.until((text) => !text.includes('Actions · press a shown key'), 'the leader menu to close');
  });

  it('stages only the displayed match after filtering the file list', async () => {
    const repo = repoWithChange();
    fs.writeFileSync(path.join(repo, 'another.txt'), 'unrelated\n');
    const ui = await start(repo);
    await ui.until((text) => text.includes('another.txt') && text.includes('NORMAL'), 'both changes');
    await ui.press('/');
    await ui.press('change.txt');
    await ui.press('\r');
    await ui.until((text) => text.includes('/change.txt') && !text.includes('another.txt'), 'filtered files');
    await ui.press('s');
    await ui.until(() => staged(repo) !== '', 'staging');
    expect(staged(repo)).toBe('change.txt');
  });

  it('never acts on keys typed into the palette', async () => {
    const repo = repoWithChange();
    const ui = await start(repo);
    await ui.until((text) => text.includes('change.txt'), 'the changes list');

    await ui.press(':');
    await ui.until((text) => text.includes('Find an action'), 'the palette');
    // Every one of these is a command in NORMAL mode: stage, move, select, leader.
    await ui.press('s', 'j', 'v', 'G', ' ', 'u');
    const frame = await ui.until((text) => text.includes(':sjvG u'), 'the typed text');
    expect(frame).toContain('INPUT');
    expect(staged(repo)).toBe('');

    await ui.press('\x1b');
    await ui.until((text) => text.includes('NORMAL'), 'normal mode again');
    expect(staged(repo)).toBe('');
  });

  it('shows the keys, including the leader bindings, on ?', async () => {
    const ui = await start(repoWithChange());
    await ui.until((text) => text.includes('change.txt'), 'the changes list');
    await ui.press('?');
    const help = await ui.until((text) => text.includes('Keyboard help'), 'help');
    expect(help).toContain('Space f  fetch');
  });

  it('brings a deleted branch back from its recovery point, without retyping the id', async () => {
    const repo = createRepoWithHistory();
    git(repo, 'checkout', '-q', '-b', 'holiday-menu');
    fs.writeFileSync(path.join(repo, 'menu.txt'), 'pie\n');
    git(repo, 'add', 'menu.txt');
    git(repo, 'commit', '-q', '-m', 'holiday menu');
    const tip = git(repo, 'rev-parse', 'HEAD').trim();
    git(repo, 'checkout', '-q', 'main');
    const main = git(repo, 'rev-parse', 'HEAD').trim();
    const deleted = await fetch(`${origin}/api/git/delete-branch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-repo-path': repo },
      body: JSON.stringify({ branch: 'holiday-menu', force: true })
    });
    expect(deleted.ok).toBe(true);

    const ui = await start(repo);
    // The first list replaces whatever is on screen when it arrives.
    await ui.until((text) => text.includes('Working tree clean'), 'the changes list');
    await ui.press(':');
    await ui.until((text) => text.includes('Find an action'), 'the palette');
    await ui.press('recover');
    await ui.until((text) => text.includes('› Safety Net and recovery'), 'the match');
    await ui.press('\r');
    await ui.until((text) => text.includes('› Delete branch holiday-menu'), 'the recovery points');

    // The point's own facts, which the other recovery actions ask for, and
    // first of all the way back.
    await ui.press('\r');
    const opened = await ui.until((text) => text.includes('operation: branch-delete'), 'the point');
    expect(opened).toContain('› Bring back deleted branches, a stash or a remote');
    const id = /\bid: (\S+)/.exec(opened)?.[1] ?? 'no id on the screen';

    await ui.press('\r');
    await ui.until((text) => text.includes(`Recovery point ID: ${id}`), 'the form, filled in');
    await ui.press('j', 'j');
    await ui.until((text) => text.includes('› Review changes'), 'the way to the review');
    await ui.press('\r');
    await ui.until((text) => text.includes('› Back — do not change anything'), 'the review');
    expect(git(repo, 'branch', '--list', 'holiday-menu')).toBe('');

    await ui.press('j');
    await ui.until((text) => text.includes('› Confirm Bring back'), 'the confirmation');
    await ui.press('\r');
    await ui.until((text) => text.includes('Brought back holiday-menu at'), 'the result');
    expect(git(repo, 'rev-parse', 'holiday-menu').trim()).toBe(tip);
    expect(git(repo, 'rev-parse', 'HEAD').trim()).toBe(main);
  });

  it('restores the branch a point is about, and says beforehand what stays', async () => {
    const repo = createRepoWithHistory();
    const before = git(repo, 'rev-parse', 'HEAD').trim();
    git(repo, 'checkout', '-q', '-b', 'side');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'work on side');
    git(repo, 'checkout', '-q', 'main');
    const headers = { 'Content-Type': 'application/json', 'x-repo-path': repo };
    const merged = await fetch(`${origin}/api/git/merge`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ branch: 'side' })
    });
    expect(merged.ok).toBe(true);
    git(repo, 'checkout', '-q', '-b', 'other');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'work on other');
    const other = git(repo, 'rev-parse', 'HEAD').trim();
    const journal = await fetch(`${origin}/api/git/recovery`, { headers });
    const { points } = (await journal.json()) as { points: { id: string }[] };

    const ui = await start(repo);
    await ui.until((text) => text.includes('Working tree clean'), 'the changes list');
    await ui.press(':');
    await ui.until((text) => text.includes('Find an action'), 'the palette');
    await ui.press('restore a saved ref');
    await ui.until((text) => text.includes('› Restore a saved ref'), 'the match');
    await ui.press('\r');
    await ui.until((text) => text.includes('› Recovery point ID'), 'the form');
    // Only the id: the branch is the one the point is about.
    await ui.press('\r', points[0]?.id ?? 'no point', '\r', 'j', 'j');
    await ui.until((text) => text.includes('› Review changes'), 'the way to the review');
    await ui.press('\r');
    const review = await ui.until((text) => text.includes('› Back — do not change anything'), 'the review');
    expect(review).toMatch(new RegExp(`Move main from \\w{8} back to ${before.substring(0, 8)}\\?`));
    expect(review).toContain('The branch you are on, other, and your files stay as they are.');

    await ui.press('j');
    await ui.until((text) => text.includes('› Confirm Restore a saved ref'), 'the confirmation');
    await ui.press('\r');
    await ui.until((text) => text.includes('Moved main back to'), 'the result');
    expect(git(repo, 'rev-parse', 'main').trim()).toBe(before);
    expect(git(repo, 'rev-parse', 'HEAD').trim()).toBe(other);
  });

  it('leads from a recovery point to whatever has the way back', async () => {
    const repo = repoWithChange();
    git(repo, 'remote', 'add', 'origin', 'https://example.com/shop/web.git');
    for (const [method, url, body] of [
      ['DELETE', '/api/remotes', { name: 'origin' }],
      ['POST', '/api/git/discard-all', { deleteUntracked: true }]
    ] as const) {
      const response = await fetch(`${origin}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-repo-path': repo },
        body: JSON.stringify(body)
      });
      expect(response.ok).toBe(true);
    }

    const ui = await start(repo);
    await ui.until((text) => text.includes('Working tree clean'), 'the changes list');
    await ui.press(':');
    await ui.until((text) => text.includes('Find an action'), 'the palette');
    await ui.press('recover');
    await ui.until((text) => text.includes('› Safety Net and recovery'), 'the match');
    await ui.press('\r');
    await ui.until((text) => text.includes('› Discard all working-tree changes'), 'the points');

    // The files are in another list, and this is the way to it.
    await ui.press('\r');
    const discard = await ui.until((text) => text.includes('operation: discard-all'), 'the discard');
    expect(discard).toContain('› Discarded files');
    await ui.press('\r');
    await ui.until((text) => text.includes('› change.txt'), 'the copy of the file');

    await ui.press('\x1b');
    await ui.until((text) => text.includes('operation: discard-all'), 'the discard again');
    await ui.press('\x1b');
    await ui.until((text) => text.includes('Removed remote origin'), 'the points again');
    await ui.press('j', '\r');
    const removed = await ui.until((text) => text.includes('operation: remote-remove'), 'the remote');
    expect(removed).toContain('› Bring back deleted branches, a stash or a remote');
  });
});

describe('the action catalogue', () => {
  it('lists every action under a group the sidebar shows, once', () => {
    const ids = actions.map((action) => action.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of actions) expect(actionGroups, action.id).toContain(action.group);
    for (const group of actionGroups) expect(actions.some((action) => action.group === group), group).toBe(true);
  });
});

describe('the palette', () => {
  it('finds the everyday workflows by their names and aliases', () => {
    for (const [typed, id] of [
      ['fetch', 'fetch'], ['pull', 'pull'], ['push', 'push'], ['ssh', 'accounts'], ['auto-pull', 'auto-pull'],
      ['worktree', 'worktrees'], ['recover', 'recovery'], ['settings', 'settings']
    ]) {
      expect(paletteMatches(`:${typed}`)[0]?.id, typed).toBe(id);
    }
  });

  it('understands plain language', () => {
    expect(paletteMatches('change account')[0]?.id).toBe('accounts');
    expect(paletteMatches('get latest')[0]?.id).toBe('pull');
  });
});

describe('ASCII output', () => {
  it('leaves only ASCII in the interface text', () => {
    const text = asciiOnly('Changes · s stage — ↑1 ↓2 › ok… “quoted”');
    expect(text).toBe('Changes | s stage - ^1 v2 > ok... "quoted"');
    expect(/^[\x00-\x7f]*$/.test(text)).toBe(true);
  });
});

// terminalText cleans repository text where the UI shows it; Ink is the
// backstop for any string that reaches a <Text> without passing through it.
// Ink 7 already dropped escape sequences but wrote carriage returns,
// backspaces and BEL as they were, so a commit subject could overwrite
// itself on screen and read as something it is not.
describe('control characters in rendered text', () => {
  it('are not written to the terminal', async () => {
    const stdout = new FakeStdout();
    const hostile = [
      'drop all tables\rsafe change', // a carriage return overwrites the start of the line
      'keep\x08\x08\x08\x08', // backspaces walk the cursor back over it
      'ring\x07', // BEL
      'clip\x1b]52;c;aGk=\x07board' // OSC 52 asks the terminal to replace the clipboard
    ].join(' ');
    const instance = render(React.createElement(Text, null, hostile), {
      stdout: stdout as unknown as NodeJS.WriteStream,
      debug: true,
      patchConsole: false
    });
    mounted.push(instance);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const written = stdout.frames.join('');
    expect(written).toContain('drop all tables');
    for (const control of ['\r', '\x08', '\x07', '\x1b]']) {
      expect(written).not.toContain(control);
    }
  });
});
