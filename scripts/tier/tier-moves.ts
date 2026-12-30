/**
 * Move to Answer the Bonus Words enough players produce (ADR-0015 amended), and report.
 *
 *   npm run tier:moves              replay, append the moves, report
 *   npm run tier:moves -- --dry-run  replay and report, write nothing
 *
 * Replays the records `npm run records:pull` brought home against the built index.
 * Appends to `data/tier-moves.csv`, never `data/tier-overrides.csv`; the next
 * build merges the moves over the editor's verdicts and under a locked one.
 * Non-interactive for the monthly workflow: exits 0 whether or not anything
 * moved, and 1 only when a file it needs cannot be read.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadRhymeIndex } from "../../src/loader.ts";
import { parsePrevalenceCsv, parseWordList } from "../../src/pipeline.ts";
import { indexArtifactPath } from "../shared/indexArtifact.ts";
import { readPulledRecords, SESSION_RECORDS_DIR } from "../players/sessionRecordStore.ts";
import { runTierMoves } from "./tierMovesRun.ts";
import { openDataFiles } from "../shared/dataFiles.ts";
import { repoRoot } from "../shared/repoRoot.ts";

const data = openDataFiles(resolve(repoRoot, "data"));
const dryRun = process.argv.includes("--dry-run");

const pulled = readPulledRecords(resolve(repoRoot, SESSION_RECORDS_DIR));
const existing = data.tierMoves.text();

const run = runTierMoves({
  records: pulled.records,
  openIndex: () => loadRhymeIndex(indexArtifactPath(resolve(repoRoot, "dist-data"))),
  measured: parsePrevalenceCsv(readFileSync(resolve(data.folder, "prevalence.csv"), "utf8")),
  names: parseWordList(readFileSync(resolve(data.folder, "names.txt"), "utf8")),
  overrides: data.tierOverrides.text(),
  moves: existing,
  now: new Date().toISOString(),
});

for (const path of pulled.unreadable) console.log(`  ! ${path} holds no readable Session Record.`);
for (const line of run.report) console.log(line);

if (run.moves.length === 0) {
  console.log("data/tier-moves.csv unchanged.");
} else if (dryRun) {
  console.log("Dry run: data/tier-moves.csv unchanged.");
} else {
  data.tierMoves.append(run.moves);
  console.log(`${existing.trim() === "" ? "Wrote" : "Appended to"} data/tier-moves.csv. Rebuild the index to ship the moves.`);
}
