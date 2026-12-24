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
import { commitish, refArg } from '../git/args';
import { GitError, runGitCommand, tryGitCommand } from '../git/run';
import type {
  BringBackResult,
  ListedRecoveryPoint,
  RecoveryOperation,
  RecoveryPoint,
  RemovedItem
} from '../../shared/recovery-types';

const HEADS = 'refs/heads/';

/** Field separator. A subject is one line, so a newline ends a record. */
const FIELD = '\x1f';

const OBJECT_NAME = /^[0-9a-f]{40,64}$/i;

/** Operations that remove branches or stashes and leave the current branch alone. */
const REMOVING_OPERATIONS: ReadonlySet<RecoveryOperation> = new Set<RecoveryOperation>([
  'branch-delete',
  'stash-drop',
  'worktree-remove'
]);

/** Whether the way back is to bring something back, not to reset the branch. */
export function removesRefs(operation: RecoveryOperation): boolean {
  return REMOVING_OPERATIONS.has(operation);
}

/** One branch or stash as the journal holds it. */
export type RecordedItem = Pick<RemovedItem, 'kind' | 'name' | 'oid'>;

/**
 * The branches and the stash a point recorded as being at risk.
 *
 * Read from what every point has always held, so a point an earlier version
 * wrote gets the same way back. `refs` also names the branch that was checked
 * out, which git refuses to delete, so that one is never among them.
 */
export function recordedItems(point: RecoveryPoint): RecordedItem[] {
  const items: RecordedItem[] = [];

  if (point.stashRef !== undefined) {
    items.push({ kind: 'stash', name: '', oid: point.stashRef });
  }

  for (const [ref, oid] of Object.entries(point.refs)) {
    if (ref.startsWith(HEADS) && ref !== point.headRef) {
      items.push({ kind: 'branch', name: ref.slice(HEADS.length), oid });
    }
  }

  return items.filter((item) => OBJECT_NAME.test(item.oid));
}

/** What the repository holds now, for as much of it as the points ask about. */
interface Present {
  /** Branch name to the commit it points at. */
  branches: ReadonlyMap<string, string>;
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
async function readSubjects(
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

async function readBranches(repoPath: string): Promise<Map<string, string>> {
  const result = await tryGitCommand(repoPath, [
    'for-each-ref',
    'refs/heads',
    `--format=%(refname)${FIELD}%(objectname)`
  ]);

  const branches = new Map<string, string>();
  for (const line of (result?.stdout ?? '').split('\n')) {
    const [ref, oid] = line.trim().split(FIELD);
    if (ref && oid) {
      branches.set(ref.slice(HEADS.length), oid);
    }
  }
  return branches;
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

  const currentOid = now.branches.get(item.name);
  if (currentOid === undefined) {
    return { ...item, subject: subject ?? '', state: missing };
  }
  return currentOid === item.oid
    ? { ...item, subject: subject ?? '', state: 'present' }
    : { ...item, subject: subject ?? '', state: 'replaced', currentOid };
}

/**
 * The points, with what each one removed and where that stands now.
 *
 * Costs nothing for a journal with no such point in it, and otherwise at most
 * three git calls for the whole list.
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

  const [branches, stashes, subjects] = await Promise.all([
    hasAny('branch') ? readBranches(repoPath) : new Map<string, string>(),
    hasAny('stash') ? readStashes(repoPath) : new Set<string>(),
    items.length > 0 ? readSubjects(repoPath, items.map((item) => item.oid)) : null
  ]);

  return points.map((point) => {
    const own = recorded.get(point);
    if (own === undefined) {
      return point;
    }

    const removed = own.map((item) => describeItem(item, { branches, stashes, subjects }));
    return {
      ...point,
      // Removing a worktree keeps its branch unless the purge was told to
      // delete it, and only the branch being gone tells the two apart. One that
      // is still there was never removed, so it is not offered back.
      removed:
        point.operation === 'worktree-remove'
          ? removed.filter(
              (item) =>
                item.kind === 'stash' || item.state === 'gone' || item.state === 'collected'
            )
          : removed
    };
  });
}

/** What git said when it refused, which is on stderr rather than in the message. */
export function reason(error: unknown): string {
  if (error instanceof GitError) {
    return error.displayMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

async function recreateBranch(repoPath: string, item: RecordedItem): Promise<BringBackResult> {
  const { name, oid } = item;
  const short = oid.substring(0, 8);

  try {
    // `git branch` refuses a name that is taken, so a branch made since the
    // deletion is safe here, even one made a moment ago.
    await runGitCommand(repoPath, ['branch', refArg(name, 'Branch name'), commitish(oid)]);
    return { ...item, outcome: 'restored', label: `Brought back ${name} at ${short}.` };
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
        label: `${name} already exists at ${currentOid.substring(0, 8)}, so it was left as it is. To get the deleted one back, create a branch at ${short} under another name.`
      };
    }
    if ((await readSubjects(repoPath, [oid]))?.has(oid) === false) {
      return {
        ...item,
        outcome: 'collected',
        label: `Commit ${short} is no longer in this repository, so ${name} cannot be brought back. Git may have collected it.`
      };
    }
    return {
      ...item,
      outcome: 'failed',
      label: `${name} could not be brought back: ${reason(error)}`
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
