// A fetch that leaves a way back to the branches it removes.
//
// `git fetch --prune` drops the remote-tracking branches whose branch is gone on
// the server. For a branch that nobody here had checked out, that was the only
// trace of it, because its reflog goes too.
//
// Which ones will go is not known beforehand without asking the server a second
// time. So the list of them is read before and after, and that decides. It is
// read after a fetch that failed or was cancelled as well, because git prunes
// first and downloads after that.
//
// Afterwards can be too late for the commits, though. A fetch ends with git's own
// clean-up, when one is due, and that takes anything older than two weeks which
// nothing uses any more, such as what the same fetch has just pruned. So the
// clean-up waits until the recovery point holds on to them.
import { canonicalRepoKey } from '../config/repo-identity';
import { withLock } from '../git/lock';
import { readRemoteConfig } from '../git/remotes';
import type { RemoteConfig } from '../git/remotes';
import { GitError, runGitCommand } from '../git/run';
import { reportServerProblem } from '../logs';
import { readRefs, reason, REMOTES } from './bring-back';
import type { RefTarget } from './bring-back';
import { captureCheckpoint } from './checkpoints';
import { withLostWork } from './lost-work';
import { listRecoveryPoints } from './recovery';
import { fetchesInto } from './removed-remote';
import { parseGitBoolean } from '../../shared/git-config';

/** Where a fetch puts branches, whether it prunes, and what git does at the end. */
const SETTINGS =
  '^(remote\\..*\\.(fetch|prune)|fetch\\.prune|maintenance\\.auto(detach)?|gc\\.autodetach)$';

const REFSPEC_KEY = /^remote\.(.+)\.fetch$/s;

/** Also reaches the commands that a pull and a fetch of several remotes start. */
const CLEAN_UP_LATER: readonly string[] = ['-c', 'maintenance.auto=false'];

/** The exit code for an option that this version of git does not have. */
const UNKNOWN_OPTION = 129;

export interface PruningFetchOptions {
  /** Whether the command says `--prune`. The settings can ask for it as well. */
  prune: boolean;
  /** Ends the clean-up. What was removed is recorded all the same. */
  signal?: AbortSignal;
}

type Refs = ReadonlyMap<string, RefTarget>;

/** A setting as git reads it: the last one wins. Undefined when there is none. */
function flag(config: RemoteConfig, key: string): boolean | undefined {
  const value = config.get(key)?.at(-1);
  return value === undefined ? undefined : parseGitBoolean(value) === true;
}

function prunesBySetting(config: RemoteConfig): boolean {
  return [...config.keys()].some((key) => key.endsWith('.prune') && flag(config, key) === true);
}

/** The remote that a fetch puts this ref there for. */
function remoteOf(config: RemoteConfig, ref: string): string | undefined {
  for (const [key, refspecs] of config) {
    const name = REFSPEC_KEY.exec(key)?.[1];
    if (name !== undefined && refspecs.some((refspec) => fetchesInto(refspec ?? '', ref))) {
      return name;
    }
  }
  return undefined;
}

/** The commits to look for a branch's changes in, the likeliest first. */
function whereToLook(before: Refs, after: Refs): string[] {
  const branches = [...after].map(([ref, { oid, symref }]) => ({
    oid,
    // `origin/HEAD` stands for the default branch, where most of them end up.
    isDefault: symref !== '',
    // Merged and deleted since the last fetch, so where it went has moved too.
    hasMoved: before.get(ref)?.oid !== oid
  }));

  return [
    ...branches.filter(({ isDefault }) => isDefault),
    ...branches.filter(({ hasMoved }) => hasMoved),
    ...branches
  ].map(({ oid }) => oid);
}

/** The title of the row. The side panel shows only the start, so the name comes early. */
function describe(remote: string, refs: readonly string[]): string {
  const [only = ''] = refs;
  return refs.length === 1
    ? `Fetch removed ${only.slice(REMOTES.length)}, which is gone on the server`
    : `Fetch removed ${refs.length} branches of ${remote} that are gone on the server`;
}

/** Records the branches that are gone since `before`, as far as they are a loss. */
async function recordRemoved(
  repoPath: string,
  config: RemoteConfig,
  before: Refs,
  startedAt: number
): Promise<void> {
  const after = await readRefs(repoPath, REMOTES);
  if (after === null) {
    return;
  }

  const missing = [...before].filter(([ref, { symref }]) => symref === '' && !after.has(ref));
  if (missing.length === 0) {
    return;
  }

  // Two fetches at once both see the same branch go, and so does one that runs
  // while the remote is removed or pruned by hand. Whoever comes first records it.
  await withLock(`pruned ${canonicalRepoKey(repoPath)}`, async () => {
    const recorded = (await listRecoveryPoints(repoPath, { skipExpiry: true })).filter(
      (point) => Date.parse(point.createdAt) >= startedAt
    );
    const gone = missing
      .map(([ref, { oid }]) => [ref, oid] as const)
      .filter(([ref, oid]) => !recorded.some((point) => point.refs[ref] === oid));
    if (gone.length === 0) {
      return;
    }

    const lost = await withLostWork(
      repoPath,
      Object.fromEntries(gone),
      whereToLook(before, after)
    );
    const byRemote = new Map<string, Record<string, string>>();
    for (const [ref, oid] of Object.entries(lost)) {
      const name = remoteOf(config, ref);
      if (name !== undefined) {
        const knownRefs = byRemote.get(name) ?? {};
        knownRefs[ref] = oid;
        byRemote.set(name, knownRefs);
      }
    }

    for (const [name, knownRefs] of byRemote) {
      await captureCheckpoint(repoPath, describe(name, Object.keys(knownRefs)), {
        operation: 'remote-prune',
        remote: { name },
        knownRefs
      });
    }
  });
}

/** Whether `maintenance run` knows `--detach`, which it does since git 2.47. */
let canDetach = true;

/** What a fetch does at its end by itself: a clean-up, if git thinks one is due. */
async function cleanUp(
  repoPath: string,
  config: RemoteConfig,
  signal: AbortSignal | undefined
): Promise<void> {
  if (flag(config, 'maintenance.auto') === false) {
    return;
  }

  const inBackground =
    (flag(config, 'maintenance.autodetach') ?? flag(config, 'gc.autodetach')) !== false;
  const run = (detach: boolean): Promise<unknown> =>
    runGitCommand(
      repoPath,
      ['maintenance', 'run', '--auto', '--quiet', ...(detach ? ['--detach'] : [])],
      null,
      { signal }
    );

  try {
    await run(inBackground && canDetach);
  } catch (error) {
    // A clean-up that did not work is not a fetch that did not. Git sees it that
    // way too, and tries again after the next one.
    if (canDetach && error instanceof GitError && error.exitCode === UNKNOWN_OPTION) {
      canDetach = false;
      await run(false).catch(() => undefined);
    }
  }
}

/**
 * Runs a fetch, or anything that contains one, and records the branches it
 * removed whose work is nowhere else.
 *
 * `fetch` gets options for git that go in front of the subcommand. What it returns
 * or throws is passed on, and nothing that goes wrong around it is an error.
 *
 * That costs two reads before the fetch, side by side, and one after it. A command
 * that does not prune, such as most pulls, only has the first two.
 */
export async function fetchWithWayBack<T>(
  repoPath: string,
  { prune, signal }: PruningFetchOptions,
  fetch: (gitOptions: readonly string[]) => Promise<T>
): Promise<T> {
  const startedAt = Date.now();
  const [config, before] = await Promise.all([
    readRemoteConfig(repoPath, { pattern: SETTINGS }),
    readRefs(repoPath, REMOTES)
  ]);
  if (before === null || !(prune || prunesBySetting(config))) {
    return fetch([]);
  }

  let result: T;
  try {
    result = await fetch(CLEAN_UP_LATER);
  } finally {
    await recordRemoved(repoPath, config, before, startedAt).catch((error: unknown) =>
      reportServerProblem(`Safety Net could not check which branches a fetch removed: ${reason(error)}`)
    );
  }

  await cleanUp(repoPath, config, signal);
  return result;
}
