// @vitest-environment happy-dom
//
// What a stash row offers, and where.
//
// Six icon buttons on a sidebar row left no room for the message they belong
// to, so only the two applying actions stay in the row and the rest moved
// behind "...". Both halves are asserted here: the row's buttons, and that a
// menu pick reaches the same handler the row's own buttons do.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

import { fromAppRoot } from '../src/server/app-root';
import type { MoveBackPlan } from '../src/shared/move-back';

const endpoints = vi.hoisted(() => ({
  getStashes: vi.fn(),
  searchStashes: vi.fn(),
  showStash: vi.fn(),
  applyStash: vi.fn(),
  dropStash: vi.fn(),
  branchFromStash: vi.fn(),
  pushStash: vi.fn(),
  getTags: vi.fn(),
  pushTag: vi.fn(),
  deleteTag: vi.fn(),
  createTag: vi.fn(),
  getCheckpoints: vi.fn(),
  getTrash: vi.fn(async () => ({ entries: [] })),
  previewUndo: vi.fn(),
  undoOperation: vi.fn(async () => ({ label: 'What the server did.' }))
}));

const dialogs = vi.hoisted(() => ({
  confirmDialog: vi.fn(async () => ({ confirmed: true })),
  promptDialog: vi.fn()
}));

const toast = vi.hoisted(() => ({ showToast: vi.fn() }));

vi.mock('../src/renderer/api/endpoints', () => endpoints);
vi.mock('../src/renderer/ui/dialogs', () => dialogs);
vi.mock('../src/renderer/ui/toast', () => toast);
vi.mock('../src/renderer/ui/log', () => ({ logToTerminal: vi.fn() }));
vi.mock('../src/renderer/features/accounts', () => ({ activeProfile: () => null }));

const showCommit = vi.fn();

/** Mounts the real markup and renders two stashes into it. */
async function mount(): Promise<typeof import('../src/renderer/features/shelf')> {
  const html = fs.readFileSync(fromAppRoot('public', 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');

  vi.resetModules();
  const { resolveElements } = await import('../src/renderer/dom/elements');
  const shelf = await import('../src/renderer/features/shelf');

  // initShelf attaches the list listeners itself, so the clicks below go
  // through the same wiring the app uses rather than a copy of it.
  shelf.initShelf(resolveElements(), async () => {}, { showCommit });
  endpoints.getStashes.mockResolvedValue({
    stashes: [
      { ref: 'stash@{0}', message: 'On main: the row layout', date: '2 hours ago' },
      { ref: 'stash@{1}', message: 'On main: the config loader', date: 'yesterday' }
    ]
  });
  await shelf.refreshStashList();

  return shelf;
}

const actionsOf = (row: Element): string[] =>
  [...row.querySelectorAll<HTMLElement>('.stash-actions [data-action]')].map(
    (button) => button.dataset['action'] ?? ''
  );

const firstRow = (): HTMLElement =>
  document.querySelector<HTMLElement>('#stash-list .stash-item') as HTMLElement;

const menu = (): HTMLElement | null => document.querySelector<HTMLElement>('.overflow-menu');

beforeEach(() => {
  vi.clearAllMocks();
  menu()?.remove();
});

describe('a stash row', () => {
  it('keeps applying in the row and everything else behind "..."', async () => {
    await mount();

    expect(actionsOf(firstRow())).toEqual(['pop', 'apply', 'more']);
  });

  it('shows the message the width the hidden buttons free up', async () => {
    await mount();

    // The row's own text is not truncated in the markup; the space it gets is
    // a CSS matter, and the rule that frees it is the one asserted here.
    const css = fs.readFileSync(fromAppRoot('public', 'style.css'), 'utf8');
    const collapsed = /\.stash-actions \{[^}]*\}/.exec(css)?.[0] ?? '';

    expect(collapsed).toMatch(/width:\s*0/);
    expect(css).toMatch(/\.stash-item:hover \.stash-actions[^{]*\{[^}]*width:\s*auto/);
  });

  it('opens the rest of the actions from "..."', async () => {
    await mount();

    firstRow().querySelector<HTMLElement>('[data-action="more"]')?.click();

    const items = [...(menu()?.querySelectorAll<HTMLElement>('[data-action]') ?? [])];
    expect(items.map((item) => item.dataset['action'])).toEqual([
      'inspect',
      'apply-index',
      'branch',
      'drop'
    ]);
    // A lone icon in a menu says nothing, so each entry is labelled.
    expect(items.every((item) => (item.textContent ?? '').trim().length > 0)).toBe(true);
    expect(menu()?.querySelector('[data-action="drop"]')?.classList.contains('danger')).toBe(true);
  });

  it('runs a menu pick against the row it was opened from', async () => {
    await mount();
    endpoints.showStash.mockResolvedValue({ files: [], diff: [] });

    const row = [...document.querySelectorAll<HTMLElement>('#stash-list .stash-item')][1] as HTMLElement;
    row.querySelector<HTMLElement>('[data-action="more"]')?.click();
    menu()?.querySelector<HTMLElement>('[data-action="inspect"]')?.click();

    expect(endpoints.showStash).toHaveBeenCalledWith('stash@{1}');
    // The menu is a one-shot: picking closes it rather than leaving it over
    // the row below.
    expect(menu()).toBeNull();
  });

  it('says a dropped stash can be brought back, because it can', async () => {
    const shelf = await mount();
    await shelf.dropStash('stash@{0}');

    expect(dialogs.confirmDialog).toHaveBeenCalledWith(
      'Drop stash@{0}? Its changes leave the stash list.\n\nA recovery point is recorded first, so it can be brought back from Safety Net.',
      expect.objectContaining({ title: 'Drop stash', danger: true })
    );
    expect(endpoints.dropStash).toHaveBeenCalledWith('stash@{0}');
  });

  it('applies from the row without opening anything', async () => {
    await mount();

    firstRow().querySelector<HTMLElement>('[data-action="pop"]')?.click();

    expect(endpoints.applyStash).toHaveBeenCalledWith('stash@{0}', true, false);
    expect(menu()).toBeNull();
  });
});

describe('a tag row', () => {
  async function mountTags(): Promise<void> {
    const shelf = await mount();
    endpoints.getTags.mockResolvedValue({
      tags: [{ name: 'v1.0.0', hash: 'abc1234', date: '3 days ago' }]
    });
    await shelf.refreshTagList();
  }

  const tagButton = (action: string): HTMLElement | null =>
    document.querySelector<HTMLElement>(`#tag-list [data-action="${action}"]`);

  it('opens the tagged commit from "show"', async () => {
    // This button once did nothing: the handler had no case for it.
    await mountTags();

    tagButton('show')?.click();

    expect(showCommit).toHaveBeenCalledWith('abc1234');
  });

  it('pushes and deletes the tag the row is for', async () => {
    await mountTags();
    endpoints.pushTag.mockResolvedValue({});
    endpoints.deleteTag.mockResolvedValue({});

    tagButton('push')?.click();
    tagButton('delete')?.click();

    expect(endpoints.pushTag).toHaveBeenCalledWith('v1.0.0', undefined, undefined);
    await vi.waitFor(() => expect(endpoints.deleteTag).toHaveBeenCalledWith('v1.0.0'));
  });
});

// Undo moves the branch the operation ran on. The question used to say "the
// branch", and what moved was whichever one was checked out by then.
describe('an undoable operation', () => {
  const BEFORE = 'a'.repeat(40);
  const AFTER = 'b'.repeat(40);

  /** Lists one merge on main, and clicks its undo. */
  async function clickUndo(): Promise<void> {
    const shelf = await mount();
    endpoints.getCheckpoints.mockResolvedValue({
      checkpoints: [
        {
          id: 'checkpoint-1',
          label: 'Merge side',
          head: 'aaaaaaaa',
          headRef: 'refs/heads/main',
          createdAt: 0
        }
      ]
    });
    await shelf.refreshSafetyNet();
    document.querySelector<HTMLElement>('#checkpoint-list [data-action="undo"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  /** What the server says an undo would do. By default main is checked out. */
  function undoWould(now: Partial<MoveBackPlan> = {}): void {
    endpoints.previewUndo.mockResolvedValue({
      success: true,
      label: 'Merge side',
      plan: {
        ref: 'refs/heads/main',
        oid: BEFORE,
        from: AFTER,
        current: 'refs/heads/main',
        movesFiles: true,
        ...now
      }
    });
  }

  it('is a hard reset of the branch it names while that is checked out', async () => {
    undoWould();
    await clickUndo();

    expect(document.querySelector<HTMLElement>('#checkpoint-list li')?.title).toBe(
      'Undo "Merge side" — puts main back at aaaaaaaa'
    );
    expect(dialogs.confirmDialog).toHaveBeenCalledExactlyOnceWith(
      'Undo "Merge side"? This hard-resets main back to aaaaaaaa, discarding anything committed since.\n\nUncommitted changes to tracked files are lost too, and a recovery point does not keep them. Commit or stash them first if you need them.',
      { title: 'Undo operation', confirmLabel: 'Undo', danger: true }
    );
    expect(endpoints.undoOperation).toHaveBeenCalledExactlyOnceWith('checkpoint-1', false);
    expect(toast.showToast).toHaveBeenCalledWith(
      'Undid "Merge side". What the server did.',
      'success'
    );
  });

  it('says that only main moves while another branch is checked out', async () => {
    undoWould({ current: 'refs/heads/other', movesFiles: false });
    await clickUndo();

    expect(dialogs.confirmDialog).toHaveBeenCalledExactlyOnceWith(
      'Undo "Merge side"? This moves main from bbbbbbbb back to aaaaaaaa. Anything committed to main since comes off that branch. A recovery point is recorded first.\n\nThe branch you are on, other, and your files stay as they are.',
      { title: 'Undo operation', confirmLabel: 'Undo', danger: true }
    );
    // The server is held to that: it refuses rather than touch the files.
    expect(endpoints.undoOperation).toHaveBeenCalledExactlyOnceWith('checkpoint-1', true);
  });

  it('asks nothing when it cannot be done from here, and says why', async () => {
    endpoints.previewUndo.mockRejectedValue(new Error('main is already at aaaaaaaa.'));
    await clickUndo();

    expect(dialogs.confirmDialog).not.toHaveBeenCalled();
    expect(endpoints.undoOperation).not.toHaveBeenCalled();
    expect(toast.showToast).toHaveBeenCalledWith('main is already at aaaaaaaa.', 'error', 8000);
  });

  it('does nothing when the question is cancelled', async () => {
    undoWould();
    dialogs.confirmDialog.mockResolvedValueOnce({ confirmed: false });
    await clickUndo();

    expect(endpoints.undoOperation).not.toHaveBeenCalled();
  });
});
