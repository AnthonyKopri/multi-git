// Parser for unified `git diff` / `git show` output.
import type { DiffLine } from '../../shared/git-types';

export function parseGitDiffText(diffText: string): DiffLine[] {
  const result: DiffLine[] = [];
  let oldLineNum = 0;
  let newLineNum = 0;
  let inDiff = false;
  let inHunk = false;

  const lines = diffText.split('\n');
  // Git ends its last line with a newline, which leaves one empty element. It
  // is not a line of the file.
  if (lines.at(-1) === '') {
    lines.pop();
  }

  for (const line of lines) {
    // Everything before the first "diff --git" is commit metadata.
    if (line.startsWith('diff --git')) {
      inDiff = true;
      inHunk = false;
      continue;
    }

    // Up to a file's first hunk there are only header lines: the index, the
    // modes, "--- a/x", "+++ b/x". They are told apart by where they stand, not
    // by how they start: inside a hunk, "--- note" is a deleted "-- note", which
    // is how SQL, Lua and Haskell write a comment.
    if (!inDiff || (!inHunk && !line.startsWith('@@'))) {
      continue;
    }

    // "\ No newline at end of file" annotates the preceding line rather than
    // being content of its own. Counting it would shift every line number
    // after it by one.
    if (line.startsWith('\\')) {
      continue;
    }

    if (line.startsWith('@@')) {
      const match = line.match(/@@ -(\d+),?\d* \+(\d+),?\d* @@/);
      if (match?.[1] && match[2]) {
        inHunk = true;
        oldLineNum = Number.parseInt(match[1], 10);
        newLineNum = Number.parseInt(match[2], 10);
        result.push({ type: 'hunk', content: line, oldLine: null, newLine: null });
      }
      continue;
    }

    if (line.startsWith('+')) {
      result.push({
        type: 'addition',
        content: line.substring(1),
        oldLine: null,
        newLine: newLineNum++
      });
    } else if (line.startsWith('-')) {
      result.push({
        type: 'deletion',
        content: line.substring(1),
        oldLine: oldLineNum++,
        newLine: null
      });
    } else {
      // Context lines carry a leading space, which substring(1) removes.
      result.push({
        type: 'normal',
        content: line.substring(1),
        oldLine: oldLineNum++,
        newLine: newLineNum++
      });
    }
  }

  return result;
}
