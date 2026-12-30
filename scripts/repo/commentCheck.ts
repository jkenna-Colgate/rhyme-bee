/** Runs the comment check over a range of commits or one edited file, and words its findings for each reader. */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { addedLines, isCheckedFile } from "./addedLines.ts";
import { commentFindings, RULES, type Finding } from "./commentFindings.ts";

/** What `head` adds since it left `base`, as committed. */
export function checkDiff(cwd: string, base: string, head: string): Finding[] {
  return [...addedLines(diff(cwd, `${base}...${head}`))]
    .filter(([path]) => isCheckedFile(path))
    .flatMap(([path, added]) => commentFindings(path, git(cwd, "show", `${head}:${path}`), added));
}

/** What the file named by a PostToolUse payload adds to the last commit. */
export function checkEdit(payload: string): Finding[] {
  const file: string = JSON.parse(payload).tool_input.file_path;
  const folder = dirname(file);
  // Asked of the edited file, because a subagent's worktree is not the project the session started in.
  const [root, prefix] = git(folder, "rev-parse", "--show-toplevel", "--show-prefix").split("\n");
  const path = `${prefix}${basename(file)}`;
  if (!isCheckedFile(path)) return [];

  const text = readFileSync(file, "utf8");
  const tracked = git(folder, "ls-files", "--", basename(file)) !== "";
  const added = tracked ? addedLines(diff(root!, "HEAD")).get(path) : everyLine(text);
  return added === undefined ? [] : commentFindings(path, text, added);
}

export function describeFinding(finding: Finding): string {
  return `${finding.path}:${finding.line} ${finding.rule}: ${message(finding)}`;
}

export function annotation(finding: Finding): string {
  const property = (value: string) => escapeData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const title = property(`Comment rule: ${finding.rule}`);
  return `::warning file=${property(finding.path)},line=${finding.line},title=${title}::${escapeData(message(finding))}`;
}

export function hookOutput(findings: Finding[]): string | undefined {
  if (findings.length === 0) return undefined;
  const additionalContext = [
    "The edit went through, but this file's uncommitted changes add comments that may break the Comments rule in AGENTS.md. Fix the ones that do, and keep any that earn their place.",
    ...findings.map(describeFinding),
  ].join("\n");
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
}

function message({ rule, matches }: Finding): string {
  return `${matches.map((match) => `"${match}"`).join(", ")}. ${RULES[rule].advice}`;
}

function escapeData(value: string): string {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function everyLine(text: string): Set<number> {
  return new Set(text.split("\n").map((_, i) => i + 1));
}

function diff(cwd: string, range: string): string {
  // The prefix and quoting are pinned because a user's git config can change both.
  return git(
    cwd,
    ...["-c", "core.quotePath=false", "diff", "--unified=0", "--find-renames", "--no-color", "--no-ext-diff"],
    ...["--src-prefix=a/", "--dst-prefix=b/", range, "--", ":/src", ":/web", ":/scripts"],
  );
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: Infinity, stdio: ["ignore", "pipe", "ignore"] });
}
