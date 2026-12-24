// Stashes, tags, and Safety Net — the left column's short-term shelves.
//
// They share a row shape (glyph, label, actions), so they share a builder.
import * as api from '../../api/endpoints';
import { errorMessage, isStale } from '../../api/client';
import type { Elements } from '../../dom/elements';
import { delegate, el, fragment, icon, setHidden } from '../../dom/create';
import { confirmDialog, promptDialog } from '../../ui/dialogs';
import { showToast } from '../../ui/toast';
import { logToTerminal } from '../../ui/log';
import { withButtonBusy } from '../../ui/busy';
import { openOverflowMenu, type OverflowItem } from '../../ui/overflow-menu';
import { shortRef, undoQuestion } from '../../../shared/move-back';
import { activeProfile } from '../accounts';

let ui: Elements;
let refreshAll: () => Promise<void> = async () => {};
let showCommit: (hash: string) => void = () => {};

export function initShelf(
  elements: Elements,
  onChanged: () => Promise<void>,
  hooks: { showCommit: (hash: string) => void }
): void {
  ui = elements;
  refreshAll = onChanged;
  showCommit = hooks.showCommit;

  // Wired here rather than in main.ts, so the tests that call initShelf click
  // through the same listeners the app does. Every list delegates on the
  // button, and the handler finds the row from it.
  delegate(ui.stashList, 'click', '[data-action]', handleStashAction);
  delegate(ui.tagList, 'click', '[data-action]', handleTagAction);
  delegate(ui.checkpointList, 'click', '[data-action="undo"]', handleCheckpointAction);
  delegate(ui.trashList, 'click', '[data-action="restore"]', handleTrashAction);
}

interface ShelfAction {
  action: string;
  glyph: string;
  title: string;
  danger?: boolean;
  /** Kept out of the row and shown in the "..." menu instead. */
  overflow?: boolean;
}

function actionButton(spec: ShelfAction): HTMLButtonElement {
  return el('button', {
    className: `btn btn-icon btn-sm${spec.danger ? ' file-action-destructive' : ''}`,
    title: spec.title,
    data: { action: spec.action },
    children: [icon(spec.glyph, 14)]
  });
}

function buildShelfRow(
  glyph: string,
  label: string,
  rowTitle: string,
  data: Record<string, string>,
  actions: readonly ShelfAction[]
): HTMLLIElement {
  // Only the everyday actions sit in the row; the rest wait behind "...",
  // which keeps a narrow sidebar row readable instead of half buttons.
  const inline = actions.filter((spec) => spec.overflow !== true).map(actionButton);
  if (actions.some((spec) => spec.overflow === true)) {
    inline.push(
      actionButton({ action: 'more', glyph: 'more_horiz', title: 'More actions' })
    );
  }

  return el('li', {
    className: 'stash-item',
    title: rowTitle,
    data,
    children: [
      icon(glyph),
      el('span', { className: 'stash-msg', text: label }),
      el('span', { className: 'stash-actions', children: inline })
    ]
  });
}

function renderList(list: Element, rows: HTMLElement[], emptyMessage: string): void {
  list.replaceChildren(
    rows.length === 0 ? el('li', { className: 'empty-state', text: emptyMessage }) : fragment(rows)
  );
}

// ---------- stashes ----------

/**
 * Files a search matched inside a stash.
 *
 * The plain list and the search results share a row shape but not a type: only
 * the search knows which files matched, so this reads the field where it
 * exists and answers nothing where it does not.
 */
function matchedFilesOf(stash: object): string[] {
  const matched = (stash as { matchedFiles?: unknown }).matchedFiles;
  return Array.isArray(matched) ? (matched as string[]) : [];
}

/**
 * The two actions worth a click of their own, then the rest.
 *
 * Applying is what a stash is for, so "apply and remove" and "apply and keep"
 * stay in the row; inspecting, branching, and dropping are occasional enough
 * to live one click deeper.
 */
const STASH_ACTIONS: readonly ShelfAction[] = [
  { action: 'pop', glyph: 'unarchive', title: 'Apply and remove the stash' },
  { action: 'apply', glyph: 'download', title: 'Apply and keep the stash' },
  { action: 'inspect', glyph: 'visibility', title: 'See what this stash holds', overflow: true },
  {
    action: 'apply-index',
    glyph: 'playlist_add_check',
    title: 'Apply, restoring what was staged',
    overflow: true
  },
  {
    action: 'branch',
    glyph: 'alt_route',
    title: 'Start a branch from this stash',
    overflow: true
  },
  { action: 'drop', glyph: 'delete', title: 'Delete this stash', danger: true, overflow: true }
];

/** The "..." menu's contents: the row's own titles, read as labels. */
const STASH_MENU: readonly OverflowItem[] = STASH_ACTIONS.filter(
  (spec) => spec.overflow === true
).map((spec) => ({
  action: spec.action,
  glyph: spec.glyph,
  label: spec.title,
  ...(spec.danger === true ? { danger: true } : {})
}));

/** The current filter. Empty means show everything. */
let stashQuery = '';

export function setStashQuery(query: string): void {
  stashQuery = query.trim();
  void refreshStashList();
}

export async function refreshStashList(): Promise<void> {
  try {
    // A query goes through the search endpoint, which also looks inside each
    // stash: "where did I put that change to config.ts" is the question worth
    // answering, and the message rarely says.
    const { stashes } = stashQuery === ''
      ? await api.getStashes()
      : await api.searchStashes(stashQuery);

    // Simple mode has no side panel, so the newest stash is offered back from
    // the changes card. Counted only from the unfiltered list.
    if (stashQuery === '') {
      setHidden(ui.btnSimpleUnstash, stashes.length === 0);
      ui.simpleUnstashLabel.textContent =
        stashes.length > 1 ? `Restore stash (${stashes.length})` : 'Restore stash';
    }

    renderList(
      ui.stashList,
      stashes.map((stash) =>
        buildShelfRow(
          'inventory_2',
          stash.message,
          matchedFilesOf(stash).length > 0
            ? `${stash.ref} - ${stash.date} - matches ${matchedFilesOf(stash).join(', ')}`
            : `${stash.ref} - ${stash.date}`,
          { ref: stash.ref },
          STASH_ACTIONS
        )
      ),
      stashQuery === '' ? 'No stashes' : `No stashes match "${stashQuery}"`
    );
  } catch (error) {
    if (!isStale(error)) {
      logToTerminal(`Failed to load stashes: ${errorMessage(error)}`, 'error');
    }
  }
}

/** Shows what a stash contains without applying it. */
export async function inspectStash(ref: string): Promise<void> {
  try {
    const { files, diff } = await api.showStash(ref);

    const changed = files.map((file) => `${file.status}  ${file.path}`).join('\n');
    const totals = diff.reduce(
      (running, file) => ({
        additions: running.additions + file.additions,
        deletions: running.deletions + file.deletions
      }),
      { additions: 0, deletions: 0 }
    );


    await confirmDialog(
      `${ref} holds ${files.length} ${files.length === 1 ? 'file' : 'files'}, +${totals.additions} -${totals.deletions}:

${changed}`,
      { title: 'Stash contents', confirmLabel: 'Close' }
    );
  } catch (error) {
    if (!isStale(error)) {
      showToast(errorMessage(error, 'Could not read the stash.'), 'error');
    }
  }
}

/** Checks the stash out onto a new branch, where it always applies. */
export async function branchFromStash(ref: string): Promise<void> {
  const name = await promptDialog({
    title: `Branch from ${ref}`,
    label: 'New branch name',
    type: 'text'
  });
  if (name === null || name.trim() === '') {
    return;
  }

  try {
    await api.branchFromStash(ref, name.trim());
    showToast(`Checked out ${name.trim()} with the stash applied.`, 'success');
    await refreshAll();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not branch from the stash.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 7000);
    }
  }
}

export async function stashChanges(): Promise<void> {
  const message = await promptDialog({
    title: 'Stash changes',
    label: 'Description (optional)',
    type: 'text'
  });
  // null means cancelled; an empty string is a deliberate "no description".
  if (message === null) {
    return;
  }


  await withButtonBusy(ui.btnStashSave, async () => {
    try {
      await api.pushStash({ message, includeUntracked: true });
      showToast('Changes stashed.', 'success');
      await refreshAll();
    } catch (error) {
      if (!isStale(error)) {
        const text = errorMessage(error, 'Could not stash changes.');
        logToTerminal(text, 'error');
        showToast(text, 'error', 7000);
      }
    }
  });
}

/**
 * Brings back the newest stash, for Simple mode's one-button version.
 *
 * Asked first, because it changes files in the folder and the button sits
 * beside Stash, which does the opposite.
 */
export async function restoreLatestStash(): Promise<void> {
  const { confirmed } = await confirmDialog(
    'Bring back the changes you stashed last?\n\nThey are put back into your files and the stash is removed. If they clash with what you have changed since, nothing is lost: the stash is kept and you are told.',
    { title: 'Restore stash', confirmLabel: 'Restore' }
  );

  if (confirmed) {
    await applyStash('stash@{0}', true);
  }
}

export async function applyStash(ref: string, pop: boolean, restoreIndex = false): Promise<void> {

  try {
    await api.applyStash(ref, pop, restoreIndex);
    showToast(pop ? 'Stash popped.' : 'Stash applied.', 'success');
    await refreshAll();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not apply the stash.');
      logToTerminal(text, 'error');
      // Conflicts while applying are common and worth reading in full.
      showToast(text, 'error', 8000);
    }
  }
}

/**
 * Runs one stash action, whether it was clicked in the row or picked from the
 * "..." menu — the menu floats outside the list, so it cannot reach the click
 * delegation the rows use.
 */
function runStashAction(ref: string, action: string): void {
  switch (action) {
    case 'drop':
      void dropStash(ref);
      return;
    case 'inspect':
      void inspectStash(ref);
      return;
    case 'branch':
      void branchFromStash(ref);
      return;
    case 'apply-index':
      void applyStash(ref, false, true);
      return;
    case 'pop':
      void applyStash(ref, true);
      return;
    default:
      void applyStash(ref, false);
  }
}

/** A click anywhere in a stash row: an action, or the "..." that holds more. */
export function handleStashAction(target: HTMLElement, event: MouseEvent): void {
  const ref = target.closest<HTMLElement>('[data-ref]')?.dataset['ref'];
  const action = target.dataset['action'];
  if (ref === undefined || action === undefined) {
    return;
  }

  if (action === 'more') {
    // Without this the document-level dismissal would close the menu in the
    // same click that opened it.
    event.stopPropagation();
    openOverflowMenu(target, STASH_MENU, (picked) => runStashAction(ref, picked));
    return;
  }

  runStashAction(ref, action);
}

export async function dropStash(ref: string): Promise<void> {
  const { confirmed } = await confirmDialog(
    `Drop ${ref}? Its changes leave the stash list.\n\nA recovery point is recorded first, so it can be brought back from Safety Net.`,
    { title: 'Drop stash', confirmLabel: 'Drop', danger: true }
  );
  if (!confirmed) {
    return;
  }

  try {
    await api.dropStash(ref);
    showToast('Stash dropped.', 'success');
    await refreshAll();
  } catch (error) {
    if (!isStale(error)) {
      showToast(errorMessage(error, 'Could not drop the stash.'), 'error');
    }
  }
}

// ---------- tags ----------

export async function refreshTagList(): Promise<void> {
  try {
    const { tags } = await api.getTags();

    renderList(
      ui.tagList,
      tags.map((tag) =>
        buildShelfRow(
          'sell',
          tag.name,
          `${tag.hash} — ${tag.date}`,
          { tag: tag.name, hash: tag.hash },
          [
            { action: 'show', glyph: 'visibility', title: 'Show the tagged commit' },
            { action: 'push', glyph: 'cloud_upload', title: 'Push this tag to origin' },
            { action: 'delete', glyph: 'delete', title: 'Delete this local tag', danger: true }
          ]
        )
      ),
      'No tags'
    );
  } catch (error) {
    if (!isStale(error)) {
      logToTerminal(`Failed to load tags: ${errorMessage(error)}`, 'error');
    }
  }
}

export function handleTagAction(target: HTMLElement): void {
  const row = target.closest<HTMLElement>('[data-tag]');
  const tag = row?.dataset['tag'];
  if (!tag) {
    return;
  }

  switch (target.dataset['action']) {
    case 'show':
      // The list's hash is the tagged commit's, peeled by the server, so the
      // drawer opens on the commit rather than an annotated tag's own object.
      if (row?.dataset['hash']) {
        showCommit(row.dataset['hash']);
      }
      return;
    case 'push':
      void pushTag(tag);
      return;
    case 'delete':
      void deleteTag(tag);
  }
}

export async function pushTag(name: string): Promise<void> {
  const profile = activeProfile();

  try {
    const result = await api.pushTag(name, profile?.id, profile?.privateKeyPath);
    showToast(
      `Tag ${name} pushed${result.profileLabel ? ` with key "${result.profileLabel}"` : ''}.`,
      'success'
    );
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not push the tag.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 8000);
    }
  }
}

export async function deleteTag(name: string): Promise<void> {
  const { confirmed } = await confirmDialog(
    `Delete the local tag "${name}"? A tag already pushed to origin stays there.`,
    { title: 'Delete tag', confirmLabel: 'Delete', danger: true }
  );
  if (!confirmed) {
    return;
  }

  try {
    await api.deleteTag(name);
    showToast(`Deleted tag ${name}.`, 'success');
    await refreshTagList();
  } catch (error) {
    if (!isStale(error)) {
      showToast(errorMessage(error, 'Could not delete the tag.'), 'error');
    }
  }
}

// ---------- safety net ----------

export async function refreshSafetyNet(): Promise<void> {
  try {
    const [checkpoints, trash] = await Promise.all([api.getCheckpoints(), api.getTrash()]);

    renderList(
      ui.checkpointList,
      checkpoints.checkpoints.map((checkpoint) =>
        buildShelfRow(
          'history',
          checkpoint.label,
          `Undo "${checkpoint.label}" — puts ${shortRef(checkpoint.headRef ?? 'HEAD')} back at ${checkpoint.head}`,
          { checkpointId: checkpoint.id, label: checkpoint.label },
          [{ action: 'undo', glyph: 'undo', title: 'Undo this operation' }]
        )
      ),
      'No recent operations'
    );

    renderList(
      ui.trashList,
      trash.entries.map((entry) =>
        buildShelfRow(
          'restore_from_trash',
          entry.path,
          `Restore ${entry.path} as it was when discarded`,
          { trashId: entry.id, path: entry.path },
          [{ action: 'restore', glyph: 'settings_backup_restore', title: 'Restore this file' }]
        )
      ),
      'Nothing discarded recently'
    );
  } catch (error) {
    if (!isStale(error)) {
      logToTerminal(`Failed to load Safety Net: ${errorMessage(error)}`, 'error');
    }
  }
}

function handleCheckpointAction(target: HTMLElement): void {
  const row = target.closest<HTMLElement>('[data-checkpoint-id]');
  if (row?.dataset['checkpointId']) {
    void undoOperation(row.dataset['checkpointId'], row.dataset['label'] ?? 'operation');
  }
}

function handleTrashAction(target: HTMLElement): void {
  const row = target.closest<HTMLElement>('[data-trash-id]');
  if (row?.dataset['trashId']) {
    void restoreTrashEntry(row.dataset['trashId'], row.dataset['path'] ?? '');
  }
}

export async function undoOperation(checkpointId: string, label: string): Promise<void> {
  try {
    // It moves the branch the operation ran on, which need not be the one that
    // is checked out by now. The server knows, and the question says which.
    const { plan } = await api.previewUndo(checkpointId);
    const { confirmed } = await confirmDialog(undoQuestion(label, plan), {
      title: 'Undo operation',
      confirmLabel: 'Undo',
      danger: plan.movesFiles || plan.from !== null
    });
    if (!confirmed) {
      return;
    }

    const result = await api.undoOperation(checkpointId, !plan.movesFiles);
    showToast(`Undid "${label}". ${result.label}`, 'success');
    await refreshAll();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not undo the operation.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 8000);
    }
  }
}

export async function restoreTrashEntry(id: string, path: string): Promise<void> {
  try {
    await api.restoreFromTrash(id);
    logToTerminal(`Restored ${path} from Safety Net.`, 'success');
    showToast(`Restored ${path}.`, 'success');
    await refreshAll();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not restore the file.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 7000);
    }
  }
}
