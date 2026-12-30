/**
 * What the Tier picker needs from Node: the standing verdicts, and each day
 * word's lemma candidates with the measured prevalence of each. The lemma walk
 * runs here because `Derivation` checks sound against readings the browser does
 * not have.
 *
 * `measured` comes from the pinned norms, not the index, whose prevalence
 * already has overrides merged: a word judged earlier would read back as its
 * sentinel, and withdrawing a verdict would restore a value nobody measured.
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
  /** The day the lists belong to, echoed back so a stale reply can be discarded. */
  date: string;
  /** A function, so a date outside the run is answered without opening the index. */
  lemmaCandidates: (word: string) => string[];
  lists: DayLists;
  /** The pinned prevalence norms, parsed and *unpatched*. */
  measured: ReadonlyMap<string, number>;
  /** `data/tier-overrides.csv` as text; empty when no pass has ever written it. */
  overrides: string;
  /** `data/tier-moves.csv` as text; empty when nothing has moved. */
  moves?: string;
  /** The Answer/Bonus line the built index carries. */
  knownnessThreshold: number;
}

/**
 * `standing` is the whole file, not the day's slice: an override on a lemma
 * governs derived forms on other days, and the browser must be able to say why
 * `gates` is a Bonus Word.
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
    // The whole file, as `standing` is: a move is a property of the word.
    moved: [...parseTierMoves(input.moves ?? "")].sort(),
    lookups,
    measured,
    knownnessThreshold: input.knownnessThreshold,
  };
}

/**
 * Every other word whose knownness now resolves through `word`, over the whole
 * index: a lemma and its inflections rarely share a Rhyme Key, so a judgement's
 * reach is nearly always on other days, where the editor would never see it.
 * Not cached, since every write changes the answer.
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
