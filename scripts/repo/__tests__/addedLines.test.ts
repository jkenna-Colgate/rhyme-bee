import { describe, expect, it } from "vitest";
import { addedLines, isCheckedFile } from "../addedLines.ts";

function parsed(diff: string): Record<string, number[]> {
  return Object.fromEntries([...addedLines(diff)].map(([path, lines]) => [path, [...lines]]));
}

describe("addedLines", () => {
  it("numbers the added lines of each file as they stand after the change", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 111..222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -3 +3,2 @@ function f() {",
      "-old",
      "+new",
      "+newer",
      "@@ -10,2 +11,0 @@",
      "-gone",
      "-gone too",
      "@@ -20,0 +20 @@",
      "+last",
      "diff --git a/web/b c.tsx b/web/b c.tsx",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/web/b c.tsx\t",
      "@@ -0,0 +1,2 @@",
      "+one",
      "+two",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    expect(parsed(diff)).toEqual({ "src/a.ts": [3, 4, 20], "web/b c.tsx": [1, 2] });
  });

  it("is not fooled by an added or removed line that looks like a header", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -1 +1,3 @@",
      "--- a/src/not-a-header.ts",
      "+++ b/src/not-a-header.ts",
      "+@@ -1 +90 @@",
      "+plain",
      "",
    ].join("\n");
    expect(parsed(diff)).toEqual({ "src/a.ts": [1, 2, 3] });
  });

  it("gives a deleted or a purely renamed file no lines", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "deleted file mode 100644",
      "--- a/src/a.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-gone",
      "diff --git a/src/b.ts b/src/c.ts",
      "similarity index 100%",
      "rename from src/b.ts",
      "rename to src/c.ts",
      "",
    ].join("\n");
    expect(parsed(diff)).toEqual({});
  });
});

describe("isCheckedFile", () => {
  it.each(["src/session.ts", "web/src/App.tsx", "web/worker/index.ts", "scripts/explore/play.ts", "scripts/run.mjs"])(
    "checks %s",
    (path) => expect(isCheckedFile(path)).toBe(true),
  );

  it.each([
    "src/__tests__/session.test.ts",
    "src/__fixtures__/build.ts",
    "web/dev/__tests__/routeCall.ts",
    "web/src/App.test.tsx",
    "scripts/play.spec.ts",
    "docs/adr/0001.md",
    "web/src/styles.css",
    "vitest.config.ts",
    "data/src/x.ts",
  ])("skips %s", (path) => expect(isCheckedFile(path)).toBe(false));
});
