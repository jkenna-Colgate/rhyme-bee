/**
 *   npm run seeds:test -- [--re-rank] [--write]
 *
 * Run after `npm run build:index`, and after a reading lands on a scheduled Seed Word (ADR-0012 amended).
 * `--re-rank` re-ranks passing days too, which undoes the hand corrections made to the one past ranking.
 */

import { resolve } from "node:path";
import { echoLines, scheduleEchoes } from "../../src/echo.ts";
import { runSeedWordTest } from "../../src/seedWordRun.ts";
import { loadIndex } from "../shared/loadIndex.ts";
import { openDataFiles } from "../shared/dataFiles.ts";
import { repoRoot } from "../shared/repoRoot.ts";

const write = process.argv.includes("--write");
const reRank = process.argv.includes("--re-rank");
const data = openDataFiles(resolve(repoRoot, "data"));
const schedule = data.schedule.read();

const index = loadIndex();
const run = runSeedWordTest(schedule.days, index, { reRank });
console.log(
  `Seed Word test: ${schedule.days.length} scheduled days, ${run.changes.length} Seed Word(s) changed, ` +
    `${run.freePlay.length} Free Play${reRank ? " (re-ranking passing days too)" : ""}.`,
);
for (const { date, why, before, after } of run.changes) {
  console.log(
    `  ${date} ${before.weekday}  ${before.seed} -> ${after.seed} on ${after.rhymeKey} (${why}; ` +
      `${before.answerCount} -> ${after.answerCount} Answers, Difficulty ${before.difficulty} -> ${after.difficulty})`,
  );
}
for (const { date, seed, rhymeKey, detail } of run.freePlay) {
  console.log(`  Free Play ${date}: ${seed} on ${rhymeKey}. ${detail}`);
}

const joining = run.changes.map((c) => c.date);
const before = joining.length > 0 ? scheduleEchoes(schedule.days, index, schedule.lapStart) : [];
for (const line of echoLines(scheduleEchoes(run.days, index, schedule.lapStart), { joining, before })) {
  console.log(line);
}

if (write && run.changes.length > 0) {
  data.schedule.rewrite({ days: run.days });
  console.log(`Wrote ${data.schedule.path}.`);
} else if (run.changes.length > 0) {
  console.log("Nothing written. Pass --write to write these to data/schedule.json.");
}
