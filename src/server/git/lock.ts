// Serialises mutating Git operations per repository.
//
// Git takes .git/index.lock for any command that writes the index. Two
// overlapping writes — easy to trigger by clicking Stage on several files
// quickly — make the second fail with "Unable to create index.lock: File
// exists", which surfaces as a confusing error for something the user did
// nothing wrong to cause.
//
// Read-only queries (status, log, diff) are deliberately not serialised: they
// take no lock, they are the bulk of the traffic, and holding them behind a
// mutex would make every refresh slower.

import { canonicalRepoKey } from '../config/repo-identity';

/** Tail of the queue per key, which is a repository for most. Absent means idle. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Runs `operation` after any previously queued operation for the same
 * repository has settled.
 */
export function withRepoLock<T>(repoPath: string, operation: () => Promise<T>): Promise<T> {
  return withLock(canonicalRepoKey(repoPath), operation);
}

/**
 * The same for anything else that must change one step at a time.
 *
 * An operation that waits here for its own key never ends, so work that may
 * already hold a repository needs a key that no repository has.
 */
export function withLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();

  // Swallow the predecessor's rejection: one failed operation must not cancel
  // the next one in line.
  const result = previous.then(operation, operation);

  // Keep a settled-only handle as the queue tail so an unhandled rejection is
  // never attributed to the queue itself.
  const tail = result.then(
    () => undefined,
    () => undefined
  );
  queues.set(key, tail);

  void tail.then(() => {
    // Drop the entry once this is the last queued operation, so the map does
    // not grow for every repository ever opened.
    if (queues.get(key) === tail) {
      queues.delete(key);
    }
  });

  return result;
}
