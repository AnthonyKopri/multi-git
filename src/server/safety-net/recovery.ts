// The durable half of Safety Net.
//
// checkpoints.ts keeps an in-memory undo stack that is gone when the backend
// restarts, which the UI has always said plainly. That is fine for "I just did
// that by accident" and useless for "what did I do to this branch on Friday".
//
// A recovery point is the durable form: written to disk beside the repository,
// it records what the operation was and where every ref it could move was
// pointing beforehand. It does not copy objects: keep-commits.ts has git hold on
// to them for as long as the point lasts. So a point stays a small, legible
// index into recovery that git can already perform.
//
// It lives in the repository's own git directory rather than in the user's
// config, for two reasons: a recovery point is meaningless without the objects
// it names, and deleting a repository should take its recovery points with it.
import fs from 'node:fs';
import path from 'node:path';

import { writeJsonAtomic } from '../fs/atomic';
import { withLock } from '../git/lock';
import { tryGitCommand } from '../git/run';
import { readConfig } from '../config/store';
import type {
  RecordedRemote,
  RecoveryOperation,
  RecoveryPoint
} from '../../shared/recovery-types';
import { reportServerProblem } from '../logs';
import { reason } from './bring-back';
import { keepCommits, keepWhatIsLeft, letGo } from './keep-commits';

/** Default retention. Long enough to cover a weekend and a Monday morning. */
export const DEFAULT_RETENTION_DAYS = 14;

/** Points kept per repository, regardless of age. */
export const MAX_RECOVERY_POINTS = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

const gitDirCache = new Map<string, string>();

/**
 * The repository's git directory.
 *
 * Asked of git rather than assumed to be `<repo>/.git`, because in a linked
 * worktree that path is a file pointing elsewhere — and worktrees are Phase 3,
 * so getting this wrong now would be a bug that only appears later.
 */
async function gitDir(repoPath: string): Promise<string | null> {
  const cached = gitDirCache.get(repoPath);
  if (cached !== undefined) {
    return cached;
  }

  const result = await tryGitCommand(repoPath, ['rev-parse', '--absolute-git-dir']);
  const resolved = result?.stdout.trim();
  if (!resolved) {
    return null;
  }

  gitDirCache.set(repoPath, resolved);
  return resolved;
}

/**
 * Points that git refused once since the start: to keep the commits of a listed
 * one, or to let go of an expired one. They wait for the next start, because the
 * list is read with every refresh.
 */
const refused = new Set<string>();

/** Forgets both, as a restart does. Tests reuse paths across repositories. */
export function clearRecoveryCache(): void {
  gitDirCache.clear();
  refused.clear();
}

async function journalPath(repoPath: string): Promise<string | null> {
  const directory = await gitDir(repoPath);
  return directory === null ? null : path.join(directory, 'multi-git', 'recovery.json');
}

function readJournal(file: string): RecoveryPoint[] {
  try {
    if (!fs.existsSync(file)) {
      return [];
    }
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? (parsed as RecoveryPoint[]) : [];
  } catch (error) {
    reportServerProblem(`Could not read the recovery journal: ${(error as Error).message}`);
    return [];
  }
}

/** False when it failed, which is reported. */
function writeJournal(file: string, points: RecoveryPoint[]): boolean {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeJsonAtomic(file, points);
    return true;
  } catch (error) {
    reportServerProblem(`Could not write the recovery journal: ${(error as Error).message}`);
    return false;
  }
}

/**
 * Runs one change to a journal, and to what git keeps for it, at a time.
 *
 * Not in the repository's own queue. Several callers hold that one while they
 * record a point, and would wait for themselves.
 */
function withJournal<T>(file: string, change: () => Promise<T>): Promise<T> {
  return withLock(`journal ${file}`, change);
}

/** Takes a step the journal can do without. False when it failed, which is reported. */
async function attempt(failure: string, step: () => Promise<void>): Promise<boolean> {
  try {
    await step();
    return true;
  } catch (error) {
    reportServerProblem(`${failure}: ${reason(error)}`);
    return false;
  }
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Configured retention in days. 0 means points are kept until removed by hand.
 *
 * Read here rather than passed in from each call site, so every capture in the
 * application agrees about it without threading a setting through five routes.
 */
export function retentionDays(): number {
  const configured = readConfig().settings?.recoveryRetentionDays;
  return typeof configured === 'number' && configured >= 0 ? configured : DEFAULT_RETENTION_DAYS;
}

/** Drops expired and over-quota points. Only from the list: see `dropPoints`. */
export function pruneRecoveryPoints(
  points: readonly RecoveryPoint[],
  now = Date.now()
): RecoveryPoint[] {
  return points
    .filter((point) => point.expiresAt === null || Date.parse(point.expiresAt) > now)
    .slice(0, MAX_RECOVERY_POINTS);
}

/**
 * Lets go of the commits of every recorded point that is no longer live.
 *
 * Returns what the journal holds from now on. A point that git would not let go
 * of is still in it, so that nothing is kept without a point to show for it.
 */
async function dropPoints(
  repoPath: string,
  recorded: readonly RecoveryPoint[],
  live: readonly RecoveryPoint[]
): Promise<RecoveryPoint[]> {
  const dropped = recorded.filter((point) => !live.includes(point) && !refused.has(point.id));

  if (
    !(await attempt('Safety Net could not let go of expired recovery points', () =>
      letGo(repoPath, dropped)
    ))
  ) {
    dropped.forEach((point) => refused.add(point.id));
  }
  return recorded.filter((point) => live.includes(point) || refused.has(point.id));
}

/**
 * Has git keep the commits of listed points that it does not keep yet: those an
 * earlier version recorded, and one it refused when it was recorded.
 *
 * Asked once for each point. True when there is something new for the journal.
 */
async function catchUp(repoPath: string, points: readonly RecoveryPoint[]): Promise<boolean> {
  const behind = points.filter((point) => point.kept === undefined && !refused.has(point.id));
  if (behind.length === 0) {
    return false;
  }

  const kept = await attempt(
    'Safety Net could not keep the commits of earlier recovery points, so Git may clean them up',
    () => keepWhatIsLeft(repoPath, behind)
  );
  for (const point of behind) {
    if (kept) {
      point.kept = true;
    } else {
      refused.add(point.id);
    }
  }
  return kept;
}

export interface CaptureInput {
  operation: RecoveryOperation;
  label: string;
  /** Extra refs the operation could move, beyond HEAD and the current branch. */
  refs?: readonly string[];
  /**
   * More of them, by full name and with the commit each one is at. For a set
   * that was read in one go, because `refs` costs a git process for each.
   */
  knownRefs?: Readonly<Record<string, string>>;
  /** The one ref it moves, when it leaves HEAD and the current branch alone. */
  movedRef?: string;
  /** A stash commit the operation would otherwise drop. */
  stashRef?: string;
  /** The remote it removes, or whose branches it prunes. */
  remote?: RecordedRemote;
  retentionDays?: number;
}

/**
 * Records where things stand before a destructive operation.
 *
 * Never throws and never blocks the operation: a recovery point that could not
 * be written is worth a warning, not a refusal to do what the user asked. It
 * returns the point so a caller can mention it, and null when there was
 * nothing to record — a repository with no commits has no position to return
 * to. A new branch without commits has none either, but another branch deleted
 * from there does, so what the caller names is recorded all the same.
 */
export async function captureRecoveryPoint(
  repoPath: string,
  input: CaptureInput
): Promise<RecoveryPoint | null> {
  try {
    const head = await tryGitCommand(repoPath, ['rev-parse', 'HEAD']);
    const headOid = head?.stdout.trim();
    const refs: Record<string, string> = headOid ? { HEAD: headOid } : {};

    // symbolic-ref fails on a detached HEAD, which is a state and not an error.
    const symbolic = await tryGitCommand(repoPath, ['symbolic-ref', '--quiet', 'HEAD']);
    const headRef = symbolic?.stdout.trim() || null;
    if (headRef && headOid) {
      refs[headRef] = headOid;
    }

    const { movedRef } = input;
    for (const ref of [...(input.refs ?? []), ...(movedRef === undefined ? [] : [movedRef])]) {
      const resolved = await tryGitCommand(repoPath, ['rev-parse', '--verify', '--quiet', ref]);
      const oid = resolved?.stdout.trim();
      if (oid) {
        refs[ref] = oid;
      }
    }
    Object.assign(refs, input.knownRefs);

    if (Object.keys(refs).length === 0 && !input.stashRef && !input.remote) {
      return null;
    }

    const retention = input.retentionDays ?? retentionDays();
    const createdAt = Date.now();

    const point: RecoveryPoint = {
      id: newId(),
      operation: input.operation,
      label: input.label,
      refs,
      headRef,
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: retention > 0 ? new Date(createdAt + retention * DAY_MS).toISOString() : null
    };

    if (movedRef !== undefined && refs[movedRef] !== undefined) {
      point.movedRef = movedRef;
    }
    if (input.stashRef !== undefined && input.stashRef !== '') {
      point.stashRef = input.stashRef;
    }
    if (input.remote !== undefined) {
      point.remote = input.remote;
    }

    const file = await journalPath(repoPath);
    if (file === null) {
      return null;
    }

    return await withJournal(file, async () => {
      // In the journal first. If the app ends in between, there is a point whose
      // commits are not kept yet, which the next listing makes up for, and never
      // commits that are kept for a point nobody can see.
      const recorded = [point, ...readJournal(file)];
      if (!writeJournal(file, recorded)) {
        return point;
      }

      const kept = await attempt(
        'Safety Net could not keep the commits of a recovery point, so Git may clean them up',
        () => keepCommits(repoPath, point)
      );
      if (kept) {
        point.kept = true;
      }

      const live = pruneRecoveryPoints(recorded, createdAt);
      writeJournal(file, await dropPoints(repoPath, recorded, live));
      return point;
    });
  } catch (error) {
    reportServerProblem(`Could not record a recovery point: ${(error as Error).message}`);
    return null;
  }
}

export interface ListOptions {
  /**
   * Skips expiry. Cleaning up mid-rebase would remove the very point the user
   * needs if the rebase goes wrong, so an unfinished operation freezes the
   * journal instead.
   */
  skipExpiry?: boolean;
  now?: number;
}

export async function listRecoveryPoints(
  repoPath: string,
  options: ListOptions = {}
): Promise<RecoveryPoint[]> {
  const file = await journalPath(repoPath);
  if (file === null) {
    return [];
  }

  return withJournal(file, async () => {
    const recorded = readJournal(file);
    const live =
      options.skipExpiry === true ? recorded : pruneRecoveryPoints(recorded, options.now);

    const journal = await dropPoints(repoPath, recorded, live);
    const caughtUp = await catchUp(repoPath, live);
    if (caughtUp || journal.length !== recorded.length) {
      writeJournal(file, journal);
    }

    return live;
  });
}

export async function findRecoveryPoint(
  repoPath: string,
  id: string
): Promise<RecoveryPoint | null> {
  const points = await listRecoveryPoints(repoPath, { skipExpiry: true });
  return points.find((point) => point.id === id) ?? null;
}

/** What became of a point that was to be removed. */
export type ForgetResult =
  | { outcome: 'removed' | 'missing' }
  | { outcome: 'refused'; reason: string };

/**
 * Removes one point and lets go of its commits, which are git's to clean up then.
 *
 * When git will not let go of them the point stays, and the answer says why.
 * Someone who removes one to be rid of what it holds must not be told that it is
 * gone while it is still being kept.
 */
export async function forgetRecoveryPoint(repoPath: string, id: string): Promise<ForgetResult> {
  const file = await journalPath(repoPath);
  if (file === null) {
    return { outcome: 'missing' };
  }

  return withJournal(file, async () => {
    const points = readJournal(file);
    const forgotten = points.find((point) => point.id === id);
    if (forgotten === undefined) {
      return { outcome: 'missing' };
    }

    try {
      await letGo(repoPath, [forgotten]);
    } catch (error) {
      return { outcome: 'refused', reason: reason(error) };
    }

    writeJournal(
      file,
      points.filter((point) => point !== forgotten)
    );
    return { outcome: 'removed' };
  });
}
