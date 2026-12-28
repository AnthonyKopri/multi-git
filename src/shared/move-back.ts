// The words for putting a branch back where it was.
//
// Restore, the one-click undo and the terminal edition all ask before they do
// it, and what they have to say depends on whether that branch is the one
// checked out. Written once, so that all of them name the branch that really
// moves and promise the same about everything else.

/** What putting a branch back would do, given where things are right now. */
export interface MoveBackPlan {
  /** Full name of what moves: the branch on record, or HEAD if there was none. */
  ref: string;
  /** The commit it goes back to. */
  oid: string;
  /** Where it is now. Null when it is gone, and would be created again. */
  from: string | null;
  /** Full name of the branch checked out here. Null on a detached HEAD. */
  current: string | null;
  /**
   * Whether `ref` is what is checked out here. Then it is a hard reset, which
   * takes the index and the files along. Otherwise nothing moves but the branch.
   */
  movesFiles: boolean;
}

/** Answer to "what would this do?", for a recovery point and for a one-click undo. */
export interface MoveBackPreviewResponse {
  success: true;
  /** What the operation on record is called. */
  label: string;
  plan: MoveBackPlan;
}

/** `refs/heads/main` reads better as `main`. */
export function shortRef(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, '');
}

const shortOid = (oid: string): string => oid.substring(0, 8);

function whatStays(plan: MoveBackPlan): string {
  const here =
    plan.current === null
      ? 'The commit you are on'
      : `The branch you are on, ${shortRef(plan.current)},`;
  return `${here} and your files stay as they are.`;
}

/**
 * What a hard reset takes besides commits. A recovery point records where the
 * branches are, not the files, so nothing brings these edits back.
 */
const UNCOMMITTED_IS_LOST =
  'Uncommitted changes to tracked files are lost too, and a recovery point does not keep them. Commit or stash them first if you need them.';

/** Asked before a recovery point is restored. `label` is what the point calls itself. */
export function restoreQuestion(label: string, plan: MoveBackPlan): string {
  const name = shortRef(plan.ref);
  const to = shortOid(plan.oid);

  if (plan.movesFiles) {
    return `Reset ${name} back to ${to}?\n\nThis is a hard reset: anything committed since "${label}" goes with it. A new recovery point is recorded first.\n\n${UNCOMMITTED_IS_LOST}`;
  }
  if (plan.from === null) {
    return `Create ${name} again at ${to}?\n\nThat branch no longer exists. ${whatStays(plan)}`;
  }
  return `Move ${name} from ${shortOid(plan.from)} back to ${to}?\n\nAnything committed to ${name} since "${label}" comes off that branch. A new recovery point is recorded first.\n\n${whatStays(plan)}`;
}

/** Asked before a one-click undo. `label` is what the operation was called. */
export function undoQuestion(label: string, plan: MoveBackPlan): string {
  const name = shortRef(plan.ref);
  const to = shortOid(plan.oid);

  if (plan.movesFiles) {
    return `Undo "${label}"? This hard-resets ${name} back to ${to}, discarding anything committed since.\n\n${UNCOMMITTED_IS_LOST}`;
  }
  if (plan.from === null) {
    return `Undo "${label}"? The branch ${name} no longer exists, so it is created again at ${to}.\n\n${whatStays(plan)}`;
  }
  return `Undo "${label}"? This moves ${name} from ${shortOid(plan.from)} back to ${to}. Anything committed to ${name} since comes off that branch. A recovery point is recorded first.\n\n${whatStays(plan)}`;
}

/** What happened, once it has. */
export function movedBack(plan: MoveBackPlan): string {
  const name = shortRef(plan.ref);
  const to = shortOid(plan.oid);

  if (plan.movesFiles) {
    return `Restored ${name} to ${to}.`;
  }

  const stayed =
    plan.current === null
      ? 'Your files are as they were.'
      : `You are still on ${shortRef(plan.current)}, and your files are as they were.`;
  return `${plan.from === null ? `Created ${name} again at` : `Moved ${name} back to`} ${to}. ${stayed}`;
}
