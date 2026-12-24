// The recovery browser.
//
// Two lists that answer different questions. Recovery points answer "what was
// I about to do, and where was everything", in the app's own words. The reflog
// answers "where has HEAD actually been", including operations that happened
// outside Multi-Git entirely.
//
// What a point offers depends on what its operation did. One that removed a
// branch or a stash offers to bring it back, and one that moved the branch
// offers to move it back. Only the second is destructive, and it says so. Every
// row can also start a branch at the commit it recorded, because that recovers
// work without moving anything the user is currently standing on.
import * as api from '../../api/endpoints';
import { errorMessage, isStale } from '../../api/client';
import type { Elements } from '../../dom/elements';
import { el, fragment, icon, setHidden } from '../../dom/create';
import { confirmDialog, promptDialog } from '../../ui/dialogs';
import { showToast } from '../../ui/toast';
import { logToTerminal } from '../../ui/log';
import { withButtonBusy } from '../../ui/busy';
import { formatRelativeTime } from '../../ui/format';
import type {
  BringBackResult,
  ListedRecoveryPoint,
  ReflogEntry,
  RemovedItem
} from '../../../shared/recovery-types';
import { focusFirst } from '../../ui/focus';

let ui: Elements;
let refreshAll: () => Promise<void> = async () => {};

/** The last payload, so a row action can look up what it refers to. */
let points: ListedRecoveryPoint[] = [];
let reflog: ReflogEntry[] = [];

/** Points whose removed branches are listed one by one, kept across a redraw. */
const expanded = new Set<string>();

export function initRecovery(elements: Elements, onChanged: () => Promise<void>): void {
  ui = elements;
  refreshAll = onChanged;
}

function shortOid(oid: string): string {
  return oid.substring(0, 8);
}

/** `refs/heads/main` reads better as `main` in a list. */
function shortRef(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, '');
}

function actionButton(
  action: string,
  glyph: string,
  title: string,
  data: Record<string, string> = {}
): HTMLButtonElement {
  return el('button', {
    className: 'btn btn-icon btn-sm',
    title,
    data: { ...data, action },
    // The glyph is text to a screen reader, which would read its name out.
    attrs: { type: 'button', 'aria-label': title },
    children: [icon(glyph, 14)]
  });
}

interface RowParts {
  data: Record<string, string>;
  /** Leads the row, and so sets it in from the ones without. */
  glyph?: string;
  label: string;
  /** The small print. Empty parts are left out. */
  meta: readonly string[];
  actions: HTMLElement[];
}

function buildRow(row: RowParts): HTMLLIElement {
  return el('li', {
    className: 'recovery-item',
    data: row.data,
    children: [
      row.glyph === undefined ? null : icon(row.glyph, 16),
      el('div', {
        className: 'recovery-item-main',
        children: [
          el('span', { className: 'recovery-label', text: row.label }),
          el('span', {
            className: 'recovery-meta',
            text: row.meta.filter((part) => part !== '').join(' · ')
          })
        ]
      }),
      el('span', { className: 'recovery-actions', children: row.actions })
    ]
  });
}

function recordedWhen(point: ListedRecoveryPoint): string {
  return formatRelativeTime(Date.parse(point.createdAt));
}

function expiry(point: ListedRecoveryPoint): string {
  return point.expiresAt === null
    ? 'kept'
    : `expires ${formatRelativeTime(Date.parse(point.expiresAt))}`;
}

function forgetButton(): HTMLButtonElement {
  return actionButton('forget', 'delete', 'Remove this point from the journal');
}

/** A point whose operation moved the branch, so its way back moves it again. */
function buildMovedRow(point: ListedRecoveryPoint): HTMLLIElement {
  const refNames = Object.keys(point.refs).filter((ref) => ref !== 'HEAD');
  const head = point.refs['HEAD'] ?? '';

  return buildRow({
    data: { pointId: point.id },
    label: point.label,
    meta: [
      recordedWhen(point),
      head === '' ? '' : `HEAD ${shortOid(head)}`,
      point.headRef === null ? 'detached' : shortRef(point.headRef),
      refNames.length > 0 ? `also ${refNames.map(shortRef).join(', ')}` : '',
      expiry(point)
    ],
    actions: [
      actionButton('branch', 'alt_route', 'Create a branch at this position', { oid: head }),
      actionButton('restore', 'restore', 'Reset this ref back to where it was'),
      actionButton('copy', 'content_copy', 'Copy the equivalent git command', { oid: head }),
      forgetButton()
    ]
  });
}

// ---------- what an operation removed ----------

const isGone = (item: RemovedItem): boolean => item.state === 'gone';

/** The branch's name, or the stash's message. */
function itemName(item: RemovedItem): string {
  return item.name === '' ? `stash ${shortOid(item.oid)}` : item.name;
}

/** Why an item cannot simply be brought back. Empty when it can. */
function obstacle(item: RemovedItem): string {
  switch (item.state) {
    case 'gone':
      return '';
    case 'present':
      return item.kind === 'stash' ? 'already in the list' : 'already exists';
    case 'replaced':
      return `already exists at ${shortOid(item.currentOid ?? '')}`;
    case 'collected':
      return 'cleaned up by Git';
  }
}

/** "holiday-menu", "the stash", "3 branches", "1 branch and the stash". */
function nameItems(items: readonly Pick<RemovedItem, 'kind' | 'name'>[]): string {
  const branches = items.filter((item) => item.kind === 'branch');
  const [only] = branches;
  if (only !== undefined && items.length === 1) {
    return only.name;
  }

  const parts: string[] = [];
  if (branches.length > 0) {
    parts.push(`${branches.length} ${branches.length === 1 ? 'branch' : 'branches'}`);
  }
  if (items.length > branches.length) {
    parts.push('the stash');
  }
  return parts.join(' and ');
}

/**
 * The main action of these rows.
 *
 * It stays in place when there is nothing for it to do, switched off and
 * saying why. A name that is taken keeps it on, because that is when the way
 * back under another name is worth offering.
 */
function bringBackButton(items: readonly RemovedItem[]): HTMLButtonElement {
  const gone = items.filter(isGone);
  const single = items.length === 1 ? items[0] : undefined;

  let title: string;
  if (single?.state === 'replaced') {
    title = `Bring back ${single.name} under another name`;
  } else if (gone.length === 0) {
    title = `Nothing to bring back${single ? `: ${obstacle(single)}` : ''}`;
  } else {
    title = `Bring back ${nameItems(gone)}`;
  }

  const button = el('button', {
    className: 'btn btn-secondary btn-sm',
    title,
    data: { action: 'bring-back' },
    attrs: { type: 'button', 'aria-label': title },
    children: [icon('undo', 14), el('span', { text: 'Bring back' })]
  });
  button.disabled = gone.length === 0 && single?.state !== 'replaced';
  return button;
}

/** What one removed branch or stash offers. All of it is about its own commit. */
function itemActions(item: RemovedItem): HTMLElement[] {
  // Without the commit there is nothing to branch from and no command to run.
  return item.state === 'collected'
    ? [bringBackButton([item])]
    : [
        bringBackButton([item]),
        actionButton('branch', 'alt_route', 'Create a branch at this commit', { oid: item.oid }),
        actionButton('copy', 'content_copy', 'Copy the equivalent git command')
      ];
}

function buildItemRows(point: ListedRecoveryPoint): HTMLLIElement[] {
  return (point.removed ?? []).map((item, index) =>
    buildRow({
      data: { pointId: point.id, item: String(index) },
      glyph: item.kind === 'stash' ? 'inventory_2' : 'call_split',
      label: itemName(item),
      meta: [shortOid(item.oid), obstacle(item), item.subject],
      actions: itemActions(item)
    })
  );
}

function describeToggle(button: HTMLButtonElement, open: boolean): void {
  const title = open ? 'Hide the list' : 'List each one';
  button.title = title;
  button.setAttribute('aria-label', title);
  button.setAttribute('aria-expanded', String(open));
  button.replaceChildren(icon(open ? 'expand_less' : 'expand_more', 14));
}

/**
 * A point whose operation removed something. No reset is offered here: it
 * would return none of it, and would take newer commits off the branch.
 *
 * One item gets one row. Several get a row for all of them, which opens into
 * one for each, because a branch and a command need a commit of their own.
 */
function buildRemovedRows(
  point: ListedRecoveryPoint,
  removed: readonly RemovedItem[]
): HTMLLIElement[] {
  const [item] = removed;

  if (item === undefined || removed.length === 1) {
    return [
      buildRow({
        data: { pointId: point.id, ...(item === undefined ? {} : { item: '0' }) },
        label: point.label,
        // What the user typed goes last, because a long line loses its end.
        meta:
          item === undefined
            ? [recordedWhen(point), 'nothing to bring back', expiry(point)]
            : [
                recordedWhen(point),
                `${item.kind === 'stash' ? 'stash' : item.name} at ${shortOid(item.oid)}`,
                obstacle(item),
                expiry(point),
                item.kind === 'stash' ? item.name : item.subject
              ],
        actions: [...(item === undefined ? [] : itemActions(item)), forgetButton()]
      })
    ];
  }

  const gone = removed.filter(isGone).length;
  const open = expanded.has(point.id);
  const toggle = actionButton('toggle-items', 'expand_more', 'List each one');
  describeToggle(toggle, open);

  return [
    buildRow({
      data: { pointId: point.id },
      label: point.label,
      meta: [
        recordedWhen(point),
        gone === removed.length ? '' : `${gone} of ${removed.length} left to bring back`,
        expiry(point),
        removed.map(itemName).join(', ')
      ],
      actions: [
        toggle,
        bringBackButton(removed),
        actionButton('copy', 'content_copy', 'Copy the equivalent git commands'),
        forgetButton()
      ]
    }),
    ...(open ? buildItemRows(point) : [])
  ];
}

function buildPointRows(point: ListedRecoveryPoint): HTMLLIElement[] {
  return point.removed === undefined
    ? [buildMovedRow(point)]
    : buildRemovedRows(point, point.removed);
}

function buildReflogRow(entry: ReflogEntry): HTMLLIElement {
  return buildRow({
    data: { selector: entry.selector, oid: entry.oid },
    label: entry.subject === '' ? entry.action : `${entry.action}: ${entry.subject}`,
    meta: [entry.selector, shortOid(entry.oid), entry.timestamp.slice(0, 10)],
    actions: [
      actionButton('reflog-branch', 'alt_route', 'Create a branch at this commit', {
        oid: entry.oid
      }),
      actionButton('reflog-copy', 'content_copy', 'Copy the equivalent git command', {
        oid: entry.oid
      })
    ]
  });
}

function renderList(list: Element, rows: HTMLElement[], emptyMessage: string): void {
  list.replaceChildren(
    rows.length === 0 ? el('li', { className: 'empty-state', text: emptyMessage }) : fragment(rows)
  );
}

/** The compact list in the sidebar: the three most recent points. */
function renderSidebar(): void {
  renderList(
    ui.recoveryList,
    points.slice(0, 3).map((point) =>
      el('li', {
        className: 'stash-item',
        title: `${point.label} — ${formatRelativeTime(Date.parse(point.createdAt))}`,
        children: [icon('restore'), el('span', { className: 'stash-msg', text: point.label })]
      })
    ),
    'No recovery points'
  );
}

export async function refreshRecovery(): Promise<void> {
  try {
    const result = await api.getRecovery();
    points = result.points;
    reflog = result.reflog;

    renderSidebar();

    ui.recoveryRetentionNote.textContent =
      result.retentionDays === 0
        ? 'Recovery points record where every ref stood before a risky operation. They are kept until you remove them.'
        : `Recovery points record where every ref stood before a risky operation. They expire after ${result.retentionDays} days.`;

    setHidden(ui.recoveryOperationWarning, !result.operationInProgress);

    renderList(
      ui.recoveryPointsList,
      points.flatMap(buildPointRows),
      'No recovery points recorded yet'
    );
    renderList(ui.recoveryReflogList, reflog.map(buildReflogRow), 'No reflog entries');
  } catch (error) {
    if (!isStale(error)) {
      logToTerminal(`Could not read recovery points: ${errorMessage(error)}`, 'error');
    }
  }
}

export function openRecoveryBrowser(): void {
  setHidden(ui.recoveryModal, false);
  focusFirst(ui.recoveryModal);
  void refreshRecovery();
}

export function closeRecoveryBrowser(): void {
  setHidden(ui.recoveryModal, true);
}

async function branchFrom(oid: string): Promise<void> {
  if (oid === '') {
    return;
  }

  const name = await promptDialog({
    title: `Branch from ${shortOid(oid)}`,
    label: 'New branch name',
    type: 'text'
  });
  if (name === null || name.trim() === '') {
    return;
  }

  try {
    await api.recoveryBranch(oid, name.trim());
    showToast(`Created ${name.trim()} at ${shortOid(oid)}.`, 'success');
    await refreshAll();
    await refreshRecovery();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not create the branch.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 7000);
    }
  }
}

/** Everything that is about to happen, and everything that is not. */
function bringBackMessage(items: readonly RemovedItem[]): string {
  const gone = items.filter(isGone);
  const left = items.filter((item) => !isGone(item));
  const where = (item: RemovedItem): string => `${itemName(item)} at ${shortOid(item.oid)}`;
  const unchanged = 'The branch you are on and your files stay as they are.';

  const paragraphs: string[] = [];
  const [only] = gone;
  if (only !== undefined && gone.length === 1) {
    paragraphs.push(
      ...(only.kind === 'stash'
        ? [
            `Put the stash "${itemName(only)}" back in the list?`,
            'It goes on top, as stash@{0}. It is not applied, so your files stay as they are.'
          ]
        : [
            `Bring back the branch ${where(only)}?`,
            `It is created again at that commit. ${unchanged}`
          ])
    );
  } else {
    const branches = gone.filter((item) => item.kind === 'branch').length;
    paragraphs.push(
      `Bring back ${nameItems(gone)}?`,
      gone.map(where).join('\n'),
      [
        `${branches === 1 ? 'The branch is' : 'Each branch is'} created again at its commit.`,
        ...(gone.length > branches
          ? ['The stash goes on top of the list, as stash@{0}, and is not applied.']
          : []),
        unchanged
      ].join(' ')
    );
  }

  if (left.length > 0) {
    paragraphs.push(
      `Not included:\n${left.map((item) => `${itemName(item)}, ${obstacle(item)}`).join('\n')}`
    );
  }
  return paragraphs.join('\n\n');
}

function bringBackSummary(results: readonly BringBackResult[]): string {
  const [only] = results;
  if (only !== undefined && results.length === 1) {
    return only.label;
  }

  const restored = results.filter((result) => result.outcome === 'restored');
  const left = results.filter((result) => result.outcome !== 'restored');
  return [`Brought back ${nameItems(restored)}.`, ...left.map((result) => result.label)].join(' ');
}

/** The name is taken, and a branch is never overwritten to bring another back. */
async function offerAnotherName(item: RemovedItem): Promise<void> {
  const { confirmed } = await confirmDialog(
    `There is already a branch named ${item.name}, at ${shortOid(item.currentOid ?? '')}. It stays as it is.\n\nTo get the deleted one back, create a branch at ${shortOid(item.oid)} under another name.`,
    { title: `${item.name} already exists`, confirmLabel: 'Choose a name' }
  );
  if (confirmed) {
    await branchFrom(item.oid);
  }
}

async function bringBack(
  point: ListedRecoveryPoint,
  items: readonly RemovedItem[],
  button: HTMLElement
): Promise<void> {
  const gone = items.filter(isGone);
  if (gone.length === 0) {
    const [taken] = items;
    if (taken?.state === 'replaced') {
      await offerAnotherName(taken);
    }
    return;
  }

  const { confirmed } = await confirmDialog(bringBackMessage(items), {
    title: `Bring back ${nameItems(gone)}`,
    confirmLabel: 'Bring back'
  });
  if (!confirmed) {
    return;
  }

  // Busy until the list is drawn again, so it cannot be asked for twice.
  await withButtonBusy(button, async () => {
    try {
      // Exactly what the dialog listed, by name, whatever else the point holds.
      const { results } = await api.bringBack(point.id, {
        branches: gone.filter((item) => item.kind === 'branch').map((item) => item.name),
        stash: gone.some((item) => item.kind === 'stash')
      });
      const complete = results.every((result) => result.outcome === 'restored');
      showToast(bringBackSummary(results), complete ? 'success' : 'warn', complete ? 4000 : 9000);
      await refreshAll();
    } catch (error) {
      if (!isStale(error)) {
        const text = errorMessage(error, 'Could not bring it back.');
        logToTerminal(text, 'error');
        showToast(text, 'error', 9000);
      }
      // The row is out of date if the name was taken since it was drawn.
      await refreshRecovery();
    }
  });
}

/** Lists a point's items under it, or puts them away again. */
function toggleItems(point: ListedRecoveryPoint, button: HTMLButtonElement): void {
  const open = !expanded.has(point.id);
  const header = button.closest('.recovery-item');

  if (open) {
    expanded.add(point.id);
    header?.after(...buildItemRows(point));
  } else {
    expanded.delete(point.id);
    for (const row of ui.recoveryPointsList.querySelectorAll<HTMLElement>('[data-item]')) {
      if (row.dataset['pointId'] === point.id) {
        row.remove();
      }
    }
  }

  // The same button throughout, so the keyboard keeps its place.
  describeToggle(button, open);
}

async function restorePoint(point: ListedRecoveryPoint): Promise<void> {
  const target = point.headRef ?? 'HEAD';
  const oid = point.refs[target] ?? point.refs['HEAD'] ?? '';

  const { confirmed } = await confirmDialog(
    `Reset ${shortRef(target)} back to ${shortOid(oid)}?\n\nThis is a hard reset: anything committed since "${point.label}" goes with it. A new recovery point is recorded first.`,
    { title: 'Restore ref', confirmLabel: 'Restore', danger: true }
  );
  if (!confirmed) {
    return;
  }

  try {
    const result = await api.recoveryRestore(point.id, target);
    showToast(`Restored ${shortRef(target)} to ${result.shortOid}.`, 'success');
    await refreshAll();
    await refreshRecovery();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not restore the ref.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 8000);
    }
  }
}

/**
 * A name every shell reads as the one word it is.
 *
 * Branch names come from the repository, and Git allows `;`, `&` and `$(…)` in
 * them. No quoting means the same to PowerShell, cmd and bash, so a name that
 * would need any is swapped for a plain one instead.
 */
const PLAIN_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}._/+-]*$/u;

function branchCommand(oid: string, name = ''): string {
  return `git branch ${PLAIN_NAME.test(name) ? name : `recovered-${shortOid(oid)}`} ${oid}`;
}

/** The command that does what this row's "Bring back" does. */
function itemCommand(item: RemovedItem): string {
  if (item.kind === 'stash') {
    return `git stash store -m "Recovered stash ${shortOid(item.oid)}" ${item.oid}`;
  }
  return branchCommand(item.oid, isGone(item) ? item.name : '');
}

/**
 * Puts the command on the clipboard.
 *
 * The command is the escape hatch: whatever this UI cannot do, a terminal can,
 * and the object name is the only hard part to retype.
 */
async function copyCommand(command: string): Promise<void> {
  if (command === '') {
    return;
  }

  try {
    await navigator.clipboard.writeText(command);
    showToast('Command copied.', 'success');
    logToTerminal(command, 'info');
  } catch {
    // A clipboard a browser refused is not worth an error dialog; showing the
    // command is the point, and the log has it.
    logToTerminal(command, 'info');
    showToast('Clipboard unavailable — the command is in the Terminal Log.', 'info', 6000);
  }
}

/**
 * What removing a point does to the commits it has been keeping.
 *
 * Someone may be removing it to be rid of them. So it says when another point
 * keeps the same commit, as with a branch that was deleted, brought back and
 * deleted again.
 */
function forgetMessage(point: ListedRecoveryPoint): string {
  // What the row is about. The branch that was checked out during a deletion is
  // on record too, but it is not what anyone wants gone.
  const own = new Set(point.removed?.map((item) => item.oid) ?? Object.values(point.refs));
  const sharing = points.filter(
    (other) =>
      other !== point &&
      [...Object.values(other.refs), other.stashRef ?? ''].some((oid) => own.has(oid))
  ).length;

  const paragraphs = [
    `Remove "${point.label}" from the recovery journal?`,
    'Safety Net then stops keeping the commits it names, and Git can delete them in a later clean-up. After that they cannot be brought back. Commits that a branch, a tag, a stash or another recovery point still uses stay.'
  ];
  if (sharing > 0) {
    paragraphs.push(
      [
        sharing === 1 ? 'Another recovery point keeps' : `${sharing} other recovery points keep`,
        own.size === 1 ? 'the same commit.' : 'some of the same commits.'
      ].join(' ')
    );
  }
  return paragraphs.join('\n\n');
}

async function forgetPoint(point: ListedRecoveryPoint): Promise<void> {
  const { confirmed } = await confirmDialog(forgetMessage(point), {
    title: 'Forget recovery point',
    confirmLabel: 'Forget',
    danger: true
  });
  if (!confirmed) {
    return;
  }

  try {
    await api.forgetRecoveryPoint(point.id);
    await refreshRecovery();
  } catch (error) {
    if (!isStale(error)) {
      const text = errorMessage(error, 'Could not remove the point.');
      logToTerminal(text, 'error');
      showToast(text, 'error', 9000);
    }
  }
}

/** What a button is about: its own row's item, or all of them on a point's row. */
function itemsOf(point: ListedRecoveryPoint, row: HTMLElement): readonly RemovedItem[] {
  const removed = point.removed ?? [];
  const index = row.dataset['item'];
  return index === undefined ? removed : removed.filter((_, position) => String(position) === index);
}

/** Dispatches a click inside either list. */
export function handleRecoveryAction(target: HTMLElement): void {
  const action = target.dataset['action'];
  const oid = target.dataset['oid'] ?? '';
  const row = target.closest<HTMLElement>('[data-point-id]');
  const point = points.find((candidate) => candidate.id === row?.dataset['pointId']);
  const items = point !== undefined && row !== null ? itemsOf(point, row) : [];

  switch (action) {
    case 'branch':
    case 'reflog-branch':
      void branchFrom(oid);
      return;
    case 'copy':
    case 'reflog-copy':
      void copyCommand(
        oid === ''
          ? items
              .filter((item) => item.state !== 'collected')
              .map(itemCommand)
              .join('\n')
          : branchCommand(oid)
      );
      return;
    case 'bring-back':
      if (point) {
        void bringBack(point, items, target);
      }
      return;
    case 'toggle-items':
      if (point) {
        toggleItems(point, target as HTMLButtonElement);
      }
      return;
    case 'restore':
      if (point) {
        void restorePoint(point);
      }
      return;
    case 'forget':
      if (point) {
        void forgetPoint(point);
      }
  }
}
