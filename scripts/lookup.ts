/**
 * Look up words or a Rhyme Key in the built Rhyme Index. `--help` prints its
 * usage; for PowerShell, see `docs/powershell.md`. The logic is `indexLookup.ts`.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCmudict } from "../src/cmudict.ts";
import { parseDemotions } from "../src/demotions.ts";
import { parseWordList } from "../src/pipeline.ts";
import type { DerivedWord } from "../src/coverage.ts";
import { loadRhymeIndex } from "../src/loader.ts";
import { indexArtifactPath } from "./indexArtifact.ts";
import {
  formatFamilyLookup,
  formatWordLookup,
  LOOKUP_HELP,
  lookUpFamily,
  lookUpWord,
  parseLookupArgs,
  type BuildProvenance,
  type LookupArgs,
} from "./indexLookup.ts";
import { repoRoot } from "./shared/repoRoot.ts";

let args: LookupArgs;
try {
  args = parseLookupArgs(process.argv.slice(2));
} catch (error) {
  console.error(`${(error as Error).message}\n\n${LOOKUP_HELP}`);
  process.exit(1);
}

if (args.kind === "help") {
  console.log(LOOKUP_HELP);
  process.exit(0);
}

const distData = resolve(repoRoot, "dist-data");
const index = loadRhymeIndex(indexArtifactPath(distData));

if (args.kind === "key") {
  console.log(formatFamilyLookup(lookUpFamily(index, args.rhymeKey)));
} else {
  const provenance = loadProvenance();
  console.log(args.words.map((word) => formatWordLookup(lookUpWord(index, word, provenance))).join("\n\n"));
}

function loadProvenance(): BuildProvenance {
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  const supplement = read(resolve(repoRoot, "data", "supplement.dict"))
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");
  const derivedReport = read(resolve(distData, "derived-report.json"));
  const derived: DerivedWord[] = derivedReport === "" ? [] : JSON.parse(derivedReport);
  return {
    wordList: parseWordList(read(resolve(repoRoot, "data", "words.txt"))),
    supplemented: new Set(parseCmudict(supplement).keys()),
    derived: new Map(derived.map(({ word, stem, rule }) => [word, { stem, rule }])),
    demotions: new Map(
      parseDemotions(read(resolve(repoRoot, "data", "demotions.txt"))).map(({ word, reason }) => [word, reason]),
    ),
  };
}
