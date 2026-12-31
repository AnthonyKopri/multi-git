// Pure logic extracted from the renderer. No DOM involved.
import { describe, expect, it } from 'vitest';

import {
  COMMIT_TYPES,
  applyCommitType,
  shouldShowFormatHint
} from '../src/renderer/features/commit/conventional';
import {
  hasConflictMarkers,
  resolveConflictText
} from '../src/renderer/features/conflicts/resolve-text';
import { buildTree, indexTree, sortedChildren } from '../src/renderer/features/explorer/file-tree';
import { diffEntriesFor, findDiffEntry } from '../src/renderer/features/staging/file-list';
import { pushButtonState } from '../src/renderer/features/sync/push-button';
import {
  formatByteCount,
  formatRemainingTime,
  profileColor,
  repoBaseName,
  statusLabel
} from '../src/renderer/ui/format';
import { PANE_SPECS, clampPaneSize } from '../src/renderer/ui/panes';
import type { OriginResponse, StatusResponse } from '../src/shared/api-types';

describe('applyCommitType', () => {
  it('prefixes an empty message', () => {
    expect(applyCommitType('', 'feat', '')).toBe('feat: ');
  });

  it('includes a scope when given one', () => {
    expect(applyCommitType('add login', 'feat', 'auth')).toBe('feat(auth): add login');
  });

  it('replaces an existing prefix instead of stacking', () => {
    // Clicking fix after feat must not produce "fix: feat: ...".
    expect(applyCommitType('feat: add login', 'fix', '')).toBe('fix: add login');
    expect(applyCommitType('feat(auth): add login', 'fix', '')).toBe('fix: add login');
    expect(applyCommitType('feat(auth)!: add login', 'fix', 'ui')).toBe('fix(ui): add login');
  });

  it('leaves a non-conventional message body intact', () => {
    expect(applyCommitType('just some text', 'docs', '')).toBe('docs: just some text');
  });

  it('only treats a lowercase prefix as conventional', () => {
    // The spec's types are lowercase, so "WIP:" is prose, not a prefix to
    // replace. Stripping it would silently discard what the user wrote.
    expect(applyCommitType('WIP: something', 'chore', '')).toBe('chore: WIP: something');
  });

  it('trims a padded scope', () => {
    expect(applyCommitType('x', 'feat', '  auth  ')).toBe('feat(auth): x');
  });

  it('offers the documented set of types', () => {
    expect(COMMIT_TYPES).toEqual(['feat', 'fix', 'chore', 'docs', 'refactor', 'test', 'style', 'perf']);
  });
});

describe('shouldShowFormatHint', () => {
  it('stays quiet for short messages', () => {
    expect(shouldShowFormatHint('wip')).toBe(false);
    expect(shouldShowFormatHint('')).toBe(false);
  });

  it('stays quiet for a conventional message of any length', () => {
    expect(shouldShowFormatHint('feat: add a considerably longer message')).toBe(false);
    expect(shouldShowFormatHint('fix(scope)!: breaking change here')).toBe(false);
  });

  it('nudges on a long non-conventional message', () => {
    expect(shouldShowFormatHint('this is a long message with no prefix')).toBe(true);
  });
});

describe('resolveConflictText', () => {
  const conflicted = [
    'before',
    '<<<<<<< HEAD',
    'our line',
    '=======',
    'their line',
    '>>>>>>> feature',
    'after'
  ].join('\n');

  it('keeps our side', () => {
    expect(resolveConflictText(conflicted, 'ours')).toBe('before\nour line\nafter');
  });

  it('keeps their side', () => {
    expect(resolveConflictText(conflicted, 'theirs')).toBe('before\ntheir line\nafter');
  });

  it('resolves every group, not just the first', () => {
    const two = [
      '<<<<<<< HEAD',
      'a1',
      '=======',
      'b1',
      '>>>>>>> x',
      'middle',
      '<<<<<<< HEAD',
      'a2',
      '=======',
      'b2',
      '>>>>>>> x'
    ].join('\n');

    expect(resolveConflictText(two, 'ours')).toBe('a1\nmiddle\na2');
  });

  it('handles CRLF files', () => {
    const crlf = ['<<<<<<< HEAD', 'ours', '=======', 'theirs', '>>>>>>> x'].join('\r\n');
    expect(resolveConflictText(crlf, 'theirs')).toBe('theirs');
  });

  it('handles multi-line sides', () => {
    const multi = ['<<<<<<< HEAD', 'a', 'b', '=======', 'c', '>>>>>>> x'].join('\n');
    expect(resolveConflictText(multi, 'ours')).toBe('a\nb');
  });

  it('leaves a file with no conflicts unchanged', () => {
    expect(resolveConflictText('plain text', 'ours')).toBe('plain text');
  });

  // One branch deleted the lines, so git writes nothing on its side.
  describe.each(['\n', '\r\n'])('with an empty side and %j line endings', (eol) => {
    const second = ['<<<<<<< HEAD', 'ours 2', '=======', 'theirs 2', '>>>>>>> x', 'end', ''];
    const emptyOurs = ['start', '<<<<<<< HEAD', '=======', 'theirs 1', '>>>>>>> x', 'between'];
    const emptyTheirs = ['start', '<<<<<<< HEAD', 'ours 1', '=======', '>>>>>>> x', 'between'];

    it('keeps the text between two conflicts', () => {
      const text = [...emptyOurs, ...second].join(eol);
      expect(resolveConflictText(text, 'ours')).toBe(
        ['start', 'between', 'ours 2', 'end', ''].join(eol)
      );
      expect(resolveConflictText(text, 'theirs')).toBe(
        ['start', 'theirs 1', 'between', 'theirs 2', 'end', ''].join(eol)
      );
    });

    it('does so whichever side is empty', () => {
      const text = [...emptyTheirs, ...second].join(eol);
      expect(resolveConflictText(text, 'ours')).toBe(
        ['start', 'ours 1', 'between', 'ours 2', 'end', ''].join(eol)
      );
      expect(resolveConflictText(text, 'theirs')).toBe(
        ['start', 'between', 'theirs 2', 'end', ''].join(eol)
      );
    });
  });

  it('leaves out the common ancestor of a diff3 conflict', () => {
    const diff3 = [
      '<<<<<<< HEAD',
      'ours',
      '||||||| 1a2b3c4',
      'base',
      '=======',
      'theirs',
      '>>>>>>> x',
      'after'
    ].join('\n');

    expect(resolveConflictText(diff3, 'ours')).toBe('ours\nafter');
    expect(resolveConflictText(diff3, 'theirs')).toBe('theirs\nafter');
  });

  it('keeps longer rows of marker characters as text', () => {
    const text = ['<<<<<<< HEAD', 'Title', '========', '=======', 'b', '>>>>>>> x'].join('\n');
    expect(resolveConflictText(text, 'ours')).toBe('Title\n========');
  });

  it('leaves a group without its last marker as it is', () => {
    const text = ['a', '<<<<<<< HEAD', 'b', '=======', 'c'].join('\n');
    expect(resolveConflictText(text, 'ours')).toBe(text);
  });
});

describe('hasConflictMarkers', () => {
  it('detects unresolved markers', () => {
    expect(hasConflictMarkers('<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x')).toBe(true);
  });

  it('accepts resolved text', () => {
    expect(hasConflictMarkers('merged result')).toBe(false);
  });
});

describe('buildTree', () => {
  const files = [
    { path: 'README.md', untracked: false },
    { path: 'src/app.ts', untracked: false },
    { path: 'src/ui/button.ts', untracked: false },
    { path: 'src/ui/input.ts', untracked: true },
    { path: 'docs/guide.md', untracked: false }
  ];

  it('groups paths into directories', () => {
    const root = buildTree(files);
    const names = sortedChildren(root).map((node) => node.name);

    // Directories first, then files, each alphabetical.
    expect(names).toEqual(['docs', 'src', 'README.md']);
  });

  it('nests deeply', () => {
    const index = indexTree(buildTree(files));

    expect(index.get('src/ui')?.type).toBe('directory');
    expect(index.get('src/ui/button.ts')?.type).toBe('file');
    expect(index.get('src/ui/input.ts')?.untracked).toBe(true);
  });

  it('records full paths on every node', () => {
    const index = indexTree(buildTree(files));

    expect([...index.keys()].sort()).toEqual([
      'README.md',
      'docs',
      'docs/guide.md',
      'src',
      'src/app.ts',
      'src/ui',
      'src/ui/button.ts',
      'src/ui/input.ts'
    ]);
  });

  it('handles an empty repository', () => {
    expect(sortedChildren(buildTree([]))).toEqual([]);
  });

  it('does not confuse a file and a directory of the same name at different depths', () => {
    const index = indexTree(
      buildTree([
        { path: 'build', untracked: false },
        { path: 'src/build/out.ts', untracked: false }
      ])
    );

    expect(index.get('build')?.type).toBe('file');
    expect(index.get('src/build')?.type).toBe('directory');
  });
});

describe('diffEntriesFor', () => {
  function status(overrides: Partial<StatusResponse> = {}): StatusResponse {
    return {
      branch: 'main',
      tracking: '',
      ahead: 0,
      behind: 0,
      detached: false,
      noCommits: false,
      staged: [],
      unstaged: [],
      conflicts: [],
      isMerging: false,
      isRebasing: false,
      success: true,
      ...overrides
    };
  }

  it('returns nothing without a status', () => {
    expect(diffEntriesFor(null)).toEqual([]);
  });

  it('orders conflicts, then working tree, then index', () => {
    const entries = diffEntriesFor(
      status({
        conflicts: [{ path: 'c.txt', status: 'UU' }],
        unstaged: [{ path: 'u.txt', status: 'M' }],
        staged: [{ path: 's.txt', status: 'A', origPath: null }]
      })
    );

    expect(entries.map((entry) => entry.scope)).toEqual(['Conflict', 'Unstaged', 'Staged']);
  });

  it('labels untracked files distinctly', () => {
    const entries = diffEntriesFor(status({ unstaged: [{ path: 'new.txt', status: '?' }] }));

    expect(entries[0]?.scope).toBe('Untracked');
  });

  it('lists a conflicted file once, not also as unstaged', () => {
    // git reports a conflicted path in both places.
    const entries = diffEntriesFor(
      status({
        conflicts: [{ path: 'both.txt', status: 'UU' }],
        unstaged: [{ path: 'both.txt', status: 'U' }]
      })
    );

    expect(entries.filter((entry) => entry.path === 'both.txt')).toHaveLength(1);
  });

  it('keeps a file staged and unstaged as two separate entries', () => {
    // A partially staged file is genuinely two things the user can look at.
    const entries = diffEntriesFor(
      status({
        unstaged: [{ path: 'both.txt', status: 'M' }],
        staged: [{ path: 'both.txt', status: 'M', origPath: null }]
      })
    );

    expect(entries).toHaveLength(2);
    expect(findDiffEntry(status({ staged: [{ path: 'x', status: 'M', origPath: null }] }), 'x', true))
      .toMatchObject({ staged: true });
  });
});

describe('format helpers', () => {
  it('labels known status codes', () => {
    expect(statusLabel('M')).toMatchObject({ char: 'M', title: 'Modified' });
    expect(statusLabel('?')).toMatchObject({ title: 'Untracked' });
    expect(statusLabel('U')).toMatchObject({ title: 'Conflict' });
  });

  it('falls back for an unknown code', () => {
    expect(statusLabel('Z')).toMatchObject({ char: 'Z', title: 'Unknown' });
  });

  it('gives each profile a stable colour', () => {
    expect(profileColor('abc')).toBe(profileColor('abc'));
    expect(profileColor('abc')).not.toBe(profileColor('xyz'));
    expect(profileColor('abc')).toMatch(/^hsl\(\d+, 70%, 55%\)$/);
  });

  it('takes the last segment of a repository path', () => {
    expect(repoBaseName('D:/code/my-repo')).toBe('my-repo');
    expect(repoBaseName('D:\\code\\my-repo')).toBe('my-repo');
    expect(repoBaseName('D:/code/my-repo/')).toBe('my-repo');
    expect(repoBaseName(null)).toBe('');
  });
});

describe('formatByteCount', () => {
  it('uses the binary units git prints, with fewer decimals as the number grows', () => {
    expect(formatByteCount(0)).toBe('0 B');
    expect(formatByteCount(512)).toBe('512 B');
    expect(formatByteCount(1536)).toBe('1.50 KiB');
    expect(formatByteCount(1024 ** 2 * 12.5)).toBe('12.5 MiB');
    expect(formatByteCount(1024 ** 2 * 123)).toBe('123 MiB');
    expect(formatByteCount(1024 ** 3 * 2)).toBe('2.00 GiB');
  });

  it('renders nothing for a value that is not a size', () => {
    expect(formatByteCount(Number.NaN)).toBe('');
    expect(formatByteCount(-1)).toBe('');
  });
});

describe('formatRemainingTime', () => {
  it('is coarse on purpose, because it is a guess', () => {
    expect(formatRemainingTime(1_200)).toBe('a few seconds left');
    expect(formatRemainingTime(12_000)).toBe('about 10s left');
    expect(formatRemainingTime(47_000)).toBe('about 45s left');
    expect(formatRemainingTime(58_000)).toBe('about 1 min left');
    expect(formatRemainingTime(150_000)).toBe('about 3 min left');
    expect(formatRemainingTime(3_600_000)).toBe('about 1 h left');
    expect(formatRemainingTime(5_400_000 + 60_000)).toBe('about 1 h 31 min left');
  });

  it('renders nothing for a value that is not a duration', () => {
    expect(formatRemainingTime(Number.NaN)).toBe('');
    expect(formatRemainingTime(-5)).toBe('');
  });
});

describe('clampPaneSize', () => {
  const sidebar = PANE_SPECS.sidebar;

  it('keeps a size that is already in range', () => {
    expect(clampPaneSize(sidebar, 400, 1600)).toBe(400);
  });

  it('holds the panel to its own limits', () => {
    expect(clampPaneSize(sidebar, 10, 1600)).toBe(sidebar.min);
    expect(clampPaneSize(sidebar, 5000, 4000)).toBe(sidebar.max);
  });

  it('gives the pane next to it its reserved space on a narrow window', () => {
    // A size saved on a wide monitor must not push the other panels off a
    // smaller one when it is restored.
    expect(clampPaneSize(sidebar, 600, 700)).toBe(700 - sidebar.reserve);
  });

  it('never inverts the range when the space left is smaller than the reserve', () => {
    expect(clampPaneSize(sidebar, 600, 300)).toBe(sidebar.min);
  });

  it('leaves the centre column usable when both side panels are dragged wide', () => {
    // The two side columns are clamped against each other, so `available`
    // already has the sibling's width taken off it.
    const history = PANE_SPECS.history;
    const window = 1280;

    const sidebarWidth = clampPaneSize(sidebar, 9999, window - history.fallback);
    const historyWidth = clampPaneSize(history, 9999, window - sidebarWidth);

    expect(window - sidebarWidth - historyWidth).toBeGreaterThanOrEqual(history.reserve);
  });

  it('falls back when localStorage holds something that is not a number', () => {
    expect(clampPaneSize(sidebar, Number('not a size'))).toBe(sidebar.fallback);
  });

  it('applies to the vertical panel the same way', () => {
    const commit = PANE_SPECS.commit;
    expect(clampPaneSize(commit, commit.min - 40, 1000)).toBe(commit.min);
    expect(clampPaneSize(commit, 300, 1000)).toBe(300);
  });
});

describe('pushButtonState', () => {
  function status(overrides: Partial<StatusResponse> = {}): StatusResponse {
    return {
      success: true,
      branch: 'main',
      tracking: 'origin/main',
      ahead: 0,
      behind: 0,
      detached: false,
      noCommits: false,
      staged: [],
      unstaged: [],
      conflicts: [],
      isMerging: false,
      isRebasing: false,
      ...overrides
    };
  }

  const origin: OriginResponse = {
    success: true,
    remoteUrl: 'git@github.com:owner/repo.git',
    protocol: 'ssh',
    host: 'github.com',
    canToggle: true,
    suggestedUrl: 'https://github.com/owner/repo.git'
  };

  it('says Publish for a branch that has no upstream yet', () => {
    const state = pushButtonState(status({ tracking: '' }), origin);

    expect(state.mode).toBe('publish');
    expect(state.label).toBe('Publish');
    expect(state.disabled).toBe(false);
  });

  it('says Push once the branch is tracking one', () => {
    const state = pushButtonState(status(), origin);

    expect(state.mode).toBe('push');
    // Push has always been an icon with no label, and stays that way.
    expect(state.label).toBe('');
  });

  it('stays Push when there is no origin to publish to', () => {
    // Publishing means creating the branch on a remote. Without one there is
    // nothing this button could publish to.
    expect(pushButtonState(status({ tracking: '' }), null).mode).toBe('push');
    expect(
      pushButtonState(status({ tracking: '' }), { ...origin, remoteUrl: '' }).mode
    ).toBe('push');
  });

  it('stays Push on a detached HEAD, which has no upstream to set', () => {
    expect(
      pushButtonState(status({ tracking: '', detached: true, branch: '(detached)' }), origin).mode
    ).toBe('push');
  });

  it('offers Publish but disables it until the first commit exists', () => {
    // git rejects a refspec naming an unborn branch, so the button says why
    // rather than letting the operation fail.
    const state = pushButtonState(status({ tracking: '', noCommits: true }), origin);

    expect(state.mode).toBe('publish');
    expect(state.disabled).toBe(true);
    expect(state.title).toMatch(/first commit/i);
  });

  it('falls back to Push before a repository is loaded', () => {
    expect(pushButtonState(null, origin).mode).toBe('push');
  });
});
