/**
 * ADR-0004's question: how many playable Rhyme Keys does English contain? Prints
 * the family-size histogram over every Rhyme Key and the candidate Seed Word count.
 *
 *   npm run histogram
 *
 * `BAND_MIN` / `BAND_MAX` set the size band. Needs `npm run build:index` first.
 */

import { curate, DEFAULT_PLAYABLE_BAND } from "../../src/curation.ts";
import { loadIndex } from "../shared/loadIndex.ts";

const index = loadIndex();

const MIN = Number(process.env.BAND_MIN ?? DEFAULT_PLAYABLE_BAND.min);
const MAX = Number(process.env.BAND_MAX ?? DEFAULT_PLAYABLE_BAND.max);

const report = curate(index, { sizeBand: { min: MIN, max: MAX } });

console.log(`Distinct Rhyme Keys: ${report.families.length}`);
console.log(`Candidate Seed Words in band [${MIN}, ${MAX}]: ${report.candidates.length}`);
console.log("");

const merged = report.families.filter((f) => f.mergedKeys.length > 0);
console.log(`Schwa Twin merges (issue #110): ${merged.length}`);
for (const family of merged) {
  console.log(`  ${family.rhymeKey} absorbed ${family.mergedKeys.join(", ")} (${family.representative})`);
}
console.log("");
console.log("Answers  Families");
for (const count of [...report.histogram.keys()].sort((a, b) => a - b)) {
  const families = report.histogram.get(count)!;
  console.log(`${String(count).padStart(7)}  ${"#".repeat(Math.min(families, 60))} ${families}`);
}
