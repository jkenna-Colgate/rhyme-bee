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

/** The files of `data/` as text. An empty correction file is a no-op. */
export interface PinnedInputs {
  cmudict: string;
  words: string;
  names: string;
  prevalence: string;
  demotions: string;
  supplement: string;
  tierOverrides: string;
  tierMoves?: string;
  normalisationExceptions?: string;
  unconfirmedRhymes: string;
}

export interface DroppedWord {
  word: string;
  reason: "proper-noun" | "not-in-word-list";
}

export interface ManufacturedIndex {
  data: RhymeIndexData;
  demoted: AppliedDemotion[];
  derived: DerivedWord[];
  dropped: DroppedWord[];
  overridden: AppliedTierOverride[];
  moved: AppliedTierMove[];
  excepted: AppliedNormalisationExceptions;
  unconfirmed: AppliedUnconfirmedRhymes;
}

export function manufactureIndexData(inputs: PinnedInputs): ManufacturedIndex {
  const pronunciations = parseCmudict(inputs.cmudict);
  const words = parseWordList(inputs.words);
  const names = parseWordList(inputs.names);
  const prevalence = parsePrevalenceCsv(inputs.prevalence);

  // First, so every stage reads a corrected word list. The upstream list carries names, the gate tests
  // wordhood before name-hood, and the supplement must not turn a demoted name back into a word.
  const demoted = applyDemotions(inputs.demotions, { words, names });

  // Before coverage, so a hand-written reading beats a composed one (ADR-0009).
  applySupplement(inputs.supplement, { pronunciations, words, names });

  const derived = applyCoverage({ pronunciations, words, names, prevalence });

  // After both, so a hand-written or composed reading is an input to the accent and not an exemption from
  // it (ADR-0010). The unmerged readings are kept only for words with wordhood, since nothing else reads
  // them.
  const unmerged = new Map<string, Pronunciation[]>();
  const appendedFrom: AppendedFrom = new Map();
  applyNormalisation({ pronunciations, unmergedReadings: unmerged, appendedFrom });

  // Before anything reads a Rhyme Key.
  const excepted = applyNormalisationExceptions(inputs.normalisationExceptions ?? "", { pronunciations, appendedFrom, unmergedReadings: unmerged });
  const unmergedReadings = new Map([...unmerged].filter(([word]) => words.has(word)));

  // After coverage: an override that planted a prevalence entry before it would pull the word into
  // coverage's candidate set.
  const { overridden, moved } = applyTierLayers(
    { overrides: inputs.tierOverrides, moves: inputs.tierMoves ?? "" },
    { prevalence },
  );

  // Reported so that over-aggressive filtering shows.
  const dropped: DroppedWord[] = [];
  for (const word of pronunciations.keys()) {
    if (words.has(word)) continue;
    dropped.push({ word, reason: names.has(word) ? "proper-noun" : "not-in-word-list" });
  }
  dropped.sort((a, b) => a.word.localeCompare(b.word));

  // After every reading stage, so it drops a line whose word now rhymes on its key by itself. A Demotion
  // outranks a line: the editor ruled on the word, the Judge only on the word aimed at one key.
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
