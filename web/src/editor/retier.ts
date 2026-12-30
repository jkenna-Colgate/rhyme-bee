/**
 * A deliberate exception to ADR-0016's rule that the browser computes nothing: a verdict reaches
 * the index only at the next rebuild, and the editor must watch the day move meanwhile.
 */

import { measureAnswers } from "../../../src/curation.ts";
import { knownStem } from "../../../src/lemmatise.ts";
import type { PuzzleFacts } from "../../../src/schedule.ts";
import {
  layeredValue,
  layersFrom,
  type TierOverrideRow,
  type TierVerdict,
} from "../../../src/tierOverride.ts";
import { tierFor } from "../../../src/verdict.ts";
import type { DayWord } from "../../../scripts/editor/editorDay.ts";

export interface DayLists {
  answers: DayWord[];
  bonusWords: DayWord[];
}

export interface StandingVerdict {
  word: string;
  verdict: TierVerdict;
  /** More than one means the word was judged again. */
  rows: number;
  decided: string;
  /** What prevalence said when the row was written; null for no row at all. */
  measured: number | null;
  /** Locked over the moves from Session Records. */
  locked?: true;
}

/**
 * The candidates `RhymeIndex#tier` walks, surface form first. Computed in Node, since spelling
 * alone gets it wrong (`has` is not an inflection of `ha`).
 */
export interface KnownnessLookup {
  word: string;
  candidates: string[];
}

export interface TierPickerState {
  date: string;
  standing: StandingVerdict[];
  /**
   * The words `data/tier-moves.csv` moves to Answer. Optional, so a state without them reads as
   * nothing moved.
   */
  moved?: string[];
  lookups: KnownnessLookup[];
  measured: Record<string, number>;
  knownnessThreshold: number;
}

export interface TierWriteResult {
  state: TierPickerState;
  appended: TierOverrideRow;
  /** Every other word this judgement now governs through its lemma family. */
  reach: string[];
}

export interface RetieredWord extends DayWord {
  /** Standing on this very word, not on its lemma. */
  verdict: TierVerdict | null;
  rows: number;
  locked: boolean;
  /** Whether Session Records moved this word to Answer. */
  moved: boolean;
  /** The word whose value supplied this one's knownness: itself, or the lemma it fell back to. */
  source: string | null;
  sourceVerdict: TierVerdict | null;
}

export interface RetieredDay {
  answers: RetieredWord[];
  bonusWords: RetieredWord[];
  facts: PuzzleFacts;
}

export function retierDay(lists: DayLists, state: TierPickerState): RetieredDay {
  const standing = new Map(state.standing.map((row) => [row.word, row]));
  const moved = new Set(state.moved ?? []);
  const candidatesOf = new Map(state.lookups.map((l) => [l.word, l.candidates]));

  const layersOf = layersFrom(standing, moved);
  const valueOf = (candidate: string): number | undefined =>
    layeredValue(layersOf(candidate), state.measured[candidate]);

  const retier = (entry: DayWord): RetieredWord => {
    const own = standing.get(entry.word);
    let knownness = entry.knownness;
    let source: string | null = null;

    const candidates = candidatesOf.get(entry.word);
    if (candidates !== undefined) {
      const known = knownStem(candidates, valueOf);
      knownness = known?.value ?? null;
      source = known?.stem ?? null;
    }

    return {
      word: entry.word,
      length: entry.length,
      knownness,
      verdict: own?.verdict ?? null,
      rows: own?.rows ?? 0,
      locked: own?.locked === true,
      moved: moved.has(entry.word),
      source,
      sourceVerdict:
        source === null || source === entry.word ? null : standing.get(source)?.verdict ?? null,
    };
  };

  const answers: RetieredWord[] = [];
  const bonusWords: RetieredWord[] = [];
  for (const entry of [...lists.answers, ...lists.bonusWords]) {
    const word = retier(entry);
    // A word absent from the prevalence data tiers to Bonus (ADR-0003).
    const tier =
      word.knownness === null ? "bonus" : tierFor(word.knownness, state.knownnessThreshold);
    (tier === "answer" ? answers : bonusWords).push(word);
  }

  return { answers, bonusWords, facts: measureAnswers(answers) };
}
