/**
 * The monthly workflow's run report, in `data/judge-runs/`.
 *
 *   npm run -s monthly:report -- [--appeals-step <outcome>]
 *
 * Reads what the earlier steps left in `data/monthly-run/`:
 *
 *   appeals.json     written by `npm run appeals:judge`
 *   tier-moves.log   the output of `npm run -s tier:moves`
 *   build.log        the output of `npm run build:index`, run after the writes
 *
 * and empties it, so one run's part never reaches the next report.
 * `--appeals-step` is GitHub's outcome for that step; by hand it is `success` when
 * `appeals.json` is there and `skipped` when not. Writes the commit subject to
 * `data/monthly-run/commit-message.txt`. Calls no model and writes nothing to the game.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { JUDGE } from "./judgeRun.ts";
import { nextRun, today, writeRunReport } from "./modelCall.ts";
import { MONTHLY_RUN_DIR, MONTHLY_STEM, monthlyReport, type AppealsPart } from "./monthlyRun.ts";
import { repoRoot } from "../shared/repoRoot.ts";

const dir = resolve(repoRoot, MONTHLY_RUN_DIR);
const part = (name: string) => resolve(dir, name);
const readIfPresent = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");

const appealsText = readIfPresent(part("appeals.json"));
const appeals = appealsText ? (JSON.parse(appealsText) as AppealsPart) : null;
const at = process.argv.indexOf("--appeals-step");
const appealsStep = at !== -1 && process.argv[at + 1] ? process.argv[at + 1]! : appeals ? "success" : "skipped";

const stem = MONTHLY_STEM(JUDGE.id);
const run = appeals?.run ?? nextRun(stem);
const date = appeals?.date ?? today();
const { report, subject } = monthlyReport({
  date,
  run,
  model: JUDGE.id,
  effort: JUDGE.effort,
  appealsStep,
  appeals,
  tierMovesLog: readIfPresent(part("tier-moves.log")),
  buildLog: readIfPresent(part("build.log")),
});

const path = writeRunReport(date, stem, run, report);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
writeFileSync(part("commit-message.txt"), `${subject}\n\nThe run report is ${relative(repoRoot, path).replace(/\\/g, "/")} (#274).\n`);
console.log(subject);
console.log(`report: ${path}`);
