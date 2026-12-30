/**
 * Pinned text in, index data out, in one fixed order that callers cannot spell
 * wrongly: demotions, the supplement, coverage derivation, Normalisation and its
 * exceptions, the Tier layers, then the Unconfirmed Rhyme list. Demotions first so
 * every stage reads a corrected word list; the supplement before coverage so a
 * hand-authored reading beats a composed one; Normalisation before anything is
 * finished (ADR-0010, ADR-0011). The Tier layers run last because an override
 * that planted a prevalence entry before coverage would pull the word into
 * coverage's candidate set. The Unconfirmed Rhyme list needs the finished readings.
 */

import type { AppendedFrom } from "./appendedReadings.ts";
import { parseCmudict } from "./cmudict.ts";
import { applyCoverage, type DerivedWord } from "./coverage.ts";
import { applyDemotions, type AppliedDemotion } from "./demotions.ts";
import { applyNormalisation } from "./normalise.ts";
import { applyNormalisationExceptions, type AppliedNormalisationExceptions } from "./normalisationExceptions.ts";
import type { Pronunciation } from "./phonology.ts";
import { parsePrevalenceCsv, parseWordList } from "./pipeline.ts";
import { matchingPronunciation, type RhymeIndexData } from "./rhymeIndex.ts";
import { applySupplement } from "./supplement.ts";
import {
  applyTierLayers,
  type AppliedTierMove,
  type AppliedTierOverride,
} from "./tierOverride.ts";
import {
  applyUnconfirmedRhymes,
  unconfirmedKeysByWord,
  type AppliedUnconfirmedRhymes,
} from "./unconfirmedRhymes.ts";

/** The pinned inputs as text, as they sit in `data/`: parsing is one of the steps this owns. */
export interface PinnedInputs {
  /** CMUdict, in its own format. */
  cmudict: string;
  /** The wordhood word list, one per line. */
  words: string;
  /** The names list, one per line, used only to label a Proper Noun rejection. */
  names: string;
  /** The word-prevalence norms, as CSV (ADR-0003). */
  prevalence: string;
  /** The committed demotion list. Empty text is a legitimate no-op. */
  demotions: string;
  /** The committed human override layer (ADR-0009). Likewise. */
  supplement: string;
  /** The Retrieval override layer (ADR-0015). Empty or missing is a no-op: an Editor's Pass that has never happened. */
  tierOverrides: string;
  /** The Tier moves from Session Records, read over the editor's verdicts and under a locked one. */
  tierMoves?: string;
  /** The committed Normalisation Exceptions. Absent or empty excepts nothing. */
  normalisationExceptions?: string;
  /** The committed Unconfirmed Rhyme list. Empty text lists nothing. */
  unconfirmedRhymes: string;
}

/** A CMUdict surface form that will never be a valid Submission, and why. */
export interface DroppedWord {
  word: string;
  reason: "proper-noun" | "not-in-word-list";
}

/** The finished index data, with the reports of the stages that ran in here. */
export interface ManufacturedIndex {
  /** What `new RhymeIndex(...)` is constructed from. */
  data: RhymeIndexData;
  /** Every word the demotion list took wordhood from. */
  demoted: AppliedDemotion[];
  /** Every word coverage derivation gave a reading to, and the rule. */
  derived: DerivedWord[];
  /** Every pronounced surface form the wordhood gate excludes. */
  dropped: DroppedWord[];
  /** Every word the Retrieval override layer patched (ADR-0015). */
  overridden: AppliedTierOverride[];
  /** Every word the Tier moves moved, over the editor's verdicts. */
  moved: AppliedTierMove[];
  /** The Normalisation Exceptions as applied, with the lines refused, stale or unreadable. */
  excepted: AppliedNormalisationExceptions;
  /** The Unconfirmed Rhyme list as applied, with what it dropped. */
  unconfirmed: AppliedUnconfirmedRhymes;
}

export function manufactureIndexData(inputs: PinnedInputs): ManufacturedIndex {
  const pronunciations = parseCmudict(inputs.cmudict);
  const words = parseWordList(inputs.words);
  const names = parseWordList(inputs.names);
  const prevalence = parsePrevalenceCsv(inputs.prevalence);

  // 1. Demotions: the upstream word list carries names, and the gate tests
  // wordhood before name-hood. Running first also keeps the supplement from
  // laundering a demoted name back into a word.
  const demoted = applyDemotions(inputs.demotions, { words, names });

  // 2. The supplement (ADR-0009), the one layer in data/ that survives a rebuild.
  applySupplement(inputs.supplement, { pronunciations, words, names });

  // 3. Coverage derivation: readings only, never wordhood.
  const derived = applyCoverage({ pronunciations, words, names, prevalence });

  // 4. Normalisation (ADR-0010), so a hand-authored or derived reading is an input
  // to the accent, not an exemption. The unmerged readings a Weak Rhyme is worked
  // out from are kept only for words with wordhood, since nothing else reads them.
  const unmerged = new Map<string, Pronunciation[]>();
  const appendedFrom: AppendedFrom = new Map();
  applyNormalisation({ pronunciations, unmergedReadings: unmerged, appendedFrom });

  // 4b. Normalisation Exceptions, before anything reads a Rhyme Key.
  const excepted = applyNormalisationExceptions(inputs.normalisationExceptions ?? "", { pronunciations, appendedFrom, unmergedReadings: unmerged });
  const unmergedReadings = new Map([...unmerged].filter(([word]) => words.has(word)));

  // 5. The Tier layers, last: see the header.
  const { overridden, moved } = applyTierLayers(
    { overrides: inputs.tierOverrides, moves: inputs.tierMoves ?? "" },
    { prevalence },
  );

  // The dropped-words report: every surface form that can never be a valid
  // Submission, so over-aggressive filtering shows. Taken after demotions.
  const dropped: DroppedWord[] = [];
  for (const word of pronunciations.keys()) {
    if (words.has(word)) continue;
    dropped.push({ word, reason: names.has(word) ? "proper-noun" : "not-in-word-list" });
  }
  dropped.sort((a, b) => a.word.localeCompare(b.word));

  // 6. The Unconfirmed Rhyme list, after every reading stage, so it drops a line
  // whose word now rhymes on its key by itself. A Demotion outranks a line: the
  // editor ruled on the word, the Judge only on the word aimed at one key.
  const unconfirmed = applyUnconfirmedRhymes(inputs.unconfirmedRhymes, {
    rhymesByItself: (word, rhymeKey) =>
      words.has(word) && matchingPronunciation(rhymeKey, pronunciations.get(word) ?? []) !== null,
    demotedWords: new Set(demoted.map((d) => d.word)),
  });
  const unconfirmedRhymes = unconfirmedKeysByWord(unconfirmed.kept);

  return {
    data: { pronunciations, appendedFrom, unmergedReadings, words, names, prevalence, unconfirmedRhymes },
    demoted,
    derived,
    dropped,
    overridden,
    moved,
    excepted,
    unconfirmed,
  };
}
