// Bulk "keep ours" / "keep theirs" for a conflicted file's text.

export type ConflictChoice = 'ours' | 'theirs';

/** A marker line: exactly seven characters, then a label or nothing. */
const isMarker = (line: string, char: '<' | '|' | '>'): boolean =>
  line.startsWith(char.repeat(7)) && /^(?:[ \t].*)?\r?\n?$/.test(line.slice(7));

/** The line between the sides, which never has a label. */
const isSeparator = (line: string): boolean => /^={7}\r?\n?$/.test(line);

/**
 * Replaces every conflict group with one side.
 *
 * In git's terms "ours" and "theirs" depend on the operation — during a
 * rebase they are the reverse of what most people expect — so the editor
 * shows the result for review rather than applying it blind.
 *
 * Read line by line, because either side can be empty: git writes nothing
 * between the markers when one branch deleted the lines. A `diff3` or `zdiff3`
 * group also has the common ancestor between `|||||||` and `=======`, which
 * belongs to neither side. A group without all its markers is left as it is.
 */
export function resolveConflictText(text: string, choice: ConflictChoice): string {
  let result = '';
  /** The group being read, exactly as it is in the file. */
  let group = '';
  let kept = '';
  let section: 'none' | 'ours' | 'base' | 'theirs' = 'none';

  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (isMarker(line, '<')) {
      // An earlier group that never ended is not ours to change.
      result += group;
      group = line;
      kept = '';
      section = 'ours';
      continue;
    }

    if (section === 'none') {
      result += line;
      continue;
    }

    group += line;

    if (section === 'ours' && isMarker(line, '|')) {
      section = 'base';
    } else if (section !== 'theirs' && isSeparator(line)) {
      section = 'theirs';
    } else if (section === 'theirs' && isMarker(line, '>')) {
      // Without a line break after the last marker there was none to keep.
      result += line.endsWith('\n') ? kept : kept.replace(/\r?\n$/, '');
      group = '';
      section = 'none';
    } else if (section === choice) {
      kept += line;
    }
  }

  return result + group;
}

/** Whether any conflict markers remain, so the UI can refuse to stage early. */
export function hasConflictMarkers(text: string): boolean {
  return /^<{7}|^={7}$|^>{7}/m.test(text);
}
