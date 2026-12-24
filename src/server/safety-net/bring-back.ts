// The way back for what an operation removed rather than moved.
//
// A merge, a rebase or a reset moves the branch you are on, so the way back is
// to move that branch again. Deleting a branch or dropping a stash moves
// nothing: something is gone, and the current branch is where it always was.
// Resetting it returns nothing, and takes any newer commits off it.
//
// So these get a way back of their own, and it only ever adds. A branch is
// created again at the commit it had, a stash goes back into the list, and
// HEAD, the index and the files are left alone. That is also why bringing
// something back records no recovery point: it leaves nothing to undo.
//
// Removing a remote and pruning one are the same kind of loss, and what it
// takes to add a remote again is in removed-remote.ts. For the rest, a reset is
// no help and neither is anything here, because another part of the app has the
// way back. Those only get told which.
import { commitish, refArg } from '../git/args';
import { withoutSignIn } from '../git/remote';
import { readRemoteConfig } from '../git/remotes';
import type { RemoteConfig } from '../git/remotes';
import { GitError, runGitCommand, tryGitCommand } from '../git/run';
import { forgetRecoveryPoint } from './recovery';
import { readTrashIndex, repoTrashDir, TRASH_TTL_MS } from './trash';
import type { TrashEntry } from './trash';
import type {
  BringBackResult,
  ListedRecoveryPoint,
  RecordedRemote,
  RecoveryOperation,
  RecoveryPoint,
  RemovedItem,
  WayBack
} from '../../shared/recovery-types';

export const HEADS = 'refs/heads/';
export const REMOTES = 'refs/remotes/';

/** Field separator. A subject is one line, so a newline ends a record. */
const FIELD = '\x1f';

const OBJECT_NAME = /^[0-9a-f]{40,64}$/i;

/** Operations that remove branches or stashes and leave the current branch alone. */
const REMOVING_OPERATIONS: ReadonlySet<RecoveryOperation> = new Set<RecoveryOperation>([
  'branch-delete',
  'stash-drop',
  'worktree-remove',
  'remote-remove',
  'remote-prune'
]);

/** Whether the way back is to bring something back, not to reset the branch. */
export function removesRefs(operation: RecoveryOperation): boolean {
  return REMOVING_OPERATIONS.has(operation);
}

/**
 * Whether resetting the current branch to where it was undoes the operation.
 *
 * Emptying a submodule and discarding changes move no ref at all, so for them
 * it returns nothing either.
 */
export function undoneByReset(operation: RecoveryOperation): boolean {
  return (
    !removesRefs(operation) && operation !== 'submodule-deinit' && operation !== 'discard-all'
  );
}

/** One branch or stash as the journal holds it. */
export type RecordedItem = Pick<RemovedItem, 'kind' | 'name' | 'remoteBranch' | 'oid'>;

/**
 * The remote whose branches a point recorded. Null for any other operation.
 *
 * Points used to name a pruned remote in their label alone, as in "Pruned 3
 * stale ref(s) from origin".
 */
function remoteOf(point: RecoveryPoint): string | null {
  return point.operation === 'remote-prune' || point.operation === 'remote-remove'
    ? (point.remote?.name ?? / from (\S+)$/.exec(point.label)?.[1] ?? '')
    : null;
}

/**
 * The branches and the stash a point recorded as being at risk.
 *
 * Read from what every point has always held, so a point an earlier version
 * wrote gets the same way back. `refs` also names the branch that was checked
 * out, which git refuses to delete, so that one is never among them.
 */
export function recordedItems(point: RecoveryPoint): RecordedItem[] {
  const items: RecordedItem[] = [];
  const remote = remoteOf(point);

  if (point.stashRef !== undefined) {
    items.push({ kind: 'stash', name: '', oid: point.stashRef });
  }

  for (const [ref, oid] of Object.entries(point.refs)) {
    if (ref === 'HEAD' || ref === point.headRef) {
      continue;
    }
    if (ref.startsWith(HEADS)) {
      items.push({ kind: 'branch', name: ref.slice(HEADS.length), oid });
    } else if (remote !== null) {
      // Earlier versions wrote a pruned branch down as `origin/topic`.
      const remoteBranch = ref.replace(/^refs\/(?:remotes\/)?/, '');
      const name = remoteBranch.startsWith(`${remote}/`)
        ? remoteBranch.slice(remote.length + 1)
        : remoteBranch;
      items.push({ kind: 'branch', name, remoteBranch, oid });
    }
  }

  return items.filter((item) => OBJECT_NAME.test(item.oid));
}

/** What a ref is at. */
export interface RefTarget {
  /** The commit, also where the ref names a tag of one. */
  oid: string;
  /** The ref it only stands for, as `origin/HEAD` does. Empty for any other. */
  symref: string;
}

/**
 * Every ref under these prefixes, or every ref there is, by its full name.
 *
 * One process however many there are. Null when git could not be asked, which
 * is not the same as there being none.
 */
export async function readRefs(
  repoPath: string,
  ...prefixes: string[]
): Promise<Map<string, RefTarget> | null> {
  const result = await tryGitCommand(repoPath, [
    'for-each-ref',
    `--format=${['%(refname)', '%(objectname)', '%(*objectname)', '%(symref)'].join(FIELD)}`,
    ...prefixes
  ]);
  if (result === null) {
    return null;
  }

  const refs = new Map<string, RefTarget>();
  for (const line of result.stdout.split('\n')) {
    const [ref = '', oid = '', peeled = '', symref = ''] = line.trim().split(FIELD);
    if (ref !== '') {
      refs.set(ref, { oid: peeled || oid, symref });
    }
  }
  return refs;
}

/** What the repository holds now, for as much of it as the points ask about. */
interface Present {
  /** Branches and remote-tracking branches, by full name. */
  refs: ReadonlyMap<string, RefTarget>;
  /** Every commit in the stash list. */
  stashes: ReadonlySet<string>;
  /** Subject of each recorded commit git still has. Null when it could not say. */
  subjects: ReadonlyMap<string, string> | null;
}

/**
 * The subject of each of these commits, leaving out the ones git no longer has.
 *
 * One process however many there are. Null means git could not be asked, which
 * is not the same as every commit being gone.
 */
export async function readSubjects(
  repoPath: string,
  oids: readonly string[]
): Promise<Map<string, string> | null> {
  try {
    const { stdout } = await runGitCommand(
      repoPath,
      // rev-list rather than log: log.showSignature would have every listing
      // run gpg, and mix what it says in with the answer.
      ['rev-list', '--no-walk=unsorted', '--ignore-missing', `--format=%H${FIELD}%s`, '--stdin'],
      null,
      {
        input: `${[...new Set(oids)].join('\n')}\n`,
        // In a partial clone git would otherwise go to the remote for a commit
        // that has been cleaned up, and this runs on every refresh.
        envOverrides: { GIT_NO_LAZY_FETCH: '1' }
      }
    );

    const subjects = new Map<string, string>();
    for (const line of stdout.split('\n')) {
      // rev-list also prints a "commit <oid>" line for each; it has no separator.
      const separator = line.indexOf(FIELD);
      if (separator !== -1) {
        subjects.set(line.slice(0, separator), line.slice(separator + 1).trim());
      }
    }
    return subjects;
  } catch {
    return null;
  }
}

/** Fails when there is no stash at all, which is the normal empty state. */
async function readStashes(repoPath: string): Promise<Set<string>> {
  const result = await tryGitCommand(repoPath, ['stash', 'list', '--format=%H']);
  return new Set(
    (result?.stdout ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  );
}

function describeItem(item: RecordedItem, now: Present): RemovedItem {
  const subject = now.subjects?.get(item.oid);
  // Only a commit git was asked for and did not have counts as collected.
  const missing = now.subjects !== null && subject === undefined ? 'collected' : 'gone';

  if (item.kind === 'stash') {
    return {
      ...item,
      name: subject ?? '',
      subject: '',
      state: now.stashes.has(item.oid) ? 'present' : missing
    };
  }

  const currentOid = now.refs.get(`${HEADS}${item.name}`)?.oid;
  const isBack =
    currentOid === item.oid ||
    // A remote's branch can come back by itself, with a fetch.
    (item.remoteBranch !== undefined &&
      now.refs.get(`${REMOTES}${item.remoteBranch}`)?.oid === item.oid);

  if (isBack) {
    return { ...item, subject: subject ?? '', state: 'present' };
  }
  return currentOid === undefined
    ? { ...item, subject: subject ?? '', state: missing }
    : { ...item, subject: subject ?? '', state: 'replaced', currentOid };
}

/**
 * Where a removed remote stands, going by the settings the repository has now.
 *
 * Anything set under the name takes it, because git refuses to add a remote
 * over that.
 */
export function remoteStateOf(
  config: RemoteConfig,
  remote: RecordedRemote
): NonNullable<ListedRecoveryPoint['remoteState']> {
  const section = `remote.${remote.name}.`;
  const isTaken = [...config.keys()].some(
    // A name can have dots in it, and a setting cannot.
    (key) => key.startsWith(section) && !key.slice(section.length).includes('.')
  );
  if (!isTaken) {
    return 'gone';
  }

  const url = config.get(`${section}url`)?.[0] ?? '';
  return withoutSignIn(url) === remote.settings?.['url']?.[0] ? 'present' : 'replaced';
}

/**
 * The place that has the way back, for a point that has none of its own here.
 *
 * `copies` is what Recently Discarded holds. It keeps a file for a day, so a
 * point from last week has nothing left there, whatever was discarded since.
 */
function wayBackOf(point: RecoveryPoint, copies: readonly TrashEntry[]): WayBack | undefined {
  switch (point.operation) {
    case 'submodule-deinit':
      return 'submodules';
    case 'discard-all': {
      const discardedAt = Date.parse(point.createdAt);
      return Date.now() - discardedAt < TRASH_TTL_MS &&
        copies.some(({ savedAt }) => savedAt >= discardedAt)
        ? 'recently-discarded'
        : 'none';
    }
    case 'remote-remove':
      // Earlier versions did not write the address down.
      return point.remote?.settings?.['url'] === undefined ? 'remotes' : undefined;
    default:
      return undefined;
  }
}

/**
 * The points, with what each one removed and where that stands now, or with
 * the place to look when the way back is not here.
 *
 * Costs nothing for a journal with no such point in it, and otherwise at most
 * four git calls for the whole list.
 */
export async function describeRemoved(
  repoPath: string,
  points: readonly RecoveryPoint[]
): Promise<ListedRecoveryPoint[]> {
  const recorded = new Map(
    points
      .filter((point) => removesRefs(point.operation))
      .map((point) => [point, recordedItems(point)])
  );
  const items = [...recorded.values()].flat();
  const hasAny = (kind: RecordedItem['kind']): boolean => items.some((item) => item.kind === kind);
  const hasRemoteBranch = items.some((item) => item.remoteBranch !== undefined);
  const hasRemote = points.some((point) => point.remote?.settings !== undefined);

  const [refs, stashes, subjects, remotes] = await Promise.all([
    hasAny('branch') ? readRefs(repoPath, HEADS, ...(hasRemoteBranch ? [REMOTES] : [])) : null,
    hasAny('stash') ? readStashes(repoPath) : new Set<string>(),
    items.length > 0 ? readSubjects(repoPath, items.map((item) => item.oid)) : null,
    hasRemote ? readRemoteConfig(repoPath, { local: true }) : null
  ]);
  const now: Present = { refs: refs ?? new Map(), stashes, subjects };
  const copies = points.some((point) => point.operation === 'discard-all')
    ? readTrashIndex(repoTrashDir(repoPath))
    : [];

  return points.map((point) => {
    const listed: ListedRecoveryPoint = { ...point };

    const removed = recorded.get(point)?.map((item) => describeItem(item, now));
    if (removed !== undefined) {
      // Removing a worktree keeps its branch unless the purge was told to
      // delete it, and only the branch being gone tells the two apart. One that
      // is still there was never removed, so it is not offered back.
      listed.removed =
        point.operation === 'worktree-remove'
          ? removed.filter(
              (item) =>
                item.kind === 'stash' || item.state === 'gone' || item.state === 'collected'
            )
          : removed;
    }

    const wayBack = wayBackOf(point, copies);
    if (wayBack !== undefined) {
      listed.wayBack = wayBack;
    } else if (point.remote?.settings !== undefined && remotes !== null) {
      listed.remoteState = remoteStateOf(remotes, point.remote);
    }
    return listed;
  });
}

/** What git said when it refused, which is on stderr rather than in the message. */
export function reason(error: unknown): string {
  if (error instanceof GitError) {
    return error.displayMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

async function recreateBranch(
  repoPath: string,
  { remoteBranch, ...item }: RecordedItem
): Promise<BringBackResult> {
  const { name, oid } = item;
  const short = oid.substring(0, 8);

  try {
    // `git branch` refuses a name that is taken, so a branch made since the
    // deletion is safe here, even one made a moment ago.
    await runGitCommand(repoPath, ['branch', refArg(name, 'Branch name'), commitish(oid)]);
    return {
      ...item,
      outcome: 'restored',
      label:
        remoteBranch === undefined
          ? `Brought back ${name} at ${short}.`
          : `Brought back ${remoteBranch} at ${short}, as the local branch ${name}.`
    };
  } catch (error) {
    // Why is worked out afterwards, from the repository rather than from the
    // wording of a message that git translates.
    const existing = await tryGitCommand(repoPath, [
      'rev-parse',
      '--verify',
      '--quiet',
      `${HEADS}${name}`
    ]);
    const currentOid = existing?.stdout.trim();

    if (currentOid === oid) {
      return {
        ...item,
        outcome: 'present',
        label: `${name} already exists at ${short}, so there is nothing to bring back.`
      };
    }
    if (currentOid) {
      return {
        ...item,
        outcome: 'replaced',
        label: `${name} already exists at ${currentOid.substring(0, 8)}, so it was left as it is. To get ${remoteBranch ?? 'the deleted one'} back, create a branch at ${short} under another name.`
      };
    }
    if ((await readSubjects(repoPath, [oid]))?.has(oid) === false) {
      return {
        ...item,
        outcome: 'collected',
        label: `Commit ${short} is no longer in this repository, so ${remoteBranch ?? name} cannot be brought back. Git may have collected it.`
      };
    }
    return {
      ...item,
      outcome: 'failed',
      label: `${remoteBranch ?? name} could not be brought back: ${reason(error)}`
    };
  }
}

async function putStashBack(repoPath: string, recorded: RecordedItem): Promise<BringBackResult> {
  const { oid } = recorded;
  const subjects = await readSubjects(repoPath, [oid]);
  const message = subjects?.get(oid) ?? '';
  const item: RecordedItem = { ...recorded, name: message };

  // `git stash store` would list a second copy of a stash that is already there.
  if ((await readStashes(repoPath)).has(oid)) {
    return {
      ...item,
      outcome: 'present',
      label: 'That stash is already in the list, so there is nothing to bring back.'
    };
  }
  if (subjects?.has(oid) === false) {
    return {
      ...item,
      outcome: 'collected',
      label: `Commit ${oid.substring(0, 8)} is no longer in this repository, so the stash cannot be brought back. Git may have collected it.`
    };
  }

  try {
    // Its own message, so `git stash list` reads as it did before the drop.
    await runGitCommand(repoPath, [
      'stash',
      'store',
      '-m',
      message || 'Brought back by Multi-Git',
      commitish(oid)
    ]);
    return {
      ...item,
      outcome: 'restored',
      label: `Put ${message ? `"${message}"` : 'the stash'} back in the stash list, as stash@{0}.`
    };
  } catch (error) {
    return {
      ...item,
      outcome: 'failed',
      label: `The stash could not be brought back: ${reason(error)}`
    };
  }
}

/**
 * Brings each of these back, and says what became of every one.
 *
 * One branch that cannot return must not stop the others, so a refusal is a
 * result here and not an exception. The caller holds the repository lock.
 */
export async function bringBack(
  repoPath: string,
  items: readonly RecordedItem[]
): Promise<BringBackResult[]> {
  const results: BringBackResult[] = [];

  for (const item of items) {
    results.push(
      item.kind === 'stash'
        ? await putStashBack(repoPath, item)
        : await recreateBranch(repoPath, item)
    );
  }

  return results;
}

/**
 * Takes back the record of a deletion that git refused, or the forced one that
 * often follows would leave a second row that says the same.
 *
 * Only once it is certain that every branch is still there, at the commit on
 * record. Git can also fail after a branch has gone, and then the record is the
 * way back to it.
 */
export async function forgetRefusedDeletion(
  repoPath: string,
  point: RecoveryPoint | null,
  branches: readonly string[]
): Promise<void> {
  if (point === null) {
    return;
  }

  const refs = await readRefs(repoPath, HEADS);
  const isUntouched = branches.every((name) => {
    const recorded = point.refs[`${HEADS}${name}`];
    return recorded !== undefined && refs?.get(`${HEADS}${name}`)?.oid === recorded;
  });

  if (isUntouched) {
    // A row too many is no reason to hide why git refused.
    await forgetRecoveryPoint(repoPath, point.id).catch(() => false);
  }
}
