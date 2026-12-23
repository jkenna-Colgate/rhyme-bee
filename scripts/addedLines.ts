/** Reads the lines a `git diff --unified=0` adds, and says which files the comment check covers. */

export function addedLines(diff: string): Map<string, Set<number>> {
  const files = new Map<string, Set<number>>();
  let path: string | undefined;
  let removedLeft = 0;
  let addedLeft = 0;
  let next = 0;
  for (const line of diff.split("\n")) {
    // The hunk's own counts say what is content: a changed line can look like a header.
    if (removedLeft > 0 && line.startsWith("-")) {
      removedLeft--;
    } else if (addedLeft > 0 && line.startsWith("+")) {
      addedLeft--;
      if (path !== undefined) files.set(path, (files.get(path) ?? new Set()).add(next));
      next++;
    } else if (line.startsWith("+++ ")) {
      // Git ends a path that holds a space with a tab.
      path = /^\+\+\+ b\/(.*?)\t?$/.exec(line)?.[1];
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk === null) continue;
      removedLeft = Number(hunk[1] ?? 1);
      next = Number(hunk[2]);
      addedLeft = Number(hunk[3] ?? 1);
    }
  }
  return files;
}

export function isCheckedFile(path: string): boolean {
  return (
    /^(?:src|web|scripts)\/.*\.[cm]?[jt]sx?$/.test(path) &&
    !/(?:^|\/)(?:__tests__|__fixtures__)\//.test(path) &&
    !/\.(?:test|spec)\.\w+$/.test(path)
  );
}
