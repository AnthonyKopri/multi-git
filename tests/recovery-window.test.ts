// @vitest-environment happy-dom
//
// What a recovery point's row offers, and what its buttons do.
//
// Every row used to offer the same three things: a hard reset of the branch you
// were on, and a new branch or a command at that branch's commit. After a
// deleted branch or a dropped stash the reset returned nothing and the other
// two named the wrong commit, and none of them said so. What is pinned here is
// therefore the commit each button uses, the request it sends, and the sentence
// the user agrees to first.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

import { fromAppRoot } from '../src/server/app-root';
import type { ListedRecoveryPoint, RemovedItem } from '../src/shared/recovery-types';
import type { MoveBackPlan } from '../src/shared/move-back';

const endpoints = vi.hoisted(() => ({
  getRecovery: vi.fn(),
  bringBack: vi.fn(),
  recoveryBranch: vi.fn(async () => ({ success: true })),
  previewRestore: vi.fn(),
  recoveryRestore: vi.fn(async () => ({ success: true, label: 'What the server did.' })),
  forgetRecoveryPoint: vi.fn()
}));

const dialogs = vi.hoisted(() => ({
  confirmDialog: vi.fn(),
  promptDialog: vi.fn()
}));

const toast = vi.hoisted(() => ({ showToast: vi.fn() }));

const hub = vi.hoisted(() => ({ openRepoHub: vi.fn() }));

vi.mock('../src/renderer/api/endpoints', () => endpoints);
vi.mock('../src/renderer/ui/dialogs', () => dialogs);
vi.mock('../src/renderer/ui/toast', () => toast);
vi.mock('../src/renderer/features/repo-hub', () => hub);
vi.mock('../src/renderer/ui/log', () => ({ logToTerminal: vi.fn() }));

/** The commit main was at, which is the one every button used to name. */
const MAIN = 'a'.repeat(40);
const MENU = 'b'.repeat(40);
const CART = 'c'.repeat(40);
const HOURS = 'd'.repeat(40);

/** Draws the list again, as the app's own refresh does among much else. */
let redraw: () => Promise<void> = async () => {};
const refreshAll = vi.fn(async () => redraw());
const writeText = vi.fn(async () => {});

function point(overrides: Partial<ListedRecoveryPoint>): ListedRecoveryPoint {
  return {
    id: 'point-1',
    operation: 'branch-delete',
    label: 'Delete branch holiday-menu',
    refs: { HEAD: MAIN, 'refs/heads/main': MAIN },
    headRef: 'refs/heads/main',
    createdAt: new Date().toISOString(),
    expiresAt: null,
    ...overrides
  };
}

const branch = (name: string, oid: string, now: Partial<RemovedItem> = {}): RemovedItem => ({
  kind: 'branch',
  name,
  oid,
  subject: `work on ${name}`,
  state: 'gone',
  ...now
});

const deletedMenu = (now: Partial<RemovedItem> = {}): ListedRecoveryPoint =>
  point({ removed: [branch('holiday-menu', MENU, now)] });

const droppedStash = (now: Partial<RemovedItem> = {}): ListedRecoveryPoint =>
  point({
    operation: 'stash-drop',
    label: 'Drop stash@{0}',
    stashRef: MENU,
    removed: [
      { kind: 'stash', name: 'On main: menu ideas', oid: MENU, subject: '', state: 'gone', ...now }
    ]
  });

const threeBranches = (...now: Partial<RemovedItem>[]): ListedRecoveryPoint =>
  point({
    label: 'Delete 3 branch(es)',
    removed: [
      branch('feature/cart', CART, now[0]),
      branch('fix/hours', HOURS, now[1]),
      branch('holiday-menu', MENU, now[2])
    ]
  });

/** A remote's branch, which comes back as a local one. */
const pruned = (name: string, oid: string, now: Partial<RemovedItem> = {}): RemovedItem => ({
  ...branch(name, oid, now),
  remoteBranch: `origin/${name}`
});

const prunedMenu = (now: Partial<RemovedItem> = {}): ListedRecoveryPoint =>
  point({
    operation: 'remote-prune',
    label: 'Pruned 1 stale ref(s) from origin',
    remote: { name: 'origin' },
    removed: [pruned('holiday-menu', MENU, now)]
  });

const ADDRESS = 'https://example.com/shop/web.git';

const removedRemote = (now: Partial<ListedRecoveryPoint> = {}): ListedRecoveryPoint =>
  point({
    operation: 'remote-remove',
    label: 'Removed remote origin',
    remote: {
      name: 'origin',
      settings: { url: [ADDRESS], fetch: ['+refs/heads/*:refs/remotes/origin/*'] },
      followers: { main: ['refs/heads/main'] }
    },
    remoteState: 'gone',
    removed: [pruned('fix/hours', HOURS), pruned('holiday-menu', MENU)],
    ...now
  });

/** Mounts the real markup and lists these points in it. */
async function mount(...points: ListedRecoveryPoint[]): Promise<void> {
  const html = fs.readFileSync(fromAppRoot('public', 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');

  vi.resetModules();
  const { resolveElements } = await import('../src/renderer/dom/elements');
  const { delegate } = await import('../src/renderer/dom/create');
  const recovery = await import('../src/renderer/features/recovery');

  const ui = resolveElements();
  recovery.initRecovery(ui, refreshAll);
  redraw = recovery.refreshRecovery;
  // The line main.ts wires the list with.
  delegate(ui.recoveryPointsList, 'click', '[data-action]', recovery.handleRecoveryAction);

  endpoints.getRecovery.mockResolvedValue({
    success: true,
    points,
    reflog: [],
    retentionDays: 14,
    operationInProgress: false
  });
  await recovery.refreshRecovery();
}

const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('#recovery-points-list .recovery-item')
];

function button(action: string, row = 0): HTMLButtonElement {
  const found = rows()[row]?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  expect(found, `no ${action} button on row ${row}`).toBeTruthy();
  return found as HTMLButtonElement;
}

const actionsOf = (row = 0): (string | undefined)[] =>
  [...(rows()[row]?.querySelectorAll<HTMLElement>('[data-action]') ?? [])].map(
    (found) => found.dataset['action']
  );

const labels = (): (string | null | undefined)[] =>
  rows().map((row) => row.querySelector('.recovery-label')?.textContent);

const smallPrint = (row = 0): string =>
  rows()[row]?.querySelector('.recovery-meta')?.textContent ?? '';

/** Clicks, and lets everything the click started run to its end. */
async function click(action: string, row = 0): Promise<void> {
  button(action, row).click();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** What the last confirmation said, and the button that agrees to it. */
function asked(): { message: string; title: string; confirmLabel: string; danger: boolean } {
  const [message, options] = dialogs.confirmDialog.mock.lastCall as [
    string,
    { title: string; confirmLabel: string; danger?: boolean }
  ];
  return {
    message,
    title: options.title,
    confirmLabel: options.confirmLabel,
    danger: options.danger === true
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  dialogs.confirmDialog.mockResolvedValue({ confirmed: true });
  endpoints.bringBack.mockResolvedValue({
    success: true,
    restored: 1,
    results: [{ outcome: 'restored', label: 'What the server said.' }]
  });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

describe('the row of a deleted branch', () => {
  it('leads with bringing it back, and offers no reset', async () => {
    await mount(deletedMenu());

    expect(actionsOf()).toEqual(['bring-back', 'branch', 'copy', 'forget']);
    expect(button('bring-back').textContent).toContain('Bring back');
    expect(button('bring-back').title).toBe('Bring back holiday-menu');
    expect(smallPrint()).toContain('holiday-menu at bbbbbbbb');
    // The commit main was at is not what this row is about.
    expect(smallPrint()).not.toContain('aaaaaaaa');
  });

  it('says what will happen, then asks for that branch by name', async () => {
    await mount(deletedMenu());
    await click('bring-back');

    expect(asked()).toEqual({
      title: 'Bring back holiday-menu',
      message:
        'Bring back the branch holiday-menu at bbbbbbbb?\n\nIt is created again at that commit. The branch you are on and your files stay as they are.',
      confirmLabel: 'Bring back',
      danger: false
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['holiday-menu'],
      stash: false
    });
    expect(endpoints.recoveryRestore).not.toHaveBeenCalled();
    expect(refreshAll).toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalledWith('What the server said.', 'success', 4000);
  });

  it('does nothing when the question is cancelled', async () => {
    dialogs.confirmDialog.mockResolvedValue({ confirmed: false });
    await mount(deletedMenu());
    await click('bring-back');

    expect(endpoints.bringBack).not.toHaveBeenCalled();
  });

  it("branches and copies at the deleted branch's commit, not at main's", async () => {
    dialogs.promptDialog.mockResolvedValue('menu-again');
    await mount(deletedMenu());

    await click('branch');
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MENU, 'menu-again');

    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`git branch holiday-menu ${MENU}`);
  });

  it('never puts a branch name a shell would act on into the command', async () => {
    // Every one of these is a branch name git accepts.
    for (const name of ['menu;calc', 'menu&calc', '$(calc)', 'menu`calc`', "it's", 'a|b']) {
      writeText.mockClear();
      await mount(point({ removed: [branch(name, MENU)] }));
      await click('copy');
      expect(writeText, name).toHaveBeenCalledExactlyOnceWith(
        `git branch recovered-bbbbbbbb ${MENU}`
      );
    }
  });

  it('says the name is taken, and offers another one instead of overwriting', async () => {
    dialogs.promptDialog.mockResolvedValue('holiday-menu-old');
    await mount(deletedMenu({ state: 'replaced', currentOid: CART }));
    expect(smallPrint()).toContain('already exists at cccccccc');

    await click('bring-back');

    expect(asked()).toEqual({
      title: 'holiday-menu already exists',
      message:
        'There is already a branch named holiday-menu, at cccccccc. It stays as it is.\n\nTo get the deleted one back, create a branch at bbbbbbbb under another name.',
      confirmLabel: 'Choose a name',
      danger: false
    });
    expect(endpoints.bringBack).not.toHaveBeenCalled();
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MENU, 'holiday-menu-old');
  });

  it('switches the button off once there is nothing left for it to do', async () => {
    await mount(deletedMenu({ state: 'present' }));
    expect(button('bring-back').disabled).toBe(true);
    expect(button('bring-back').title).toBe('Nothing to bring back: already exists');

    await mount(deletedMenu({ state: 'collected', subject: '' }));
    expect(button('bring-back').disabled).toBe(true);
    // Nor is there a commit left to branch from or to write a command for.
    expect(actionsOf()).toEqual(['bring-back', 'forget']);
    expect(smallPrint()).toContain('cleaned up by Git');
  });

  it('shows what the server said when it refused, and looks again', async () => {
    endpoints.bringBack.mockRejectedValue(new Error('holiday-menu already exists at cccccccc.'));
    await mount(deletedMenu());
    endpoints.getRecovery.mockClear();
    await click('bring-back');

    expect(toast.showToast).toHaveBeenCalledWith(
      'holiday-menu already exists at cccccccc.',
      'error',
      9000
    );
    expect(endpoints.getRecovery).toHaveBeenCalled();
  });
});

describe('the row of a dropped stash', () => {
  it('puts the stash back in the list, and offers no reset', async () => {
    await mount(droppedStash());
    expect(actionsOf()).toEqual(['bring-back', 'branch', 'copy', 'forget']);
    expect(smallPrint()).toContain('stash at bbbbbbbb');
    expect(smallPrint()).toContain('On main: menu ideas');

    await click('bring-back');

    expect(asked()).toEqual({
      title: 'Bring back the stash',
      message:
        'Put the stash "On main: menu ideas" back in the list?\n\nIt goes on top, as stash@{0}. It is not applied, so your files stay as they are.',
      confirmLabel: 'Bring back',
      danger: false
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: [],
      stash: true
    });
  });

  it("branches and copies at the stash's own commit", async () => {
    dialogs.promptDialog.mockResolvedValue('from-stash');
    await mount(droppedStash());

    await click('branch');
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MENU, 'from-stash');

    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `git stash store -m "Recovered stash bbbbbbbb" ${MENU}`
    );
  });
});

describe("the row of a remote's branches that were pruned", () => {
  it('names the branch as the remote had it, and offers no reset', async () => {
    await mount(prunedMenu());

    expect(actionsOf()).toEqual(['bring-back', 'branch', 'copy', 'forget']);
    expect(button('bring-back').title).toBe('Bring back origin/holiday-menu');
    expect(smallPrint()).toContain('origin/holiday-menu at bbbbbbbb');
    expect(smallPrint()).not.toContain('aaaaaaaa');
  });

  it('says that it comes back as a local branch, and asks for that', async () => {
    await mount(prunedMenu());
    await click('bring-back');

    expect(asked()).toEqual({
      title: 'Bring back origin/holiday-menu',
      message:
        'Bring back the remote branch origin/holiday-menu at bbbbbbbb?\n\nIt comes back as the local branch holiday-menu, at that commit. The branch you are on and your files stay as they are.',
      confirmLabel: 'Bring back',
      danger: false
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['origin/holiday-menu'],
      stash: false
    });

    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`git branch holiday-menu ${MENU}`);
  });

  it('lists several, and says the same of each', async () => {
    await mount(
      point({
        operation: 'remote-prune',
        label: 'Pruned 2 stale ref(s) from origin',
        removed: [pruned('fix/hours', HOURS), pruned('holiday-menu', MENU)]
      })
    );
    button('toggle-items').click();
    expect(labels()).toEqual([
      'Pruned 2 stale ref(s) from origin',
      'origin/fix/hours',
      'origin/holiday-menu'
    ]);

    await click('bring-back');
    expect(asked()).toMatchObject({
      title: 'Bring back 2 branches',
      message:
        'Bring back 2 branches?\n\norigin/fix/hours at dddddddd\norigin/holiday-menu at bbbbbbbb\n\nEach one comes back as a local branch, at its commit. The branch you are on and your files stay as they are.'
    });
  });

  it('says which local branch has the name, and offers another one', async () => {
    dialogs.promptDialog.mockResolvedValue('menu-again');
    await mount(prunedMenu({ state: 'replaced', currentOid: MAIN }));
    expect(smallPrint()).toContain('holiday-menu already exists at aaaaaaaa');

    await click('bring-back');

    expect(asked()).toMatchObject({
      title: 'holiday-menu already exists',
      message:
        'There is already a branch named holiday-menu, at aaaaaaaa. It stays as it is.\n\nTo get origin/holiday-menu back, create a branch at bbbbbbbb under another name.'
    });
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MENU, 'menu-again');
    expect(endpoints.bringBack).not.toHaveBeenCalled();
  });
});

describe('the row of a removed remote', () => {
  it('leads with adding it again, and offers no reset', async () => {
    await mount(removedRemote());

    expect(labels()).toEqual(['Removed remote origin']);
    expect(actionsOf()).toEqual(['toggle-items', 'bring-back', 'copy', 'forget']);
    expect(button('bring-back').title).toBe('Bring back the remote origin');
    expect(smallPrint()).toContain('2 branches');
    expect(smallPrint()).toContain(ADDRESS);
  });

  it('says what comes back with it, then asks for the remote and nothing else', async () => {
    await mount(removedRemote());
    await click('bring-back');

    expect(asked()).toEqual({
      title: 'Bring back the remote origin',
      message: `Add the remote origin again, at ${ADDRESS}?\n\nIts 2 branches come back at the commits they had. Local branches that followed it follow it again. Nothing is downloaded or sent, and the branch you are on and your files stay as they are.`,
      confirmLabel: 'Bring back',
      danger: false
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', { remote: true });
    expect(endpoints.recoveryRestore).not.toHaveBeenCalled();
    expect(refreshAll).toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalledWith('What the server said.', 'success', 9000);
  });

  it('says what was not saved with it', async () => {
    await mount(
      removedRemote({
        remote: {
          name: 'origin',
          settings: { url: [ADDRESS] },
          leftOut: ['sign-in', 'proxy']
        },
        removed: [pruned('holiday-menu', MENU, { state: 'collected' })]
      })
    );
    await click('bring-back');

    expect(asked().message).toBe(
      [
        `Add the remote origin again, at ${ADDRESS}?`,
        'Git has cleaned up the commits of its branches. A fetch gets back what the server still has. Nothing is downloaded or sent, and the branch you are on and your files stay as they are.',
        'The sign-in in its address was not saved, so Git may ask you for it. Settings that can hold a password or a command were not saved: proxy.'
      ].join('\n\n')
    );
  });

  it('opens into its branches, and gives back one of them as a local branch', async () => {
    await mount(removedRemote());
    button('toggle-items').click();
    expect(labels()).toEqual(['Removed remote origin', 'origin/fix/hours', 'origin/holiday-menu']);

    await click('bring-back', 2);
    expect(asked().title).toBe('Bring back origin/holiday-menu');
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['origin/holiday-menu'],
      stash: false
    });
  });

  it('switches the button off once the remote is there again', async () => {
    await mount(removedRemote({ remoteState: 'present' }));

    expect(button('bring-back').disabled).toBe(true);
    expect(button('bring-back').title).toBe('Nothing to bring back: already set up');
    // Git would refuse the command, because the name is in use.
    expect(actionsOf()).not.toContain('copy');
    // A fetch does not return a branch that the server has deleted since.
    expect(smallPrint()).toContain('already set up · 2 of 2 branches left to bring back');
  });

  it('leads to Remotes when another remote has the name', async () => {
    await mount(removedRemote({ remoteState: 'replaced' }));
    expect(smallPrint()).toContain('there is another remote named origin');
    await click('bring-back');

    expect(asked()).toEqual({
      title: 'origin already exists',
      message: `There is already a remote named origin. It stays as it is.\n\nTo get the removed one back as well, add ${ADDRESS} under another name in Repository → Remotes.`,
      confirmLabel: 'Open Remotes',
      danger: false
    });
    expect(hub.openRepoHub).toHaveBeenCalledExactlyOnceWith('remotes');
    expect(endpoints.bringBack).not.toHaveBeenCalled();
  });

  it('copies commands only when every shell reads the address the same', async () => {
    await mount(removedRemote());
    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `git remote add origin ${ADDRESS}\ngit fetch origin`
    );

    const remote = { name: 'origin', settings: { url: ['/srv/$(id)/web.git'] } };
    await mount(removedRemote({ remote }));
    expect(actionsOf()).not.toContain('copy');
  });
});

describe('the row of an operation whose way back is elsewhere', () => {
  const isOpen = (): boolean =>
    !(document.getElementById('recovery-modal') as HTMLElement).classList.contains('hidden');

  /** As it is while the window is in use. */
  function openWindow(): void {
    document.getElementById('recovery-modal')?.classList.remove('hidden');
  }

  const elsewhere: [ListedRecoveryPoint['wayBack'], Partial<ListedRecoveryPoint>, string][] = [
    [
      'submodules',
      { operation: 'submodule-deinit', label: 'Deinitialized libs/child' },
      'committed work comes back in Repository → Submodules'
    ],
    // What a remote that an earlier version removed looks like.
    [
      'remotes',
      { operation: 'remote-remove', label: 'Removed remote origin', removed: [] },
      'add it again in Repository → Remotes, its address was not recorded'
    ]
  ];

  it.each(elsewhere)('names %s and leads there, not to a reset', async (tab, now, note) => {
    await mount(point({ ...now, wayBack: tab }));
    openWindow();

    expect(actionsOf()).toEqual(['open-place', 'forget']);
    expect(smallPrint()).toContain(note);

    await click('open-place');
    expect(isOpen()).toBe(false);
    expect(hub.openRepoHub).toHaveBeenCalledExactlyOnceWith(tab);
  });

  it('still lists the branches of a remote whose address could not be recorded', async () => {
    await mount(removedRemote({ remoteState: undefined, wayBack: 'remotes' }));

    expect(actionsOf()).toEqual(['toggle-items', 'open-place', 'forget']);
    button('toggle-items').click();
    expect(actionsOf(1)).toEqual(['bring-back', 'branch', 'copy']);
  });

  const discard = (wayBack: ListedRecoveryPoint['wayBack']): ListedRecoveryPoint =>
    point({ operation: 'discard-all', label: 'Discard all working-tree changes', wayBack });

  it('unfolds the list of discarded files', async () => {
    await mount(discard('recently-discarded'));
    openWindow();
    const { isSideCollapsed, setSideCollapsed } = await import('../src/renderer/ui/panes');
    const section = document.querySelector('[data-section="safety-net"]') as HTMLElement;
    section.classList.add('collapsed');
    setSideCollapsed('sidebar', true);

    expect(actionsOf()).toEqual(['open-place', 'forget']);
    expect(smallPrint()).toContain('copies are in Safety Net → Recently Discarded for 24 hours');
    await click('open-place');

    expect(isOpen()).toBe(false);
    expect(isSideCollapsed('sidebar')).toBe(false);
    expect(section.classList.contains('collapsed')).toBe(false);
  });

  it('says why the files cannot be shown in Simple mode', async () => {
    await mount(discard('recently-discarded'));
    openWindow();
    document.body.classList.add('simple-mode');
    try {
      await click('open-place');
    } finally {
      document.body.classList.remove('simple-mode');
    }

    expect(isOpen()).toBe(true);
    expect(toast.showToast).toHaveBeenCalledWith(
      expect.stringMatching(/Simple mode hides/),
      'info',
      9000
    );
  });

  it('leads nowhere once the copies are gone, and says so', async () => {
    await mount(discard('none'));

    expect(actionsOf()).toEqual(['forget']);
    expect(smallPrint()).toContain(
      'no copies left in Recently Discarded, which keeps them for 24 hours'
    );
  });
});

describe('the row of several deleted branches', () => {
  it('opens into one row for each, and closes again', async () => {
    await mount(threeBranches());
    expect(labels()).toEqual(['Delete 3 branch(es)']);
    expect(actionsOf()).toEqual(['toggle-items', 'bring-back', 'copy', 'forget']);

    const toggle = button('toggle-items');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();

    expect(labels()).toEqual([
      'Delete 3 branch(es)',
      'feature/cart',
      'fix/hours',
      'holiday-menu'
    ]);
    // The same element, so the keyboard does not lose its place.
    expect(button('toggle-items')).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    toggle.click();
    expect(labels()).toEqual(['Delete 3 branch(es)']);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('brings all of them back from the first row', async () => {
    await mount(threeBranches());
    await click('bring-back');

    expect(asked()).toMatchObject({
      title: 'Bring back 3 branches',
      message:
        'Bring back 3 branches?\n\nfeature/cart at cccccccc\nfix/hours at dddddddd\nholiday-menu at bbbbbbbb\n\nEach branch is created again at its commit. The branch you are on and your files stay as they are.'
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['feature/cart', 'fix/hours', 'holiday-menu'],
      stash: false
    });
  });

  it("uses each row's own branch and commit", async () => {
    dialogs.promptDialog.mockResolvedValue('hours-again');
    await mount(threeBranches());
    button('toggle-items').click();

    await click('bring-back', 2);
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['fix/hours'],
      stash: false
    });

    // Drawn again, as every refresh does, the list stays open.
    expect(rows()).toHaveLength(4);
    await click('branch', 2);
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(HOURS, 'hours-again');
    await click('copy', 1);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`git branch feature/cart ${CART}`);
  });

  it('asks only for the ones that are gone, and names the ones it leaves', async () => {
    await mount(threeBranches({ state: 'present' }, { state: 'replaced', currentOid: MAIN }));
    expect(smallPrint()).toContain('1 of 3 left to bring back');
    await click('bring-back');

    expect(asked()).toMatchObject({
      title: 'Bring back holiday-menu',
      message:
        'Bring back the branch holiday-menu at bbbbbbbb?\n\nIt is created again at that commit. The branch you are on and your files stay as they are.\n\nNot included:\nfeature/cart, already exists\nfix/hours, already exists at aaaaaaaa'
    });
    expect(endpoints.bringBack).toHaveBeenCalledExactlyOnceWith('point-1', {
      branches: ['holiday-menu'],
      stash: false
    });
  });

  it('says which did not come back when the server could not return them all', async () => {
    endpoints.bringBack.mockResolvedValue({
      success: true,
      restored: 2,
      results: [
        { ...branch('feature/cart', CART), outcome: 'restored', label: 'Brought back one.' },
        { ...branch('fix/hours', HOURS), outcome: 'replaced', label: 'fix/hours already exists.' },
        { ...branch('holiday-menu', MENU), outcome: 'restored', label: 'Brought back another.' }
      ]
    });
    await mount(threeBranches());
    await click('bring-back');

    expect(toast.showToast).toHaveBeenCalledWith(
      'Brought back 2 branches. fix/hours already exists.',
      'warn',
      9000
    );
  });
});

describe('the row of an operation that moved the branch', () => {
  /** What the server says a restore would do. By default main is checked out. */
  function restoreWould(now: Partial<MoveBackPlan> = {}): void {
    endpoints.previewRestore.mockResolvedValue({
      success: true,
      label: 'Merge side',
      plan: {
        ref: 'refs/heads/main',
        oid: MAIN,
        from: MENU,
        current: 'refs/heads/main',
        movesFiles: true,
        ...now
      }
    });
  }

  const merge = (): ListedRecoveryPoint => point({ operation: 'merge', label: 'Merge side' });

  it('keeps its reset, its warning and its commit', async () => {
    dialogs.promptDialog.mockResolvedValue('before-merge');
    restoreWould();
    await mount(merge());
    expect(actionsOf()).toEqual(['branch', 'restore', 'copy', 'forget']);

    await click('restore');
    expect(asked()).toEqual({
      title: 'Restore ref',
      message:
        'Reset main back to aaaaaaaa?\n\nThis is a hard reset: anything committed since "Merge side" goes with it. A new recovery point is recorded first.\n\nUncommitted changes to tracked files are lost too, and a recovery point does not keep them. Commit or stash them first if you need them.',
      confirmLabel: 'Restore',
      danger: true
    });
    expect(endpoints.recoveryRestore).toHaveBeenCalledExactlyOnceWith(
      'point-1',
      'refs/heads/main',
      false
    );
    expect(endpoints.bringBack).not.toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalledWith('What the server did.', 'success');

    await click('branch');
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MAIN, 'before-merge');
    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`git branch recovered-aaaaaaaa ${MAIN}`);
  });

  it('says that only main moves while another branch is checked out', async () => {
    restoreWould({ current: 'refs/heads/other', movesFiles: false });
    await mount(merge());
    await click('restore');

    expect(asked()).toEqual({
      title: 'Restore ref',
      message:
        'Move main from bbbbbbbb back to aaaaaaaa?\n\nAnything committed to main since "Merge side" comes off that branch. A new recovery point is recorded first.\n\nThe branch you are on, other, and your files stay as they are.',
      confirmLabel: 'Restore',
      danger: true
    });
    // The server is held to that: it refuses rather than touch the files.
    expect(endpoints.recoveryRestore).toHaveBeenCalledExactlyOnceWith(
      'point-1',
      'refs/heads/main',
      true
    );
  });

  it('does not warn when main is gone and only has to be created again', async () => {
    restoreWould({ current: null, from: null, movesFiles: false });
    await mount(merge());
    await click('restore');

    expect(asked()).toMatchObject({
      message:
        'Create main again at aaaaaaaa?\n\nThat branch no longer exists. The commit you are on and your files stay as they are.',
      danger: false
    });
  });

  it('asks nothing when it cannot be done from here, and says why', async () => {
    endpoints.previewRestore.mockRejectedValue(
      new Error('main is checked out in another worktree, at D:\\work\\menu.')
    );
    await mount(merge());
    await click('restore');

    expect(dialogs.confirmDialog).not.toHaveBeenCalled();
    expect(endpoints.recoveryRestore).not.toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalledWith(
      'main is checked out in another worktree, at D:\\work\\menu.',
      'error',
      8000
    );
  });

  it('is about the branch a restore moved, not the one that was checked out then', async () => {
    dialogs.promptDialog.mockResolvedValue('merged-main');
    restoreWould();
    await mount(
      point({
        operation: 'restore',
        label: 'Before restoring refs/heads/main to aaaaaaaa',
        refs: { HEAD: CART, 'refs/heads/other': CART, 'refs/heads/main': MENU },
        headRef: 'refs/heads/other',
        movedRef: 'refs/heads/main'
      })
    );
    expect(smallPrint()).toContain('main at bbbbbbbb');
    expect(smallPrint()).not.toMatch(/cccccccc|other/);
    expect(button('restore').title).toBe('Put main back where it was');

    await click('restore');
    expect(endpoints.previewRestore).toHaveBeenCalledExactlyOnceWith('point-1', 'refs/heads/main');
    await click('branch');
    expect(endpoints.recoveryBranch).toHaveBeenCalledExactlyOnceWith(MENU, 'merged-main');
    await click('copy');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(`git branch recovered-bbbbbbbb ${MENU}`);
  });
});
