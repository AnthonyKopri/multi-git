// Which of the branches that are gone held work that is nowhere else.
//
// A branch that goes with a fetch was deleted on the server, and nearly always
// because it was merged. One of those is no loss. The difficulty is to tell,
// because only a merge commit leaves the branch's own commits in the history. A
// rebase merge writes new ones and a squash merge writes a single one, so going
// by the commits every branch merged that way would count as lost.
//
// So the changes are compared, by the fingerprint git makes of a patch. That
// still works when the branch it went to has moved on since, which a trial merge
// does not: it runs into the later changes.
//
// Whenever git cannot say, a branch counts as lost. That is a row too many in
// Safety Net. The other way round, it would be work that nobody can find.
import { runGitCommand } from '../git/run';
import type { GitCommandOptions } from '../git/run';

/** How many other branches are compared with. Each one takes git some time. */
const COMPARED_WITH = 20;

/** How many branches are compared at once. */
const AT_ONCE = 4;

/** How long all of it may take. A fetch is waiting for it. */
const TIME_LIMIT_MS = 5000;

/** How many of the places where a branch left the rest are tried. */
const FORKS_TRIED = 3;

/** The same every time, so that comparing a branch again stores nothing new. */
const NOBODY = {
  GIT_AUTHOR_NAME: 'Multi-Git',
  GIT_AUTHOR_EMAIL: 'recovery@multi-git.invalid',
  GIT_AUTHOR_DATE: '@0 +0000',
  GIT_COMMITTER_NAME: 'Multi-Git',
  GIT_COMMITTER_EMAIL: 'recovery@multi-git.invalid',
  GIT_COMMITTER_DATE: '@0 +0000'
};

/** Asks git for lines, and gives up when the time is over. */
type Ask = (args: readonly string[], options?: GitCommandOptions) => Promise<string[]>;

/** What a branch has that no branch and no tag has. */
interface OwnWork {
  commits: ReadonlySet<string>;
  /** The commits it left the rest of the history at. More than one after a merge. */
  forks: readonly string[];
}

/** Follows the parents from a tip, for as long as the commits are in `unshared`. */
function ownWork(tip: string, unshared: ReadonlyMap<string, readonly string[]>): OwnWork {
  const commits = new Set<string>();
  const forks = new Set<string>();
  const ahead = [tip];

  for (let oid = ahead.pop(); oid !== undefined; oid = ahead.pop()) {
    const parents = unshared.get(oid);
    if (parents === undefined) {
      forks.add(oid);
    } else if (!commits.has(oid)) {
      commits.add(oid);
      ahead.push(...parents);
    }
  }
  return { commits, forks: [...forks] };
}

/** Whether everything the branch changed was changed on one of the others too. */
async function isElsewhere(
  ask: Ask,
  tip: string,
  { commits, forks }: OwnWork,
  others: readonly string[]
): Promise<boolean> {
  // For a squash merge: the whole branch as one commit. Nothing refers to it, so
  // git cleans it up again.
  const combined: string[] = [];
  if (commits.size > 1) {
    for (const fork of forks.slice(0, FORKS_TRIED)) {
      const [oid] = await ask(
        ['commit-tree', `${tip}^{tree}`, '-p', fork, '-m', 'A branch as one commit, to compare it'],
        { envOverrides: NOBODY }
      );
      if (oid !== undefined) {
        combined.push(oid);
      }
    }
  }

  const unmatched = new Set(
    await ask(['rev-list', '--cherry-pick', '--right-only', '--stdin'], {
      input: others
        .flatMap((other) => [tip, ...combined].map((oid) => `${other}...${oid}\n`))
        .join('')
    })
  );
  return (
    combined.some((oid) => !unmatched.has(oid)) || ![...commits].some((oid) => unmatched.has(oid))
  );
}

/**
 * The ones among these branches, by full name and commit, that held such work.
 *
 * `others` are commits to look for the changes in, the likeliest first: the
 * branches that are still there. Only the first of them are compared with.
 */
export async function withLostWork(
  repoPath: string,
  gone: Readonly<Record<string, string>>,
  others: readonly string[]
): Promise<Record<string, string>> {
  const deadline = Date.now() + TIME_LIMIT_MS;
  const ask: Ask = async (args, options = {}) => {
    const { stdout } = await runGitCommand(repoPath, args, null, {
      ...options,
      timeoutMs: Math.max(1, deadline - Date.now()),
      // In a partial clone git would otherwise ask the remote for what is missing.
      envOverrides: { ...options.envOverrides, GIT_NO_LAZY_FETCH: '1' }
    });
    return stdout.split('\n').filter((line) => line !== '');
  };

  const tips = [...new Set(Object.values(gone))];
  const lost = new Set(tips);

  try {
    // Every commit that no branch and no tag has any more, with its parents. One
    // process however many branches are gone, and it settles the merged ones.
    const unshared = new Map(
      (
        await ask(
          ['rev-list', '--parents', '--stdin', '--not', '--branches', '--tags', '--remotes'],
          { input: `${tips.join('\n')}\n` }
        )
      ).map((line) => {
        const [oid = '', ...parents] = line.split(' ');
        return [oid, parents] as const;
      })
    );

    const undecided = tips.filter((tip) => unshared.has(tip));
    tips.filter((tip) => !unshared.has(tip)).forEach((tip) => lost.delete(tip));

    const compareWith = [...new Set(others)].slice(0, COMPARED_WITH);
    const compare = async (): Promise<void> => {
      for (let tip = undecided.shift(); tip !== undefined; tip = undecided.shift()) {
        if (
          Date.now() < deadline &&
          (await isElsewhere(ask, tip, ownWork(tip, unshared), compareWith).catch(() => false))
        ) {
          lost.delete(tip);
        }
      }
    };
    if (compareWith.length > 0) {
      await Promise.all(Array.from({ length: AT_ONCE }, compare));
    }
  } catch {
    // Then nothing has been ruled out, and all of them count as lost.
  }

  return Object.fromEntries(Object.entries(gone).filter(([, oid]) => lost.has(oid)));
}
