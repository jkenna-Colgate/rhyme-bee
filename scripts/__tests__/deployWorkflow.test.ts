/**
 * The deploy workflow (#273, ADR-0013 amended 2026-10-26), read as text.
 *
 * What it promises is GitHub's to keep: a step that fails stops every step
 * after it. These tests hold the things an edit to the file could quietly
 * undo, each one a line somebody adds while chasing a red build: a check moved
 * after the deploy, a `continue-on-error` on a flaky step, a background build
 * whose failure nobody waits for, and an artifact upload of `data/` or
 * `dist-data/` for debugging, which would publish the prevalence norms the
 * amendment keeps private.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  new URL("../../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);

interface Step {
  block: string;
  /** The `run:` script, one-line or block scalar, or "" for a `uses:` step. */
  script: string;
}

const steps: Step[] = workflow
  .split(/^(?=\s*- name:)/m)
  .slice(1)
  .map((block) => ({ block, script: runScript(block) }));

function runScript(block: string): string {
  const lines = block.split("\n");
  const at = lines.findIndex((line) => /^\s*run:/.test(line));
  if (at === -1) return "";
  const inline = lines[at]!.replace(/^\s*run:\s*/, "").trim();
  if (inline !== "|") return inline;
  const indent = (line: string) => line.length - line.trimStart().length;
  const body: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() !== "" && indent(line) <= indent(lines[at]!)) break;
    body.push(line.trim());
  }
  return body.join("\n").trim();
}

/** Each simple command in a script, redirections dropped, comment lines skipped. */
function commands(script: string): string[] {
  return script
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .flatMap((line) => line.replace(/\s+\d*(>>?|<)&?\s*("[^"]*"|\S+)/g, "").split(/&&|\|\||[;&|{}()]/))
    .map((command) => command.trim())
    .filter(Boolean);
}

/** The index of the step whose script runs `command`. */
function stepIndexRunning(command: string): number {
  const index = steps.findIndex(({ script }) => commands(script).includes(command));
  if (index === -1) throw new Error(`No step runs \`${command}\`.`);
  return index;
}

const BUILD = "npm run build:index";
const CHECKS = ["npm test", "npm run typecheck", "npx tsc --noEmit -p web/tsconfig.json"];
const WEB_BUILD = "npm run --prefix web build";
const DEPLOY = "npm run --prefix web deploy";
const SCHEDULE_DIFF = "git diff --quiet -- data/schedule.json";

/**
 * Git for Windows' own bash: a bare `bash` on Windows can resolve to WSL's,
 * which cannot see a Windows temp path.
 */
function bash(): string {
  if (process.platform !== "win32") return "bash";
  const gitCore = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
  return resolve(gitCore, "../../../bin/bash.exe");
}

/**
 * Run the step that builds the index under `bash -e`, as GitHub does, with
 * `npm`, `npx` and `git` stubbed so the commands named in `failing` exit 1. A
 * name ending `#n` fails only that command's nth run.
 */
function runBuildStep(failing: string[]): { status: number | null; ran: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "rhyme-bee-deploy-step-")).replaceAll("\\", "/");
  try {
    const stubs = [
      `stub() { echo "$1" >> "${dir}/ran"; n=$(grep -cxF -- "$1" "${dir}/ran"); case "|$FAIL|" in *"|$1|"*|*"|$1#$n|"*) return 1;; esac; }`,
      `npm() { stub "npm $*"; }`,
      `npx() { stub "npx $*"; }`,
      `git() { stub "git $*"; }`,
    ].join("\n");
    writeFileSync(join(dir, "step.sh"), `${stubs}\n${steps[stepIndexRunning(BUILD)]!.script}\n`);
    const result = spawnSync(bash(), ["-e", `${dir}/step.sh`], {
      env: { ...process.env, RUNNER_TEMP: dir, FAIL: failing.join("|") },
      encoding: "utf8",
    });
    if (result.error !== undefined) throw result.error;
    const ran = readFileSync(join(dir, "ran"), "utf8").split("\n").filter(Boolean);
    return { status: result.status, ran };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the deploy workflow", () => {
  it("fetches the sources before building the index", () => {
    expect(stepIndexRunning("npm run sources:fetch")).toBeLessThan(stepIndexRunning(BUILD));
  });

  it("builds the index and runs every check before the web build, and deploys last", () => {
    const web = stepIndexRunning(WEB_BUILD);
    for (const command of [BUILD, ...CHECKS]) expect(stepIndexRunning(command)).toBeLessThan(web);
    expect(web).toBeLessThan(stepIndexRunning(DEPLOY));
    expect(steps.filter(({ script }) => script !== "").at(-1)!.script).toBe(DEPLOY);
  });

  it("names the index only once it is built", () => {
    expect(stepIndexRunning('tee -a "$GITHUB_STEP_SUMMARY"')).toBeGreaterThan(stepIndexRunning(BUILD));
  });

  it("runs the step under GitHub's default bash, which stops on a failing command", () => {
    expect(workflow).not.toMatch(/^\s*shell:/m);
  });

  it("runs the build and every check, and passes when they all do", () => {
    const { status, ran } = runBuildStep([]);
    expect(status).toBe(0);
    expect([...ran].sort()).toEqual([BUILD, ...CHECKS, SCHEDULE_DIFF].sort());
  });

  it.each([BUILD, ...CHECKS])("fails the step when `%s` fails", (command) => {
    expect(runBuildStep([command]).status).not.toBe(0);
  });

  describe("when the build's repair rewrites the schedule", () => {
    it("runs the tests again and passes when they pass", () => {
      const { status, ran } = runBuildStep([SCHEDULE_DIFF]);
      expect(status).toBe(0);
      expect(ran.filter((command) => command === "npm test")).toHaveLength(2);
    });

    it("fails the step when the second run fails", () => {
      expect(runBuildStep([SCHEDULE_DIFF, "npm test#2"]).status).not.toBe(0);
    });

    it("judges the tests by the second run, since the first may have read the old or a half-written file", () => {
      expect(runBuildStep([SCHEDULE_DIFF, "npm test#1"]).status).toBe(0);
    });
  });

  it("runs the tests once when the schedule is unchanged", () => {
    expect(runBuildStep([]).ran.filter((command) => command === "npm test")).toHaveLength(1);
  });

  it("lets no step fail without stopping the deploy", () => {
    expect(workflow).not.toMatch(/continue-on-error/);
  });

  it("deploys only once the setup check has passed", () => {
    expect(steps[stepIndexRunning(DEPLOY)]!.block).toMatch(
      /^\s*if:\s*vars\.SETUP_CHECK_PASSED == 'true'\s*$/m,
    );
  });

  it("uploads no artifact, so the private sources never leave the runner", () => {
    expect(workflow).not.toMatch(/upload-artifact/);
  });
});
