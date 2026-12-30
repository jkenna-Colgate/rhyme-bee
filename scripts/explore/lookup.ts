/**
 * Look up words or a Rhyme Key in the built Rhyme Index. `--help` prints its
 * usage; for PowerShell, see `docs/powershell.md`. The logic is `indexLookup.ts`.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDemotions } from "../../src/demotions.ts";
import { parseWordList } from "../../src/pipeline.ts";
import type { DerivedWord } from "../../src/coverage.ts";
import { loadRhymeIndex } from "../../src/loader.ts";
import { supplementReadings } from "../../src/supplement.ts";
import { indexArtifactPath } from "../shared/indexArtifact.ts";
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
import { openDataFiles } from "../shared/dataFiles.ts";
import { repoRoot } from "../shared/repoRoot.ts";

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
  const data = openDataFiles(resolve(repoRoot, "data"));
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  const derivedReport = read(resolve(distData, "derived-report.json"));
  const derived: DerivedWord[] = derivedReport === "" ? [] : JSON.parse(derivedReport);
  return {
    wordList: parseWordList(read(resolve(data.folder, "words.txt"))),
    supplemented: new Set(supplementReadings(data.supplement.text()).keys()),
    derived: new Map(derived.map(({ word, stem, rule }) => [word, { stem, rule }])),
    demotions: new Map(parseDemotions(data.demotions.text()).map(({ word, reason }) => [word, reason])),
  };
}
