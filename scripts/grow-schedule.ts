/**
 * Grow the Schedule by whole weeks (ADR-0012 amended 2026-10-11).
 *
 *   npm run schedule:grow -- [word ...] [--band MIN,MAX]           # say what would change
 *   npm run schedule:grow -- [word ...] [--band MIN,MAX] --write   # and write data/schedule.json
 *
 * Takes the words named and the spares `data/batches.json` says passed their
 * last Batch; `batch --seeds` gives a word with no place its Batch. Run by the
 * maintainer, present, after `npm run build:index`. The rules are `growSchedule`
 * (`src/scheduleGrowth.ts`). The Echo check reports and refuses nothing.
 * With `--write`, `--band` also replaces the band recorded in `data/schedule.json`,
 * so later growths default to it.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBatchRecord } from "../src/batch.ts";
import { echoLines, scheduleEchoes } from "../src/echo.ts";
import { addDays, localCalendarDate, type SizeBand } from "../src/schedule.ts";
import { growSchedule } from "../src/scheduleGrowth.ts";
import { loadIndex, readScheduleFile, writeScheduleFile } from "./judgeRun.ts";
import { repoRoot } from "./shared/repoRoot.ts";

const args = process.argv.slice(2);
const write = args.includes("--write");
const bandAt = args.indexOf("--band");
let band: SizeBand | undefined;
if (bandAt !== -1) {
  const [min, max] = (args[bandAt + 1] ?? "").split(",").map(Number);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min! > max!) {
    console.error("--band takes MIN,MAX, two whole numbers, the smaller first (--band 10,120).");
    process.exit(1);
  }
  band = { min: min!, max: max! };
}
const named = args.filter((a, i) => !a.startsWith("--") && (bandAt === -1 || i !== bandAt + 1));

const { raw, schedule } = readScheduleFile();
const batchesPath = resolve(repoRoot, "data", "batches.json");
const record = parseBatchRecord(existsSync(batchesPath) ? readFileSync(batchesPath, "utf8") : null);

// A player east of the maintainer may already be on tomorrow, and that day's
// week is the one in progress for them.
const today = addDays(localCalendarDate(), 1);
const index = loadIndex();
const growth = growSchedule(schedule, index, record, named, { today, band });

for (const { seed, named: asked, reasons } of growth.refused) {
  console.log(`Refused ${seed}${asked ? "" : " (waiting in data/batches.json)"}:`);
  for (const reason of reasons) console.log(`  ${reason}`);
}
if (growth.added.length > 0) {
  console.log(`${growth.added.length / 7} week(s) from ${growth.at}:`);
  for (const d of growth.added) {
    console.log(`  ${d.date} ${d.weekday}  ${d.seed.padEnd(14)} ${String(d.answerCount).padStart(4)} Answers  Difficulty ${d.difficulty}  ${d.rhymeKey}`);
  }
}
if (growth.spares.length > 0) {
  console.log(`Waiting for a whole week (${growth.spares.length} of 7): ${growth.spares.join(", ")}.`);
}

if (growth.grown === null) {
  const refusedNamed = growth.refused.some((r) => r.named);
  const why = refusedNamed ? "a Seed Word named was refused" : "fewer than seven Seed Words may join";
  console.log(`The Schedule is unchanged: ${why}.`);
  process.exit(refusedNamed ? 1 : 0);
}
// The Echo check over the grown Schedule. It blocks nothing: which day keeps its
// place is the maintainer's call, made in the same change.
const { lapStart: grownLap, days: grownDays } = growth.grown;
const change = { joining: growth.added.map((d) => d.date), before: scheduleEchoes(schedule.days, index, schedule.lapStart) };
for (const line of echoLines(scheduleEchoes(grownDays, index, grownLap), change)) {
  console.log(line);
}

if (!write) {
  console.log(`Nothing written. The lap would start ${growth.grown.lapStart}; pass --write to write data/schedule.json.`);
} else {
  const { lapStart, band: dealtBand, days } = growth.grown;
  const path = writeScheduleFile(raw, { lapStart, band: dealtBand, days });
  console.log(`Wrote ${path}: ${days.length} days, the lap from ${lapStart}.`);
}
