// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Elements } from '../src/renderer/dom/elements';

const getConflictFile = vi.hoisted(() => vi.fn());
const resolveConflict = vi.hoisted(() => vi.fn());
vi.mock('../src/renderer/api/endpoints', () => ({ getConflictFile, resolveConflict }));
vi.mock('../src/renderer/features/tools', () => ({ launchToolForKind: vi.fn() }));
vi.mock('../src/renderer/ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/log', () => ({ logToTerminal: vi.fn() }));

import {
  initConflicts,
  openConflictResolver,
  saveConflictResolution
} from '../src/renderer/features/conflicts';

const textarea = document.createElement('textarea');
const save = document.createElement('button');
const ours = document.createElement('button');
const theirs = document.createElement('button');

beforeEach(() => {
  getConflictFile.mockReset();
  resolveConflict.mockReset().mockResolvedValue({ success: true });
  initConflicts(
    {
      conflictModal: document.createElement('div'),
      conflictTextarea: textarea,
      conflictFilePathBadge: document.createElement('span'),
      btnConflictKeepOurs: ours,
      btnConflictKeepTheirs: theirs,
      btnSaveConflictResolution: save,
      btnExternalMerge: document.createElement('button')
    } as unknown as Elements,
    async () => {}
  );
});

describe('the conflict window', () => {
  it('cannot save before the file has loaded', async () => {
    let finish: (value: { rawContent: string }) => void = () => {};
    getConflictFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));

    const opening = openConflictResolver('a.txt');
    expect([save.disabled, ours.disabled, theirs.disabled]).toEqual([true, true, true]);
    expect(textarea.readOnly).toBe(true);
    await saveConflictResolution();
    expect(resolveConflict).not.toHaveBeenCalled();

    finish({ rawContent: 'text\n' });
    await opening;
    expect([save.disabled, ours.disabled, theirs.disabled]).toEqual([false, false, false]);
    expect(textarea.readOnly).toBe(false);
    await saveConflictResolution();
    expect(resolveConflict).toHaveBeenCalledWith('a.txt', 'text\n');
  });

  it('never saves the message of a failed load', async () => {
    getConflictFile.mockRejectedValue(new Error('File not found'));

    await openConflictResolver('a.txt');
    expect(textarea.value).toContain('File not found');
    expect(save.disabled).toBe(true);
    await saveConflictResolution();
    expect(resolveConflict).not.toHaveBeenCalled();
  });

  it('ignores a file that arrives after another one was opened', async () => {
    let finishFirst: (value: { rawContent: string }) => void = () => {};
    getConflictFile
      .mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce({ rawContent: 'second' });

    const first = openConflictResolver('first.txt');
    await openConflictResolver('second.txt');
    finishFirst({ rawContent: 'first' });
    await first;

    await saveConflictResolution();
    expect(resolveConflict).toHaveBeenCalledWith('second.txt', 'second');
  });

  it.each([
    ['CRLF', 'one\r\ntwo\r\n'],
    ['LF', 'one\ntwo\n']
  ])('keeps %s line endings', async (_name, rawContent) => {
    getConflictFile.mockResolvedValue({ rawContent });

    await openConflictResolver('a.txt');
    // What a browser's textarea gives back, whatever was put in.
    textarea.value = textarea.value.replace(/\r\n/g, '\n');
    await saveConflictResolution();
    expect(resolveConflict).toHaveBeenCalledWith('a.txt', rawContent);
  });
});
