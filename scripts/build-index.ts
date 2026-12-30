/**
 * Offline pipeline: build the Rhyme Index artifact from pinned raw data.
 *
 *   npm run build:index
 *
 * Reads `data/` (the large uncommitted sources come from `npm run sources:fetch`,
 * see `sourceMirror.ts`) and writes the content-addressed artifact
 * (`indexArtifact.ts`) and its reports to `dist-data/`. Also writes
 * `data/schedule.json`, the one file in `data/` it may touch, when the Continuity
 * check repairs a day. No network.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { manufactureIndexData } from "../src/manufacture.ts";
import { checkContinuity, continuityLines } from "../src/continuity.ts";
import { parseSchedule } from "../src/schedule.ts";
import { deserialise, serialise } from "../src/serialise.ts";
import { DEFAULT_SCORING_CONFIG } from "../src/scoring.ts";
import { checkTierSentinels } from "../src/tierOverride.ts";
import { listedSeedWords } from "../src/unconfirmedRhymes.ts";
import { ANSWER_LINE } from "../src/verdict.ts";
import { MANIFEST_FILENAME, missingInputs, writeIndexArtifact } from "./indexArtifact.ts";
import { buildRefusal, checkLocalSources } from "./sourceMirror.ts";
import { openDataFiles } from "./shared/dataFiles.ts";
import { repoRoot } from "./shared/repoRoot.ts";

const files = openDataFiles(resolve(repoRoot, "data"));
const outDir = resolve(repoRoot, "dist-data");

// The Answer line the Tier sitting placed (ADR-0003, amended): `docility` (1.03)
// is an Answer and `servility` (0.84) a Bonus Word. The env var override is held
// to the sentinels below.
const KNOWNNESS_THRESHOLD = process.env.KNOWNNESS_THRESHOLD === undefined
  ? ANSWER_LINE
  : Number(process.env.KNOWNNESS_THRESHOLD);

// Before any data is read (ADR-0015): a moved threshold or rare cutoff must fail
// the build loudly, naming the sentinel, rather than silently re-tier every word
// the editor ever judged.
const sentinelFaults = checkTierSentinels({
  knownnessThreshold: KNOWNNESS_THRESHOLD,
  scoring: DEFAULT_SCORING_CONFIG,
});
if (sentinelFaults.length > 0) {
  const lines = sentinelFaults.map(
    (fault) =>
      `  "${fault.verdict}" (${fault.value}) was chosen to be ${fault.expected}, but the ` +
      `current "${fault.knob}" makes it ${fault.actual}.`,
  );
  throw new Error(
    `Tier override sentinel check failed — a scoring knob has moved underneath a committed ` +
      `override (ADR-0015):\n${lines.join("\n")}`,
  );
}

// The uncommitted sources must be the bytes `data/sources.sha256` pins, which CI
// fetches too, or the two builders ship different judges from one commit (ADR-0013).
const sourceFaults = checkLocalSources(files.folder);
if (sourceFaults.length > 0) {
  console.error(buildRefusal(sourceFaults));
  process.exit(1);
}

function read(name: string): string {
  return readFileSync(resolve(files.folder, name), "utf8");
}

// A missing Demotion list would read as no Demotions, and the build would serve every name on it as a word.
const missing = missingInputs(repoRoot);
if (missing.length > 0) throw new Error(`The index was not built. Missing: ${missing.join(", ")}.`);

const sources = JSON.parse(read("sources.json")) as Record<string, string>;

// The whole stage order lives behind this one call (`src/manufacture.ts`), so the
// script cannot run a stage out of turn, twice, or not at all.
const { data, demoted, derived, dropped, overridden, moved, excepted, unconfirmed } = manufactureIndexData({
  cmudict: read("cmudict.dict"),
  words: read("words.txt"),
  names: read("names.txt"),
  prevalence: read("prevalence.csv"),
  demotions: files.demotions.text(),
  supplement: files.supplement.text(),
  tierOverrides: files.tierOverrides.text(),
  tierMoves: files.tierMoves.text(),
  normalisationExceptions: files.normalisationExceptions.text(),
  unconfirmedRhymes: files.unconfirmedRhymes.text(),
});

mkdirSync(outDir, { recursive: true });
const artifact = serialise(data, { knownnessThreshold: KNOWNNESS_THRESHOLD }, sources);
const manifest = writeIndexArtifact(outDir, JSON.stringify(artifact));
writeFileSync(resolve(outDir, "dropped-report.json"), JSON.stringify(dropped, null, 2));

// Every word coverage derivation gave a reading to, so over-generation is visible.
writeFileSync(resolve(outDir, "derived-report.json"), JSON.stringify(derived, null, 2));

// The artifact name first: it identifies the judge a player is running.
console.log(`Wrote ${manifest.index} (manifest: ${MANIFEST_FILENAME}).`);
console.log(
  `Built index: ${data.pronunciations.size} pronunciations, ${data.words.size} words, ` +
    `${data.prevalence.size} prevalence entries, ${derived.length} derived, ` +
    `${dropped.length} dropped. Threshold ${KNOWNNESS_THRESHOLD}.`,
);

// A demotion whose word the upstream list no longer holds is dead weight, and
// the file is hand-maintained, so say so rather than letting it accumulate.
const stale = demoted.filter((d) => !d.hadWordhood);
console.log(
  `Demoted ${demoted.length} words (${demoted.filter((d) => d.reason === "proper-noun").length} ` +
    `proper nouns)${stale.length > 0 ? `; ${stale.length} stale: ${stale.map((d) => d.word).join(", ")}` : ""}.`,
);

// A hand-written exception line that did nothing is named with its reason, and
// the index was built as if it were absent.
const exceptionLine = (e: { word: string; reading: readonly string[] }) => `${e.word} ${e.reading.join(" ")}`;
console.log(
  `Normalisation Exceptions: ${excepted.applied.length} applied` +
    `${excepted.refused.length > 0 ? `; ${excepted.refused.length} refused: ${excepted.refused.map((r) => `${exceptionLine(r)} (${r.reason === "only-reading" ? "the word's only reading" : "not a reading Normalisation appended"})`).join(", ")}` : ""}` +
    `${excepted.stale.length > 0 ? `; ${excepted.stale.length} stale, the word does not hold the reading: ${excepted.stale.map(exceptionLine).join(", ")}` : ""}` +
    `${excepted.malformed.length > 0 ? `; ${excepted.malformed.length} unreadable, ignored: ${excepted.malformed.join(" | ")}` : ""}.`,
);

// A reversed override is the file's record of a word the editor changed their mind about.
const reversed = overridden.filter((o) => o.rows > 1);
console.log(
  `Tier-overrode ${overridden.length} words` +
    `${reversed.length > 0 ? ` (${reversed.length} reversed: ${reversed.map((o) => o.word).join(", ")})` : ""}.`,
);

// The Tier moves from Session Records: what each did over the editor.
const overrode = moved.filter((m) => m.overrode !== null);
const lockedOut = moved.filter((m) => m.locked);
console.log(
  `Tier-moved ${moved.length - lockedOut.length} words to Answer` +
    `${overrode.length > 0 ? `; over the editor's verdict on ${overrode.map((m) => m.word).join(", ")}` : ""}` +
    `${lockedOut.length > 0 ? `; held by the editor's lock: ${lockedOut.map((m) => m.word).join(", ")}` : ""}.`,
);

// The Unconfirmed Rhyme list is written by a job, so a line that stopped mattering is named.
console.log(
  `Unconfirmed Rhymes: ${unconfirmed.kept.length} standing` +
    `${unconfirmed.stale.length > 0 ? `; ${unconfirmed.stale.length} stale, dropped because they now rhyme by themselves: ${unconfirmed.stale.map((u) => `${u.word} on ${u.rhymeKey}`).join(", ")}` : ""}` +
    `${unconfirmed.demoted.length > 0 ? `; ${unconfirmed.demoted.length} overruled by a Demotion: ${unconfirmed.demoted.map((u) => `${u.word} on ${u.rhymeKey}`).join(", ")}` : ""}` +
    `${unconfirmed.malformed.length > 0 ? `; ${unconfirmed.malformed.length} unreadable, ignored: ${unconfirmed.malformed.join(" | ")}` : ""}.`,
);

// The Continuity check, over every place including past dates, since every place
// comes round again. Repairs `data/schedule.json` where it can and counts Free Play
// where it cannot. Never blocks the build: with nobody attending, a blocked build
// never unblocks.
const schedulePath = resolve(files.folder, "schedule.json");
try {
  const raw = JSON.parse(readFileSync(schedulePath, "utf8")) as Record<string, unknown>;
  const schedule = parseSchedule(raw);
  if (schedule === null) {
    console.log(`Continuity: ${schedulePath} is not a readable schedule; nothing checked.`);
  } else {
    const report = checkContinuity(schedule.days, deserialise(artifact), { lapStart: schedule.lapStart });
    if (report.repairs.length > 0) {
      writeFileSync(schedulePath, `${JSON.stringify({ ...raw, days: report.days }, null, 2)}\n`);
    }
    for (const line of continuityLines(report)) console.log(line);

    // A Seed Word that is also an Unconfirmed Rhyme is reported, not repaired: which
    // side gives way is the editor's ruling (ADR-0012 amended).
    for (const { date, seed, listedFor } of listedSeedWords(report.days, unconfirmed.kept)) {
      console.log(
        `Unconfirmed Rhymes: ${date}'s Seed Word "${seed}" is listed for ${listedFor.join(", ")}; ` +
          `a Seed Word must not be one. Confirm or Decline the line in an Editor's Pass.`,
      );
    }
  }
} catch (error) {
  console.log(`Continuity: the check could not run (${error instanceof Error ? error.message : String(error)}).`);
}
