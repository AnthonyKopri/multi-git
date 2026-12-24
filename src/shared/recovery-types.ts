// Recovery points and reflog entries.
//
// Two different things the recovery browser shows side by side. A reflog entry
// is git's own record of where a ref used to point; a recovery point is
// Multi-Git's record of what it was about to do and which refs that would
// move. The reflog is more complete and the recovery point is more legible,
// so neither replaces the other.

/** Operations that record a recovery point before they run. */
export type RecoveryOperation =
  | 'reset'
  | 'rebase'
  | 'merge'
  | 'cherry-pick'
  | 'revert'
  | 'amend'
  | 'undo-commit'
  | 'branch-delete'
  | 'branch-move'
  | 'stash-drop'
  | 'discard-all'
  | 'restore'
  | 'worktree-remove'
  | 'remote-remove'
  | 'remote-prune'
  | 'submodule-deinit'
  | 'patch-apply';

export interface RecoveryPoint {
  id: string;
  operation: RecoveryOperation;
  /** What the user was doing, in their words rather than git's. */
  label: string;
  /**
   * Ref name to the object it pointed at beforehand. `HEAD` is always present
   * in a repository that has one; a branch appears under its full ref name.
   */
  refs: Record<string, string>;
  /** Branch HEAD was on, or null when it was detached. */
  headRef: string | null;
  /**
   * The one ref the operation moved, when that was not what HEAD was on. Its
   * position is in `refs`, and it is this one that restoring the point moves.
   */
  movedRef?: string;
  /** Object name of a stash commit this operation would otherwise lose. */
  stashRef?: string;
  /** The remote this operation removed, or whose branches it pruned. */
  remote?: RecordedRemote;
  createdAt: string;
  /** Null when retention is disabled. */
  expiresAt: string | null;
  /**
   * Set once git has been told to keep every commit named here until the point
   * goes. Points from an earlier version get it when they are first listed.
   */
  kept?: true;
}

/**
 * A remote as it was before an operation, and what it takes to add it again.
 *
 * Its remote-tracking branches are in the point's `refs`, like every other ref.
 */
export interface RecordedRemote {
  name: string;
  /**
   * Its settings, named as they are under `remote.<name>.`: `url`, `fetch` and
   * so on. Absent when the remote itself was kept and only branches went.
   *
   * An address never has a sign-in in it here. This is written to a file.
   */
  settings?: Record<string, string[]>;
  /** What was left out of the settings on purpose, such as `sign-in` or `proxy`. */
  leftOut?: string[];
  /** The full name of the ref that `<name>/HEAD` stood for. */
  head?: string;
  /** The local branches that followed one of its branches, and which one. */
  followers?: Record<string, string[]>;
  /** The local branches that were set to push to it. */
  pushers?: string[];
  /** Whether it was the default remote to push to. */
  pushDefault?: true;
}

/**
 * Where something an operation removed stands now.
 *
 * - `gone`: not there, and it can be brought back.
 * - `present`: there, exactly as recorded, so there is nothing to bring back.
 * - `replaced`: a branch with that name exists at another commit. It is never
 *   overwritten.
 * - `collected`: not there, and Git has cleaned up its commit too.
 */
export type RemovedState = 'gone' | 'present' | 'replaced' | 'collected';

/** A branch or a stash that the operation behind a recovery point removed. */
export interface RemovedItem {
  kind: 'branch' | 'stash';
  /**
   * The branch's short name, or the stash's message as the stash list shows
   * it. Empty for a stash whose commit is gone, since the message went with it.
   *
   * For a remote's branch, the local branch that it comes back as.
   */
  name: string;
  /**
   * What the repository called it, such as `origin/topic`, when this is a
   * remote's branch. Fetching would only prune one of those again, so it comes
   * back as a local branch.
   */
  remoteBranch?: string;
  /** The commit the branch pointed at, or the stash commit itself. */
  oid: string;
  state: RemovedState;
  /** Subject of the branch's last commit. Empty for a stash, or once collected. */
  subject: string;
  /** Where the branch with that name points now, when it was replaced. */
  currentOid?: string;
}

/**
 * The place that has the way back, when it is not here.
 *
 * `none` means that there was one, and that it is over.
 */
export type WayBack = 'remotes' | 'submodules' | 'recently-discarded' | 'none';

/** A recovery point as the API lists it: the journal's record, and where it stands. */
export interface ListedRecoveryPoint extends RecoveryPoint {
  /**
   * What the operation removed, for the operations that remove something
   * rather than move the branch you are on. Empty when none of it can be named.
   *
   * Absent for every other operation, whose way back is to move that branch
   * again, unless `wayBack` says otherwise.
   */
  removed?: RemovedItem[];
  /**
   * Where the removed remote stands. It is `replaced` when a remote with that
   * name is configured for another address, and it is left as it is then.
   */
  remoteState?: Exclude<RemovedState, 'collected'>;
  /** Set when neither a reset nor bringing something back would help. */
  wayBack?: WayBack;
}

/** What became of one item that was asked for. */
export interface BringBackResult {
  kind: RemovedItem['kind'] | 'remote';
  name: string;
  /** Empty for a remote, which is not at a commit. */
  oid: string;
  outcome: 'restored' | 'present' | 'replaced' | 'collected' | 'failed';
  /** What happened, as a sentence, so that every client says the same. */
  label: string;
}

export interface BringBackResponse {
  success: true;
  results: BringBackResult[];
  /** How many of the results were brought back. At least one, or it is an error. */
  restored: number;
}

export interface ReflogEntry {
  /** The ref walked, e.g. `HEAD` or `refs/heads/main`. */
  ref: string;
  /** How to name this entry to git, e.g. `HEAD@{3}`. */
  selector: string;
  oid: string;
  /** Where the ref pointed before this entry. Null for the oldest one. */
  previousOid: string | null;
  /** The verb git recorded: `commit`, `reset`, `rebase (finish)`. */
  action: string;
  /** The rest of the reflog message. */
  subject: string;
  timestamp: string;
}

export interface RecoveryResponse {
  success: true;
  points: ListedRecoveryPoint[];
  reflog: ReflogEntry[];
  retentionDays: number;
  /** True when a merge, rebase or similar is unfinished, so nothing expired. */
  operationInProgress: boolean;
}
