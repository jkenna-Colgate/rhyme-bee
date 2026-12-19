/**
 * The day as the Tier picker sees it: every standing verdict applied and the
 * figures re-measured. The one place the browser computes (an exception to
 * ADR-0016), because a verdict reaches the index only at the next rebuild and
 * the editor must watch the day move meanwhile. The figures are exact: the line
 * is `tierFor` and the figures are `measureAnswers`, the engine's own, and each
 * word arrives with the knownness candidates Node's `Derivation` computed.
 * `retier.test.ts` rebuilds the index to check the result. There is no local
 * edit buffer: every verdict is on disk before it is on screen (ADR-0015).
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
import type { DayWord } from "../../../scripts/editorDay.ts";

/** The two lists of a day, which is all of a readout this module touches. */
export interface DayLists {
  answers: DayWord[];
  bonusWords: DayWord[];
}

/** One word's standing verdict in `data/tier-overrides.csv`, last row winning. */
export interface StandingVerdict {
  word: string;
  verdict: TierVerdict;
  /** How many rows the word carries. More than one means it was reversed. */
  rows: number;
  /** When the standing row was written (ISO 8601). */
  decided: string;
  /** What prevalence said when that row was written; null for no row at all. */
  measured: number | null;
  /** Present when the editor has locked the verdict over the job's moves. */
  locked?: true;
}

/**
 * The ordered candidates `RhymeIndex#tier` walks, surface form first. Computed
 * in Node, since spelling alone gets it wrong (`has` is not an inflection of `ha`).
 */
export interface KnownnessLookup {
  word: string;
  candidates: string[];
}

/** Everything the picker needs that the day readout does not already carry. */
export interface TierPickerState {
  /** The day this state was built for, so a stale reply can be discarded. */
  date: string;
  standing: StandingVerdict[];
  /** Every word `data/tier-moves.csv` moves to Answer, read under a locked verdict as the build does. */
  moved?: string[];
  lookups: KnownnessLookup[];
  /** Measured prevalence, for every candidate above that has a row of its own. */
  measured: Record<string, number>;
  /** The Answer/Bonus line the built index carries. */
  knownnessThreshold: number;
}

/** What the endpoint answers an accepted judgement with. Declared here because the browser cannot import the endpoint. */
export interface TierWriteResult {
  /** The file's own state, re-read after the row landed. */
  state: TierPickerState;
  /** The row as written — the audit trail's record, shown rather than described. */
  appended: TierOverrideRow;
  /** Every other word this judgement now governs through its lemma family, reported so it is no surprise. */
  reach: string[];
}

/** A day word with what the picker knows about the judgement standing on it. */
export interface RetieredWord extends DayWord {
  /** The verdict standing on this very word, or null if the file never named it. */
  verdict: TierVerdict | null;
  /** Rows this word carries. More than one is a reversal, and is flagged. */
  rows: number;
  /** Whether the verdict standing on this word is locked over the job's moves. */
  locked: boolean;
  /** Whether Session Records moved this word to Answer (`data/tier-moves.csv`). */
  moved: boolean;
  /**
   * The word whose value supplied this one's knownness: itself, or the lemma it
   * fell back to. `null` when nothing had a value, which tiers to Bonus Word.
   */
  source: string | null;
  /** The verdict standing on `source`, when `source` is another word. */
  sourceVerdict: TierVerdict | null;
}

export interface RetieredDay {
  answers: RetieredWord[];
  bonusWords: RetieredWord[];
  /** Answer count, maximum Score and Difficulty, re-measured off the lists above. */
  facts: PuzzleFacts;
}

/** The day with every standing verdict applied. A word missing from `lookups` keeps the readout's knownness. */
export function retierDay(lists: DayLists, state: TierPickerState): RetieredDay {
  const standing = new Map(state.standing.map((row) => [row.word, row]));
  const moved = new Set(state.moved ?? []);
  const candidatesOf = new Map(state.lookups.map((l) => [l.word, l.candidates]));

  // By the precedence `layeredValue` shares with the build: prevalence, the
  // editor's verdicts, the job's moves, a locked verdict.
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
    // A word absent from the prevalence data tiers to Bonus (ADR-0003); `tierFor` takes a number.
    const tier =
      word.knownness === null ? "bonus" : tierFor(word.knownness, state.knownnessThreshold);
    (tier === "answer" ? answers : bonusWords).push(word);
  }

  return { answers, bonusWords, facts: measureAnswers(answers) };
}
