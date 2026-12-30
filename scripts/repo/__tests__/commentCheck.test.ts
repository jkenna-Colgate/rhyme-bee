import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { annotation, checkDiff, checkEdit, hookOutput } from "../commentCheck.ts";
import type { Finding } from "../commentFindings.ts";

const hookScript = fileURLToPath(new URL("../checkCommentsHook.mjs", import.meta.url));
const breaksEveryRule = "// It used to hold 64 words\n// in four files, see #123,\n// deliberately.\n// d\n// e\n";

let repo: string;

function git(...args: string[]): void {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...args], {
    cwd: repo,
    stdio: "ignore",
  });
}

function write(path: string, text: string): string {
  const full = join(repo, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

function commit(): void {
  git("add", "-A");
  git("commit", "-m", "c");
}

function payload(path: string): string {
  return JSON.stringify({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: path } });
}

beforeEach(() => {
  repo = realpathSync.native(mkdtempSync(join(tmpdir(), "comment-check-")));
  git("init", "-b", "main");
  write("src/old.ts", `${breaksEveryRule}export const a = 1;\n`);
  commit();
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("checkDiff", () => {
  it("reports what a branch adds and nothing the base already held", () => {
    git("checkout", "-b", "work");
    write("src/old.ts", `${breaksEveryRule}export const a = 2;\n// See #7.\n`);
    write("src/__tests__/old.test.ts", breaksEveryRule);
    write("docs/old.md", breaksEveryRule);
    commit();
    write("src/uncommitted.ts", "// See #8.\n");

    expect(checkDiff(repo, "main", "HEAD")).toEqual([{ path: "src/old.ts", line: 7, rule: "ticket", matches: ["#7"] }]);
  });

  it("leaves out what the base gained after the branch left it", () => {
    git("checkout", "-b", "work");
    git("checkout", "main");
    write("src/later.ts", "// See #9.\n");
    commit();

    expect(checkDiff(repo, "main", "work")).toEqual([]);
  });

  it("says nothing about a file that only moved", () => {
    git("checkout", "-b", "work");
    git("mv", "src/old.ts", "src/moved.ts");
    commit();

    expect(checkDiff(repo, "main", "HEAD")).toEqual([]);
  });
});

describe("checkEdit", () => {
  it("reports the edited file's uncommitted lines and no unchanged comment", () => {
    const path = write("src/old.ts", `// See #7.\n${breaksEveryRule}export const a = 1;\n`);
    write("src/other.ts", "// See #8.\n");

    expect(checkEdit(payload(path))).toEqual([{ path: "src/old.ts", line: 1, rule: "ticket", matches: ["#7"] }]);
  });

  it("takes a new untracked file as all added", () => {
    const path = write("web/src/new.ts", "run();\n// See #7.\n");
    expect(checkEdit(payload(path))).toMatchObject([{ path: "web/src/new.ts", line: 2, rule: "ticket" }]);
  });

  it("skips a test file and a file outside the checked folders", () => {
    expect(checkEdit(payload(write("src/__tests__/new.test.ts", breaksEveryRule)))).toEqual([]);
    expect(checkEdit(payload(write("tools/new.ts", breaksEveryRule)))).toEqual([]);
  });
});

describe("what each reader is given", () => {
  const finding: Finding = { path: "src/a.ts", line: 3, rule: "ticket", matches: ["#7"] };

  it("hands the agent the file, line, rule and where the content belongs, without a decision to block", () => {
    const output = JSON.parse(hookOutput([finding])!);
    expect(Object.keys(output)).toEqual(["hookSpecificOutput"]);
    expect(output.hookSpecificOutput.hookEventName).toBe("PostToolUse");
    expect(output.hookSpecificOutput.additionalContext).toContain(
      'src/a.ts:3 ticket: "#7". A ticket reference belongs in the commit message or the PR body.',
    );
  });

  it("hands the agent nothing when there is nothing to say", () => {
    expect(hookOutput([])).toBeUndefined();
  });

  it("escapes what GitHub would read as part of the annotation", () => {
    expect(annotation({ path: "src/a,b.ts", line: 3, rule: "figure", matches: ["50%"] })).toMatch(
      /^::warning file=src\/a%2Cb\.ts,line=3,title=Comment rule%3A figure::"50%25"\. /,
    );
  });
});

describe("the hook command", () => {
  function runHook(script: string, input: string) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, "--hook"], { input, encoding: "utf8" });
    return { status, stdout, stderr };
  }

  it("prints the findings as context and exits 0", () => {
    const path = write("src/new.ts", "// See #7.\n");
    const { status, stdout } = runHook(hookScript, payload(path));
    expect(status).toBe(0);
    expect(JSON.parse(stdout).hookSpecificOutput.additionalContext).toContain("src/new.ts:1 ticket");
  });

  it("exits 0 in silence when the dependencies are not installed", () => {
    const copy = join(repo, "scripts", "checkCommentsHook.mjs");
    mkdirSync(dirname(copy));
    copyFileSync(hookScript, copy);
    expect(runHook(copy, payload(write("src/new.ts", "// See #7.\n")))).toEqual({ status: 0, stdout: "", stderr: "" });
  });

  it.each([
    ["no payload", ""],
    ["a payload that is not JSON", "{"],
    ["a payload with no file", "{}"],
    ["a file that is not there", payload(join(tmpdir(), "no-such-folder", "src", "a.ts"))],
  ])("exits 0 in silence on %s", (_, input) => {
    expect(runHook(hookScript, input)).toEqual({ status: 0, stdout: "", stderr: "" });
  });
});
