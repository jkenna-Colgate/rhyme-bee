/**
 * `measured` comes from the pinned norms, not the index, whose prevalence already has overrides
 * merged: a word judged earlier would read back as its sentinel, and withdrawing a verdict would
 * restore a value nobody measured.
 */

import { knownStem } from "../../src/lemmatise.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { parseTierMoves } from "../../src/tierMoves.ts";
import { parseTierOverrides, resolveTierOverrides } from "../../src/tierOverride.ts";
import type {
  DayLists,
  KnownnessLookup,
  StandingVerdict,
  TierPickerState,
} from "../src/editor/retier.ts";

export interface TierPickerInput {
  date: string;
  lemmaCandidates: (word: string) => string[];
  lists: DayLists;
  measured: ReadonlyMap<string, number>;
  /** The text of `data/tier-overrides.csv`. */
  overrides: string;
  /** The text of `data/tier-moves.csv`. */
  moves?: string;
  knownnessThreshold: number;
}

/**
 * `standing` is the whole file, not the day's slice: an override on `gate` is why `gates` is a
 * Bonus Word on another day.
 */
export function tierPickerState(input: TierPickerInput): TierPickerState {
  const lookups: KnownnessLookup[] = [];
  const measured: Record<string, number> = {};

  for (const entry of [...input.lists.answers, ...input.lists.bonusWords]) {
    const candidates = input.lemmaCandidates(entry.word);
    lookups.push({ word: entry.word, candidates });
    for (const candidate of candidates) {
      const value = input.measured.get(candidate);
      if (value !== undefined) measured[candidate] = value;
    }
  }

  const standing: StandingVerdict[] = [];
  for (const [word, resolved] of resolveTierOverrides(parseTierOverrides(input.overrides))) {
    standing.push({
      word,
      verdict: resolved.verdict,
      rows: resolved.rows,
      decided: resolved.decided,
      measured: resolved.measured,
      ...(resolved.locked === true ? { locked: true as const } : {}),
    });
  }

  return {
    date: input.date,
    standing,
    moved: [...parseTierMoves(input.moves ?? "")].sort(),
    lookups,
    measured,
    knownnessThreshold: input.knownnessThreshold,
  };
}

/**
 * Over the whole index, because a lemma and its inflections rarely share a Rhyme Key: a judgement's
 * reach is nearly always on other days, where the editor would never see it.
 */
export function reachOf(
  word: string,
  index: RhymeIndex,
  values: (candidate: string) => number | undefined,
): string[] {
  const reached: string[] = [];
  for (const [candidateWord] of index.wordhoodEntries()) {
    if (candidateWord === word) continue;
    const known = knownStem(index.derivation.lemmaCandidates(candidateWord), values);
    if (known?.stem === word) reached.push(candidateWord);
  }
  return reached.sort();
}
