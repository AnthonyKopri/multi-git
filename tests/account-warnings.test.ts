// @vitest-environment happy-dom
//
// What the app says and does when the selected account is the wrong one.
//
// Matching a rule is covered in account-rules.test.ts. This is what hangs off
// it: the question before a push, the question before a commit, and the account
// chosen when a repository opens. The first two used to share one answer, and
// the commit email always won it, so a push from a repository that had kept
// another commit identity went out under the wrong account without a word.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

import { fromAppRoot } from '../src/server/app-root';
import type { OriginResponse, StatusResponse } from '../src/shared/api-types';
import type { ClientSshProfile } from '../src/shared/config-types';
import type { SshAgentState } from '../src/shared/ssh-agent-types';

const REPO = '/repos/web';

const PERSONAL: ClientSshProfile = {
  id: 'personal',
  label: 'Personal',
  privateKeyPath: '/keys/personal',
  userName: 'Jane Doe',
  userEmail: 'jane@example.com',
  hasSavedPassword: false
};

const WORK: ClientSshProfile = {
  id: 'work',
  label: 'Work',
  privateKeyPath: '/keys/work',
  userName: 'Jane Doe',
  userEmail: 'jane@acme.example',
  hasSavedPassword: false
};

/** An agent that already holds the key, so no push stops to ask for it. */
const AGENT: SshAgentState = {
  platform: 'linux',
  availability: 'ready',
  socketPresent: true,
  keys: [],
  selectedKeyLoaded: true,
  repairRequiresElevation: false
};

const endpoints = vi.hoisted(() => ({
  push: vi.fn(),
  commit: vi.fn(),
  verifySshAccount: vi.fn(),
  getSshAgentStatus: vi.fn(),
  loadSshAgentKey: vi.fn(),
  getRepoAccountSetup: vi.fn(),
  applySshConfig: vi.fn(),
  getIdentity: vi.fn(),
  setIdentity: vi.fn()
}));

const dialogs = vi.hoisted(() => ({
  confirmDialog: vi.fn(),
  promptDialog: vi.fn(),
  promptWithCheckbox: vi.fn()
}));

vi.mock('../src/renderer/api/endpoints', () => endpoints);
vi.mock('../src/renderer/ui/dialogs', () => dialogs);
vi.mock('../src/renderer/ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/log', () => ({ logToTerminal: vi.fn() }));
vi.mock('../src/renderer/features/repo', () => ({ refreshOrigin: vi.fn(async () => {}) }));

type Store = typeof import('../src/renderer/state/store');
type Accounts = typeof import('../src/renderer/features/accounts');
type Sync = typeof import('../src/renderer/features/sync');
type Staging = typeof import('../src/renderer/features/staging');

let store: Store;
let accounts: Accounts;
let sync: Sync;
let staging: Staging;

const originAt = (remoteUrl: string): OriginResponse => ({
  success: true,
  remoteUrl,
  protocol: 'ssh',
  host: 'github.com',
  canToggle: true,
  suggestedUrl: null
});

const status = (staged: StatusResponse['staged'] = []): StatusResponse => ({
  success: true,
  branch: 'main',
  tracking: 'origin/main',
  ahead: 1,
  behind: 0,
  detached: false,
  noCommits: false,
  staged,
  unstaged: [],
  conflicts: [],
  isMerging: false,
  isRebasing: false
});

const committingAs = (email: string) => ({ success: true as const, name: 'Jane Doe', email, isLocal: true });

/** The titles of the questions asked so far, in order. */
const asked = (): string[] =>
  dialogs.confirmDialog.mock.calls.map(([, options]) => (options as { title: string }).title);

beforeEach(async () => {
  const html = fs.readFileSync(fromAppRoot('public', 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  localStorage.clear();

  vi.resetModules();
  vi.resetAllMocks();

  dialogs.confirmDialog.mockResolvedValue({ confirmed: false, checked: false });
  endpoints.push.mockResolvedValue({ success: true, stdout: '', stderr: '' });
  endpoints.verifySshAccount.mockResolvedValue({
    check: { ok: true, account: 'acme', expected: 'acme', mismatch: false, message: 'Authenticated as acme.' }
  });
  endpoints.getSshAgentStatus.mockResolvedValue({ success: true, agent: AGENT });
  endpoints.loadSshAgentKey.mockResolvedValue({ success: true, agent: AGENT, routingChanged: false });
  endpoints.getRepoAccountSetup.mockResolvedValue({ setup: null, wouldOverwrite: false });
  endpoints.applySshConfig.mockResolvedValue({ warning: null });
  endpoints.getIdentity.mockResolvedValue(committingAs(PERSONAL.userEmail as string));
  endpoints.setIdentity.mockResolvedValue({ success: true });

  const { resolveElements } = await import('../src/renderer/dom/elements');
  store = await import('../src/renderer/state/store');
  accounts = await import('../src/renderer/features/accounts');
  sync = await import('../src/renderer/features/sync');
  staging = await import('../src/renderer/features/staging');

  const signing = await import('../src/renderer/features/signing');

  const ui = resolveElements();
  accounts.initAccounts(ui);
  signing.initSigning(ui);
  sync.initSync(ui, async () => {});
  staging.initStaging(ui, {
    refreshAll: async () => {},
    refreshStatus: async () => {},
    clearDiffView: () => {}
  });

  // The rule the app suggests, and the address GitHub offers for SSH.
  store.update({
    activeRepo: REPO,
    activeRepoKey: REPO,
    sshProfiles: [PERSONAL, WORK],
    accountRules: [{ id: 'rule', match: 'github.com/acme/', profileId: WORK.id }],
    origin: originAt('git@github.com:acme/web.git'),
    status: status()
  });
});

describe('pushing with another account than the rules pick', () => {
  it('asks first, and does not push when the answer is no', async () => {
    store.update({ activeProfileId: PERSONAL.id, identity: committingAs('jane@example.com') });

    await sync.performSync('push');

    expect(asked()).toEqual(['Account mismatch']);
    expect(dialogs.confirmDialog.mock.calls[0]?.[0]).toContain('account "Work"');
    expect(dialogs.confirmDialog.mock.calls[0]?.[0]).toContain('pushing with "Personal"');
    expect(endpoints.push).not.toHaveBeenCalled();
  });

  it('asks when the commit email differs from the account too', async () => {
    // What "Keep the current commit identity" leaves: Personal signs in, and
    // the commits stay with the work address.
    store.update({ activeProfileId: PERSONAL.id, identity: committingAs('jane@acme.example') });

    await sync.performSync('push');

    expect(asked()).toEqual(['Account mismatch']);
    expect(endpoints.push).not.toHaveBeenCalled();
  });

  it('asks when no account is selected at all', async () => {
    store.update({ activeProfileId: '', identity: committingAs('jane@example.com') });

    await sync.performSync('push');

    expect(asked()).toEqual(['Account mismatch']);
    expect(dialogs.confirmDialog.mock.calls[0]?.[0]).toContain('pushing with "System SSH"');
  });

  it('still asks the host who is signing in before a confirmed push', async () => {
    dialogs.confirmDialog.mockResolvedValue({ confirmed: true, checked: false });
    store.update({ activeProfileId: PERSONAL.id, identity: committingAs('jane@acme.example') });

    await sync.performSync('push');

    expect(endpoints.verifySshAccount).toHaveBeenCalledWith(PERSONAL.id, REPO);
    expect(endpoints.push).toHaveBeenCalledTimes(1);
  });

  it('says nothing when the rules and the account agree', async () => {
    store.update({ activeProfileId: WORK.id, identity: committingAs('someone@else.example') });

    await sync.performSync('push');

    expect(asked()).toEqual([]);
    expect(endpoints.push).toHaveBeenCalledTimes(1);
  });
});

describe('committing with another email than the account uses', () => {
  const commit = async (): Promise<void> => {
    store.update({ status: status([{ path: 'menu.txt', origPath: null, status: 'M' }]) });
    (document.getElementById('commit-msg-input') as HTMLTextAreaElement).value = 'fix: a price';
    await staging.commitChanges();
  };

  it('asks about the author, also when a rule picks another account', async () => {
    store.update({ activeProfileId: PERSONAL.id, identity: committingAs('jane@acme.example') });

    await commit();

    expect(asked()).toEqual(['Identity mismatch']);
    expect(endpoints.commit).not.toHaveBeenCalled();
  });

  it('leaves the account to the push when the author is right', async () => {
    endpoints.commit.mockResolvedValue({ stdout: '' });
    store.update({ activeProfileId: PERSONAL.id, identity: committingAs('jane@example.com') });

    await commit();

    expect(asked()).toEqual([]);
    expect(endpoints.commit).toHaveBeenCalledTimes(1);
  });
});

describe('opening a repository', () => {
  it('selects the account a rule picks, and its commit identity', async () => {
    await accounts.restoreProfileForRepo(REPO);

    expect(store.getState().activeProfileId).toBe(WORK.id);
    expect(endpoints.setIdentity).toHaveBeenCalledWith('Jane Doe', 'jane@acme.example');
  });

  it('selects nothing for an owner whose name only starts the same', async () => {
    store.update({ origin: originAt('git@github.com:acme-labs/web.git') });

    await accounts.restoreProfileForRepo(REPO);

    expect(store.getState().activeProfileId).toBe('');
    expect(endpoints.setIdentity).not.toHaveBeenCalled();
  });

  it('keeps an account that was chosen for it before', async () => {
    store.update({ repoSettings: { [REPO]: { sshProfileId: PERSONAL.id } } });

    await accounts.restoreProfileForRepo(REPO);

    expect(store.getState().activeProfileId).toBe(PERSONAL.id);
  });
});
