import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCmudict } from "../cmudict.ts";
import type { Pronunciation } from "../phonology.ts";
import type { RhymeIndex, RhymeIndexData } from "../rhymeIndex.ts";
import { buildSlice, type FixtureSlice } from "./build.ts";

// Not `new URL("./mini.cmudict", import.meta.url)`: Vite rewrites that into a web
// address when a test runs in a browser-like environment.
const cmudictText = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "mini.cmudict"), "utf8");

const words = new Set<string>([
  "ate", "eight", "late", "collate", "impregnate", "adjudicate",
  "defenestrate", "objurgate", "chocolate", "commensurate", "hat",
  "read", "bed", "tear", "beer", "care", "gate", "gates", "plates",
  // The `-ate` guardrails, with `chocolate` and `commensurate` above (ADR-0001).
  "private", "climate", "senate", "accurate",
  // The cot-caught merger and its pre-rhotic exclusion (ADR-0010).
  "docked", "talked", "walked", "balked", "stalked", "hawked",
  "ball", "doll", "for", "far", "born", "barn", "cord", "card",
  // The syllabic consonant, and the two vowels it must not touch: a stressed one (`pool`) and a full
  // unstressed one (`crayon`).
  "cool", "pool", "gruel", "duel", "crewel", "renewal", "crane", "crayon",
  // The ADR-0003 anchor: `docility` is an Answer for `facility`, and `servility` a Bonus Word.
  "facility", "docility", "servility",
  // Has no prevalence row below, so it is a Bonus Word (ADR-0003).
  "sate",
  // Has no reading in `mini.cmudict`, so it is `not-a-known-word` though a player hears it rhyme with
  // `plates`.
  "grates",
  // Stress promotion: `module` gains a reading. The rest are what the rule must not reach: a word-final
  // vowel and a lone inflectional coda.
  "module", "happy", "smelly", "high", "buy", "eye", "arrows", "nose",
  // Neither has a reading in `mini.cmudict`, so the build composes one from `docked` and `walked`.
  "undocked", "outwalked",
  // Suffix derivation, in pairs that rhyme on the composed readings.
  "abolish", "abolisher", "polish", "polisher",
  "youthful", "youthfulness", "truthful", "truthfulness",
  "zestful", "zestfully", "restful", "restfully",
  "abash", "abashed", "abashedly", "unabashed", "unabashedly",
  "cuss", "cussed", "cussedly", "justly",
  "yodel", "yodeler", "yodeller",
  // The glide-r guardrails: `fire` against `far` (above) and `fur`, and `player` / `lower` against `hair` /
  // `lore`.
  "fire", "fur", "player", "hair", "lower", "lore",
]);

const names = new Set<string>(["kate"]);

/**
 * Knownness on the Brysbaert z-scale. The values are the fixture's own, but for the
 * measured anchor at the end. `gates` is absent on purpose: its lemma `gate`
 * carries the score.
 */
const prevalence = new Map<string, number>([
  ["ate", 2.5], ["eight", 2.5], ["late", 2.5], ["collate", 1.8],
  ["impregnate", 1.6], ["adjudicate", 1.7], ["defenestrate", 1.5],
  ["objurgate", 0.2], ["chocolate", 2.5], ["commensurate", 1.2],
  ["hat", 2.5], ["read", 2.5], ["bed", 2.5], ["tear", 2.5],
  ["beer", 2.5], ["care", 2.5], ["gate", 2.4], ["plates", 2.4],
  ["private", 2.5], ["climate", 2.5], ["senate", 2.4], ["accurate", 2.4],
  ["docked", 2.0], ["talked", 2.5], ["walked", 2.5], ["balked", 1.6],
  ["stalked", 1.9], ["hawked", 1.5], ["ball", 2.5], ["doll", 2.4],
  ["for", 2.5], ["far", 2.5], ["born", 2.5], ["barn", 2.4],
  ["cord", 2.4], ["card", 2.5],
  // The two derived words, one either side of the Answer line.
  ["undocked", 2.0], ["outwalked", 0.4],
  // Withheld from `words` above: derivation supplies readings and never wordhood, so it is still not a
  // known word.
  ["unwalked", 2.0],
  ["cool", 2.5], ["pool", 2.5], ["gruel", 1.6], ["duel", 2.0],
  // `crewel` is a kind of yarn almost nobody knows, so the syllabic consonant is tested on a Bonus Word
  // too.
  ["crewel", 0.4], ["renewal", 2.3], ["crane", 2.4], ["crayon", 2.4],
  // Derivation reads only words with a row here, so every suffixed form needs one.
  ["abolish", 2.0], ["abolisher", 1.4], ["polish", 2.3], ["polisher", 1.5],
  ["youthful", 2.2], ["youthfulness", 1.8], ["truthful", 2.3], ["truthfulness", 1.9],
  ["zestful", 1.5], ["zestfully", 1.3], ["restful", 2.0], ["restfully", 1.7],
  ["abash", 1.3], ["abashed", 1.4], ["abashedly", 1.1],
  ["unabashed", 1.6], ["unabashedly", 1.5],
  ["cuss", 1.9], ["cussed", 1.5], ["cussedly", 1.1], ["justly", 2.0],
  ["yodel", 1.6], ["yodeler", 0.6], ["yodeller", 0.5],
  ["module", 2.3], ["happy", 2.5], ["smelly", 2.2],
  ["high", 2.5], ["buy", 2.5], ["eye", 2.5], ["arrows", 2.4], ["nose", 2.5],
  ["fire", 2.5], ["fur", 2.4], ["player", 2.5], ["hair", 2.5], ["lower", 2.4], ["lore", 2.0],
  // The ADR-0003 anchor, at its measured values.
  ["facility", 2.58], ["docility", 1.03], ["servility", 0.84],
]);

export const KNOWNNESS_THRESHOLD = 1.0;

export interface TestInputs {
  /** Each word's readings here replace every one the fixture has for it. */
  pronunciations?: [string, Pronunciation[]][];
  words?: string[];
  names?: string[];
  prevalence?: [string, number][];
  demotions?: string;
  supplement?: string;
  tierOverrides?: string;
  tierMoves?: string;
  unconfirmedRhymes?: string;
  knownnessThreshold?: number;
}

/** Supplement text with a row for each word, its readings separated by ` | ` as in the file. */
export function supplementOf(readings: Record<string, string>): string {
  return Object.entries(readings)
    .map(([word, cell]) => `${word},${cell},2026-11-01,maintainer,\n`)
    .join("");
}

function testSlice(inputs: TestInputs): FixtureSlice {
  const readings = parseCmudict(cmudictText);
  for (const [word, prons] of inputs.pronunciations ?? []) readings.set(word, prons);

  return {
    pronunciations: readings,
    words: [...words, ...(inputs.words ?? [])],
    names: [...names, ...(inputs.names ?? [])],
    prevalence: new Map([...prevalence, ...(inputs.prevalence ?? [])]),
    demotions: inputs.demotions,
    supplement: inputs.supplement,
    tierOverrides: inputs.tierOverrides,
    tierMoves: inputs.tierMoves,
    unconfirmedRhymes: inputs.unconfirmedRhymes,
  };
}

/**
 * Tests build their index here and not with `new RhymeIndex`, so the verdicts they
 * assert are the ones a real build would produce.
 */
export function buildTestIndex(inputs: TestInputs = {}): {
  index: RhymeIndex;
  data: RhymeIndexData;
} {
  return buildSlice(testSlice(inputs), inputs.knownnessThreshold ?? KNOWNNESS_THRESHOLD);
}

export function makeTestIndex(inputs: TestInputs = {}): RhymeIndex {
  return buildTestIndex(inputs).index;
}

/**
 * The inputs parsed and not built, for a test of one stage. Copies throughout, so
 * what a stage mutates stays in the test that made it.
 */
export function makeTestData(): RhymeIndexData {
  return {
    pronunciations: parseCmudict(cmudictText),
    appendedFrom: new Map(),
    words: new Set(words),
    names: new Set(names),
    prevalence: new Map(prevalence),
  };
}
