import { Router } from 'express';

import { refArg } from '../git/args';
import { withRepoLock } from '../git/lock';
import { GitError, runGitCommand, tryGitCommand } from '../git/run';
import { forgetRefusedDeletion } from '../safety-net/bring-back';
import { captureCheckpoint } from '../safety-net/checkpoints';
import type { RecoveryOperation } from '../../shared/recovery-types';
import { requireRepoPath } from '../middleware/repo-path';
import { HttpError } from '../middleware/error-handler';
import { integrationPreflight, targetExists } from '../git/integrate-preflight';
import type { IntegrationKind } from '../../shared/integrate-types';

export const branchesRouter: Router = Router();

branchesRouter.use(requireRepoPath);

branchesRouter.get(
  '/api/git/branches',
  async (req, res) => {
    const repoPath = req.repoPath as string;

    // Full refnames disambiguate local from remote. "%(refname:short)" drops
    // the refs/remotes/ prefix, which made every branch look local.
    const { stdout } = await runGitCommand(repoPath, [
      'for-each-ref',
      'refs/heads',
      'refs/remotes',
      '--format=%(refname)'
    ]);

    const local: string[] = [];
    const remote: string[] = [];

    for (const line of stdout.split('\n')) {
      const ref = line.trim();
      if (ref.startsWith('refs/heads/')) {
        local.push(ref.substring('refs/heads/'.length));
      } else if (ref.startsWith('refs/remotes/')) {
        const name = ref.substring('refs/remotes/'.length);
        // Skip symbolic pointers such as origin/HEAD.
        if (!/\/HEAD$/.test(name)) {
          remote.push(name);
        }
      }
    }

    res.json({ success: true, local, remote });
  }
);

branchesRouter.post(
  '/api/git/checkout',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { branch, isRemote } = (req.body ?? {}) as { branch?: unknown; isRemote?: unknown };

    const safeBranch = refArg(branch, 'Branch name');
    const args = ['checkout'];

    if (isRemote) {
      // origin/feature -> feature
      const baseName = refArg(
        safeBranch.substring(safeBranch.indexOf('/') + 1),
        'Branch name'
      );

      const localExists =
        (await tryGitCommand(repoPath, [
          'rev-parse',
          '--verify',
          '--quiet',
          `refs/heads/${baseName}`
        ])) !== null;

      if (localExists) {
        args.push(baseName);
      } else {
        args.push('-b', baseName, '--track', safeBranch);
      }
    } else {
      args.push(safeBranch);
    }

    const { stdout, stderr } = await withRepoLock(repoPath, () => runGitCommand(repoPath, args));
    res.json({ success: true, stdout, stderr });
  }
);

branchesRouter.post(
  '/api/git/create-branch',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { branchName } = (req.body ?? {}) as { branchName?: unknown };

    const safeBranch = refArg(branchName, 'Branch name');
    const { stdout, stderr } = await withRepoLock(repoPath, () =>
      runGitCommand(repoPath, ['checkout', '-b', safeBranch])
    );

    res.json({ success: true, stdout, stderr });
  }
);

branchesRouter.post(
  '/api/git/delete-branch',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { branch, force } = (req.body ?? {}) as { branch?: unknown; force?: unknown };

    const safeBranch = refArg(branch, 'Branch name');

    // The branch's own tip is recorded, not just HEAD: deleting a branch you
    // are not standing on moves nothing else, so without this the journal
    // would have no way back to it.
    const point = await captureCheckpoint(repoPath, `Delete branch ${safeBranch}`, {
      operation: 'branch-delete',
      refs: [`refs/heads/${safeBranch}`]
    });

    try {
      const { stdout, stderr } = await withRepoLock(repoPath, () =>
        runGitCommand(repoPath, ['branch', force ? '-D' : '-d', safeBranch])
      );
      res.json({ success: true, stdout, stderr });
    } catch (error) {
      await forgetRefusedDeletion(repoPath, point, [safeBranch]);
      const errorText =
        error instanceof GitError ? error.displayMessage : 'Error deleting branch';

      // The UI offers a force-delete follow-up when this flag is set, so this
      // route answers by hand rather than through the error middleware.
      res.status(500).json({
        error: errorText,
        notFullyMerged: /not fully merged/i.test(errorText)
      });
    }
  }
);

/** Merge and rebase report conflicts as a 200 with success:false, not an error. */
async function runIntegration(
  repoPath: string,
  args: readonly string[],
  label: string,
  conflictMessage: string,
  operation: RecoveryOperation
): Promise<{ success: boolean; conflict?: boolean; error?: string; stdout?: string; stderr?: string }> {
  await captureCheckpoint(repoPath, label, { operation });

  try {
    const { stdout, stderr } = await withRepoLock(repoPath, () => runGitCommand(repoPath, args));
    return { success: true, stdout, stderr };
  } catch (error) {
    // Exit code 1 here usually means conflicts, which is a workflow state the
    // UI handles rather than a failure to report.
    return {
      success: false,
      conflict: true,
      error: error instanceof GitError ? error.displayMessage : conflictMessage
    };
  }
}

/**
 * What an integration would do, before it does it.
 *
 * A read: every command behind this only asks questions, so opening a dialog
 * costs a few queries and changes nothing.
 */
branchesRouter.get(
  '/api/git/integrate/preflight',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const kind = String(req.query['kind'] ?? '');
    const target = String(req.query['target'] ?? '');

    if (!['merge', 'rebase', 'pull', 'push'].includes(kind)) {
      throw new HttpError('Which kind of integration?', 400);
    }
    if (target === '') {
      throw new HttpError('Which branch?', 400);
    }

    if (!(await targetExists(repoPath, target))) {
      throw new HttpError(`${target} is not a branch or commit in this repository.`, 404);
    }

    res.json({
      success: true,
      preflight: await integrationPreflight({
        repoPath,
        kind: kind as IntegrationKind,
        target
      })
    });
  }
);

branchesRouter.post(
  '/api/git/merge',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const safeBranch = refArg((req.body as { branch?: unknown })?.branch, 'Branch name');

    res.json(
      await runIntegration(
        repoPath,
        ['merge', safeBranch],
        `Merge ${safeBranch}`,
        'Merge conflict occurred',
        'merge'
      )
    );
  }
);

branchesRouter.post(
  '/api/git/rebase',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const safeBranch = refArg((req.body as { branch?: unknown })?.branch, 'Branch name');

    res.json(
      await runIntegration(
        repoPath,
        ['rebase', safeBranch],
        `Rebase onto ${safeBranch}`,
        'Rebase conflict occurred',
        'rebase'
      )
    );
  }
);

branchesRouter.post(
  '/api/git/abort',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { type } = (req.body ?? {}) as { type?: unknown };

    const args = type === 'rebase' ? ['rebase', '--abort'] : ['merge', '--abort'];
    const { stdout, stderr } = await withRepoLock(repoPath, () => runGitCommand(repoPath, args));

    res.json({ success: true, stdout, stderr });
  }
);

branchesRouter.post(
  '/api/git/conflict/continue',
  async (req, res) => {
    const repoPath = req.repoPath as string;
    const { type } = (req.body ?? {}) as { type?: unknown };

    const result = await withRepoLock(repoPath, () => {
      if (type === 'rebase') {
        // GIT_EDITOR=true stops rebase --continue from opening an editor for
        // the commit message, which would hang the request forever.
        return runGitCommand(repoPath, ['rebase', '--continue'], null, {
          envOverrides: { GIT_EDITOR: 'true' }
        });
      }

      // Completing a merge means committing; --no-edit takes git's generated
      // merge message.
      return runGitCommand(repoPath, ['commit', '--no-edit']);
    });

    res.json({ success: true, stdout: result.stdout, stderr: result.stderr });
  }
);
