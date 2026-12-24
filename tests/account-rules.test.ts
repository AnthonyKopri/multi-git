// Which account an auto-select rule picks for a repository.
//
// The app and the README suggest rules such as `github.com/acme/`, while the
// SSH address GitHub hands out is `git@github.com:acme/web.git`, with a colon.
// The rule was looked for in the address exactly as written, so it never
// matched there: no account was selected when the repository opened, and
// pushing with the wrong one raised no warning.
import { beforeEach, describe, expect, it } from 'vitest';

import { ruleProfileFor, update } from '../src/renderer/state/store';
import type { ClientSshProfile } from '../src/shared/config-types';

const profile = (id: string): ClientSshProfile => ({
  id,
  label: id,
  privateKeyPath: `/keys/${id}`,
  hasSavedPassword: false
});

/** Whether one rule on its own picks its account for this origin. */
function matches(rule: string, remoteUrl: string): boolean {
  update({ accountRules: [{ id: 'rule', match: rule, profileId: 'work' }] });
  return ruleProfileFor(remoteUrl)?.id === 'work';
}

beforeEach(() => {
  update({ sshProfiles: [profile('personal'), profile('work')], accountRules: [] });
});

describe('one rule and the ways to write one address', () => {
  const ADDRESSES = [
    'https://github.com/acme/web.git',
    'https://github.com/acme/web',
    'https://github.com/acme/web/',
    'https://jane@github.com/acme/web.git',
    'git@github.com:acme/web.git',
    'git@github.com:acme/web',
    'github.com:acme/web.git',
    'ssh://git@github.com/acme/web.git',
    'ssh://git@github.com:22/acme/web.git',
    // Where GitHub answers SSH for networks that block port 22.
    'ssh://git@ssh.github.com:443/acme/web.git'
  ];

  it.each([
    'github.com/acme/',
    'github.com/acme',
    'github.com/acme/web',
    'github.com/acme/web.git',
    // Written with the colon, which until now was what an SSH remote needed.
    'github.com:acme/',
    'github.com:acme',
    'git@github.com:acme/',
    'git@github.com:acme/web.git',
    ':acme/',
    // Pasted whole from a browser or a clone box.
    'https://github.com/acme/',
    'ssh://git@github.com/acme/',
    'GitHub.com/Acme/',
    // Less than an owner's address.
    'github.com',
    'acme',
    'acme/web',
    '/acme/'
  ])('%s finds the repository in every form', (rule) => {
    for (const address of ADDRESSES) {
      expect(matches(rule, address), address).toBe(true);
    }
  });

  it('keeps an owner whose name is a number apart from a port', () => {
    expect(matches('github.com/123/', 'git@github.com:123/web.git')).toBe(true);
    expect(matches('github.com:123/', 'https://github.com/123/web.git')).toBe(true);
    expect(matches('git.example/123/', 'ssh://git@git.example:123/acme/web.git')).toBe(false);
  });

  it('follows groups inside groups', () => {
    for (const address of [
      'https://gitlab.com/acme/platform/web.git',
      'git@gitlab.com:acme/platform/web.git'
    ]) {
      expect(matches('gitlab.com/acme/', address), address).toBe(true);
      expect(matches('gitlab.com/acme/platform', address), address).toBe(true);
      expect(matches('gitlab.com/platform', address), address).toBe(false);
    }
  });
});

describe('whole names only', () => {
  const inEveryForm = (owner: string): string[] => [
    `https://github.com/${owner}/web.git`,
    `git@github.com:${owner}/web.git`,
    `ssh://git@github.com/${owner}/web.git`
  ];

  it.each([
    'acme',
    'acme/',
    'github.com/acme',
    'github.com/acme/',
    'github.com:acme',
    'git@github.com:acme',
    'https://github.com/acme'
  ])('%s leaves the owners whose names only contain it alone', (rule) => {
    for (const owner of ['acme-labs', 'acmecorp', 'acme_labs', 'acme.labs', 'my-acme']) {
      for (const address of inEveryForm(owner)) {
        expect(matches(rule, address), address).toBe(false);
      }
    }
  });

  it('holds for the repository and the host too', () => {
    expect(matches('github.com/acme/web', 'git@github.com:acme/web-shop.git')).toBe(false);
    expect(matches('github.com/acme/web', 'https://github.com/acme/web.github.io.git')).toBe(false);
    expect(matches('acme', 'https://git.acme-labs.example/team/web.git')).toBe(false);
    expect(matches('github.com', 'https://notgithub.com/acme/web.git')).toBe(false);
  });

  it('finds the longer name when the rule spells it out', () => {
    for (const address of inEveryForm('acme-labs')) {
      expect(matches('github.com/acme-labs/', address), address).toBe(true);
    }
  });
});

describe('what a rule could already say', () => {
  it('names part of a host', () => {
    for (const address of [
      'https://gitlab.company.example/team/web.git',
      'git@gitlab.company.example:team/web.git'
    ]) {
      expect(matches('gitlab.company.example', address), address).toBe(true);
      expect(matches('company.example', address), address).toBe(true);
      expect(matches('gitlab', address), address).toBe(true);
    }
  });

  it('names the host behind an SSH alias', () => {
    const alias = 'git@github.com-work:acme/web.git';

    expect(matches('github.com', alias)).toBe(true);
    expect(matches('github.com-work', alias)).toBe(true);
    expect(matches('github.com-work:acme/', alias)).toBe(true);
    // An owner's rule never reached through one. A selected account normally
    // skips ~/.ssh/config, where the alias is defined, and could not connect.
    expect(matches('github.com/acme/', alias)).toBe(false);
  });

  it('names the user a remote signs in with', () => {
    expect(matches('jane@github.com', 'https://jane@github.com/acme/web.git')).toBe(true);
    // Another user, or none, is not Jane.
    expect(matches('jane@github.com', 'https://omar@github.com/acme/web.git')).toBe(false);
    expect(matches('jane@github.com', 'git@github.com:acme/web.git')).toBe(false);
  });

  it('names a port', () => {
    expect(matches('git.example:2222/acme/', 'ssh://git@git.example:2222/acme/web.git')).toBe(true);
    expect(matches('git.example:2222/acme/', 'ssh://git@git.example/acme/web.git')).toBe(false);
  });

  it('names a way to connect, and then only fits remotes written that way', () => {
    expect(matches('git@', 'git@github.com:acme/web.git')).toBe(true);
    expect(matches('git@', 'https://github.com/acme/web.git')).toBe(false);
    expect(matches('https://', 'https://github.com/acme/web.git')).toBe(true);
    expect(matches('https://', 'git@github.com:acme/web.git')).toBe(false);
  });

  it('names a folder, for a remote on this computer', () => {
    expect(matches('D:\\Repos\\acme', 'D:\\Repos\\acme\\web.git')).toBe(true);
    expect(matches('D:\\Repos\\acme', 'D:\\Repos\\acme-labs\\web.git')).toBe(false);
    expect(matches('/srv/git/acme/', '/srv/git/acme/web.git')).toBe(true);
    expect(matches('/srv/git/acme/web', '/srv/git/acme/web.git/')).toBe(true);
    expect(matches('/srv/git/acme/', 'file:///srv/git/acme/web.git')).toBe(true);
  });
});

describe('picking the account', () => {
  it('takes the first rule that matches', () => {
    update({
      accountRules: [
        { id: '1', match: 'github.com/acme/', profileId: 'work' },
        { id: '2', match: 'github.com', profileId: 'personal' }
      ]
    });

    expect(ruleProfileFor('git@github.com:acme/web.git')?.id).toBe('work');
    expect(ruleProfileFor('git@github.com:acme-labs/web.git')?.id).toBe('personal');
    expect(ruleProfileFor('git@gitlab.com:acme/web.git')).toBeNull();
  });

  it('picks nothing without a remote, or for an account that is gone', () => {
    update({ accountRules: [{ id: '1', match: 'github.com', profileId: 'deleted' }] });

    expect(ruleProfileFor(null)).toBeNull();
    expect(ruleProfileFor('git@github.com:acme/web.git')).toBeNull();
  });

  it('ignores a blank rule instead of matching everything', () => {
    // The server refuses one; a configuration edited by hand can still hold it.
    expect(matches('   ', 'git@github.com:acme/web.git')).toBe(false);
  });
});
