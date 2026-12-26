// @vitest-environment happy-dom
//
// What the Recovery window says before it removes a point.
//
// It used to promise that the commits stay. They stay for as long as the point
// does, so removing one is how somebody gets rid of a leaked password, and how
// somebody else loses the only way back to a deleted branch. Both of them go by
// this question, which is why its wording is pinned here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

import { fromAppRoot } from '../src/server/app-root';
import type { ListedRecoveryPoint, RemovedItem } from '../src/shared/recovery-types';

const endpoints = vi.hoisted(() => ({ getRecovery: vi.fn(), forgetRecoveryPoint: vi.fn() }));
const dialogs = vi.hoisted(() => ({ confirmDialog: vi.fn(), promptDialog: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
const log = vi.hoisted(() => ({ logToTerminal: vi.fn() }));

vi.mock('../src/renderer/api/endpoints', () => endpoints);
vi.mock('../src/renderer/ui/dialogs', () => dialogs);
vi.mock('../src/renderer/ui/toast', () => toast);
vi.mock('../src/renderer/ui/log', () => log);

/** The commit that main is at, which every point here names as well. */
const MAIN = 'a'.repeat(40);
const MENU = 'b'.repeat(40);
const CART = 'c'.repeat(40);
const HOURS = 'd'.repeat(40);

const removed = (name: string, oid: string): RemovedItem => ({
  kind: 'branch',
  name,
  oid,
  subject: `work on ${name}`,
  state: 'gone'
});

/** The point of a deletion that took these branches, with main checked out. */
function deletion(id: string, ...branches: RemovedItem[]): ListedRecoveryPoint {
  const refs: Record<string, string> = { HEAD: MAIN, 'refs/heads/main': MAIN };
  branches.forEach(({ name, oid }) => (refs[`refs/heads/${name}`] = oid));

  return {
    id,
    operation: 'branch-delete',
    label: `Delete ${branches.map(({ name }) => name).join(' and ')}`,
    refs,
    headRef: 'refs/heads/main',
    createdAt: new Date().toISOString(),
    expiresAt: null,
    kept: true,
    removed: branches
  };
}

const moved = (id: string): ListedRecoveryPoint => ({
  id,
  operation: 'reset',
  label: `Hard reset ${id}`,
  refs: { HEAD: MAIN, 'refs/heads/main': MAIN },
  headRef: 'refs/heads/main',
  createdAt: new Date().toISOString(),
  expiresAt: null,
  kept: true
});

/** Lists these points in the real markup. */
async function mount(...points: ListedRecoveryPoint[]): Promise<void> {
  const html = fs.readFileSync(fromAppRoot('public', 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');

  vi.resetModules();
  const { resolveElements } = await import('../src/renderer/dom/elements');
  const { delegate } = await import('../src/renderer/dom/create');
  const recovery = await import('../src/renderer/features/recovery');

  const ui = resolveElements();
  recovery.initRecovery(ui, async () => {});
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

/** Clicks Forget on the first row, and lets everything it started run to its end. */
async function forgetFirst(): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>(
    '#recovery-points-list [data-action="forget"]'
  );
  expect(button).toBeTruthy();
  button?.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The paragraphs of the last question, and how it was asked. */
function asked(): { paragraphs: string[]; options: Record<string, unknown> } {
  const [message, options] = dialogs.confirmDialog.mock.lastCall as [
    string,
    Record<string, unknown>
  ];
  return { paragraphs: message.split('\n\n'), options };
}

beforeEach(() => {
  vi.clearAllMocks();
  dialogs.confirmDialog.mockResolvedValue({ confirmed: true });
  endpoints.forgetRecoveryPoint.mockResolvedValue({ success: true });
});

describe('removing a recovery point', () => {
  it('says that Git can delete the commits then, as the dangerous thing it is', async () => {
    await mount(deletion('one', removed('leaked-password', MENU)));
    await forgetFirst();

    expect(asked()).toEqual({
      paragraphs: [
        'Remove "Delete leaked-password" from the recovery journal?',
        'Safety Net then stops keeping the commits it names, and Git can delete them in a later clean-up. After that they cannot be brought back. Commits that a branch, a tag, a stash or another recovery point still uses stay.'
      ],
      options: { title: 'Forget recovery point', confirmLabel: 'Forget', danger: true }
    });
    expect(endpoints.forgetRecoveryPoint).toHaveBeenCalledExactlyOnceWith('one');
  });

  it('does nothing when the question is cancelled', async () => {
    dialogs.confirmDialog.mockResolvedValue({ confirmed: false });
    await mount(deletion('one', removed('leaked-password', MENU)));
    await forgetFirst();

    expect(endpoints.forgetRecoveryPoint).not.toHaveBeenCalled();
  });

  it('says so when another point keeps the same commit', async () => {
    // Deleted, brought back and deleted again.
    await mount(
      deletion('second', removed('leaked-password', MENU)),
      deletion('first', removed('leaked-password', MENU))
    );
    await forgetFirst();

    expect(asked().paragraphs.slice(2)).toEqual(['Another recovery point keeps the same commit.']);
  });

  it('counts the others, and does not claim that they keep all of it', async () => {
    await mount(
      deletion('all', removed('holiday-menu', MENU), removed('feature/cart', CART)),
      deletion('menu', removed('holiday-menu', MENU)),
      deletion('cart', removed('feature/cart', CART)),
      deletion('hours', removed('fix/hours', HOURS))
    );
    await forgetFirst();

    expect(asked().paragraphs.slice(2)).toEqual([
      '2 other recovery points keep some of the same commits.'
    ]);
  });

  it('leaves the branch that was checked out out of it', async () => {
    // Both name main's commit too. Nobody forgets the point to be rid of that.
    await mount(
      deletion('menu', removed('holiday-menu', MENU)),
      deletion('cart', removed('feature/cart', CART))
    );
    await forgetFirst();

    expect(asked().paragraphs).toHaveLength(2);
  });

  it('goes by the branch that moved when nothing was deleted', async () => {
    await mount(moved('one'), moved('two'));
    await forgetFirst();

    expect(asked().paragraphs.slice(2)).toEqual(['Another recovery point keeps the same commit.']);
  });

  it("says that a removed remote's address goes with it, until the remote is back", async () => {
    const remoteRemoval = (
      id: string,
      remoteState: NonNullable<ListedRecoveryPoint['remoteState']>
    ): ListedRecoveryPoint => ({
      ...deletion(id, { ...removed('holiday-menu', MENU), remoteBranch: 'origin/holiday-menu' }),
      operation: 'remote-remove',
      label: 'Removed remote origin',
      remote: { name: 'origin', settings: { url: ['https://example.com/shop/web.git'] } },
      remoteState
    });

    await mount(remoteRemoval('one', 'gone'));
    await forgetFirst();
    expect(asked().paragraphs.slice(2)).toEqual([
      'The address and the settings of the remote origin go with it. To add that remote again after that, you need to know them.'
    ]);

    await mount(remoteRemoval('two', 'present'));
    await forgetFirst();
    expect(asked().paragraphs).toHaveLength(2);
  });

  it('shows why it is still there when Git did not let go of the commits', async () => {
    const refusal =
      'The recovery point was not removed, because Git did not let go of its commits: fatal: it is locked';
    endpoints.forgetRecoveryPoint.mockRejectedValue(new Error(refusal));
    await mount(deletion('one', removed('leaked-password', MENU)));
    await forgetFirst();

    expect(toast.showToast).toHaveBeenCalledWith(refusal, 'error', 9000);
    expect(log.logToTerminal).toHaveBeenCalledWith(refusal, 'error');
  });
});
