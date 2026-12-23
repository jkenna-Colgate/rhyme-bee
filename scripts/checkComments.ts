/**
 * Checks the comment lines a change adds against the Comments rule in AGENTS.md.
 *
 *   npx tsx scripts/checkComments.ts --base main [--head HEAD] [--github] [--strict]
 *   node scripts/checkCommentsHook.mjs --hook   (a PostToolUse payload on stdin)
 */

import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { annotation, checkDiff, checkEdit, describeFinding, hookOutput } from "./commentCheck.ts";
import { RULES } from "./commentFindings.ts";

const { values: flags } = parseArgs({
  options: {
    base: { type: "string" },
    head: { type: "string", default: "HEAD" },
    github: { type: "boolean", default: false },
    strict: { type: "boolean", default: false },
    hook: { type: "boolean", default: false },
  },
});

if (flags.hook) {
  const output = hookOutput(checkEdit(await text(process.stdin)));
  if (output !== undefined) process.stdout.write(output);
} else {
  if (flags.base === undefined) throw new Error("--base needs a commit to compare against, e.g. --base main");
  const findings = checkDiff(process.cwd(), flags.base, flags.head);
  const failing = findings.filter(({ rule }) => RULES[rule].severity === "fail");
  const warning = findings.filter(({ rule }) => RULES[rule].severity === "warn");
  // GitHub shows only a step's first few annotations, so the failing rules go first.
  for (const finding of [...failing, ...warning]) {
    console.log(flags.github ? annotation(finding) : `${RULES[finding.rule].severity} ${describeFinding(finding)}`);
  }
  console.log(`Comment check: ${failing.length} fail, ${warning.length} warn.`);
  if (flags.strict && failing.length > 0) process.exitCode = 1;
}
