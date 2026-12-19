/**
 * The Session core: a pure layer over `RhymeIndex` that remembers which words a
 * player has found and derives Score, Rank and progress from them (ADR-0006).
 * `PuzzleContext` is built once and never serialized; `PlayState` is the small,
 * serializable source of truth, and Score and Rank are never stored in it.
 */

import { normaliseWord } from "./cmudict.ts";
import type { Puzzle, PuzzleEntry, RhymeIndex, SeedWord } from "./rhymeIndex.ts";
import {
  DEFAULT_SCORING_CONFIG,
  scoreEntry,
  type ScoringConfig,
} from "./scoring.ts";
import { isAccepted, type Verdict } from "./verdict.ts";

// Re-exported from `scoring.ts`, where curation shares the one points function (ADR-0007).
export {
  DEFAULT_RANK_LADDER,
  DEFAULT_SCORING_CONFIG,
  scoreEntry,
  type LadderRank,
  type ScoringConfig,
} from "./scoring.ts";

/** Built once by `startSession` and never serialized: rebuild it instead. `maxScore` is the fixed Rank denominator. */
export interface PuzzleContext {
  index: RhymeIndex;
  seed: SeedWord;
  puzzle: Puzzle;
  config: ScoringConfig;
  /** Each Answer word -> the points it is worth. The single basis of Score and maxScore. */
  answerScores: ReadonlyMap<string, number>;
  maxScore: number;
}

/**
 * The found words, with set semantics the reducer enforces, and whether the
 * Session is over. `ended` is set by taking the Reveal and makes
 * `applySubmission` decline before adjudicating: being over is a property of
 * the Session, so it stays out of the rejection vocabulary.
 */
export interface PlayState {
  foundAnswers: string[];
  foundBonus: string[];
  ended: boolean;
}

/** The starting state: nothing found yet, and still playable. */
export const emptyPlayState: PlayState = { foundAnswers: [], foundBonus: [], ended: false };

/** A resolved Rank, derived from the found words each time; `index` is its zero-based place on the ladder. */
export interface Rank {
  index: number;
  label: string;
  threshold: number;
}

/** How far through the Puzzle: Answers found of the total, and Bonus Words collected. */
export interface Progress {
  found: number;
  totalAnswers: number;
  foundBonus: number;
}

/**
 * Where a Session stands. `complete` means every Answer is found, even if the
 * player has since taken the Reveal: finishing and then looking at the Bonus Words
 * is not giving up. `given-up` is the Reveal with Answers missing. A fresh Session
 * on a Puzzle with no Answers is `in-progress`. Bonus Words never enter it.
 */
export type SessionOutcome = "in-progress" | "complete" | "given-up";

/** A Rank crossing: the Rank left and the Rank reached. */
export interface RankChange {
  from: Rank;
  to: Rank;
}

/** What a single Submission did; the new Score, Rank and progress are read from the state. */
export interface SubmissionResult {
  /** The submitted word, echoed. */
  word: string;
  verdict: Verdict;
  /** Points gained; always present (0 for a Bonus Word or a rejection). */
  scoreDelta: number;
  /** Present ONLY when this Submission crossed a Rank threshold (Rank is monotonic). */
  rankChange?: RankChange;
}

/** The durable record of a finished game — a snapshot, so retuning never rewrites it. */
export interface PuzzleResult {
  date: string;
  seed: string;
  finalScore: number;
  finalRank: Rank;
  found: number;
  totalAnswers: number;
}

/** Pass a pre-pinned `SeedWord` to disambiguate a word that reads two ways (`bass`). */
export function startSession(
  index: RhymeIndex,
  seed: string | SeedWord,
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): PuzzleContext {
  const pinned = typeof seed === "string" ? index.pinSeed(seed) : seed;
  const puzzle = index.buildPuzzle(pinned);

  const answerScores = new Map<string, number>();
  let maxScore = 0;
  for (const answer of puzzle.answers) {
    const points = scoreEntry(answer, config);
    answerScores.set(answer.word, points);
    maxScore += points;
  }
  return { index, seed: pinned, puzzle, config, answerScores, maxScore };
}

/**
 * Apply a Submission, returning a new state. Found words go to `adjudicate` as
 * already submitted, so a repeat is rejected while a rejected word, never stored,
 * is judged afresh. An ended Session returns its state unchanged and a `null`
 * result: "the game is over" is not an answer to whether a word rhymes, so the
 * guard sits above `adjudicate`.
 */
export function applySubmission(
  context: PuzzleContext,
  state: PlayState,
  submission: string,
): { state: PlayState; result: SubmissionResult | null } {
  if (state.ended) return { state, result: null };

  const alreadySubmitted = new Set<string>([...state.foundAnswers, ...state.foundBonus]);
  const verdict = context.index.adjudicate(context.seed, submission, alreadySubmitted);

  if (!isAccepted(verdict)) {
    return { state, result: { word: submission, verdict, scoreDelta: 0 } };
  }

  // The same normalisation `adjudicate` and the Puzzle use, so repeats and scores line up.
  const word = normaliseWord(submission);
  const nextState: PlayState =
    verdict.outcome === "answer"
      ? { ...state, foundAnswers: [...state.foundAnswers, word] }
      : { ...state, foundBonus: [...state.foundBonus, word] };

  const rankBefore = rank(context, state);
  const rankAfter = rank(context, nextState);
  const result: SubmissionResult = {
    word: submission,
    verdict,
    scoreDelta: score(context, nextState) - score(context, state),
  };
  if (rankAfter.index !== rankBefore.index) {
    result.rankChange = { from: rankBefore, to: rankAfter };
  }
  return { state: nextState, result };
}

/** The player's Score: the summed points of the Answers they have found. */
export function score(context: PuzzleContext, state: PlayState): number {
  let total = 0;
  for (const word of state.foundAnswers) total += context.answerScores.get(word) ?? 0;
  return total;
}

/**
 * `Score ÷ maxScore` as a percentage, resolved to the highest Rank reached, so it
 * self-normalises across Puzzle sizes. A `maxScore` of 0 gives the bottom Rank.
 */
export function rank(context: PuzzleContext, state: PlayState): Rank {
  const ladder = context.config.rankLadder;
  const pct = context.maxScore === 0 ? 0 : (score(context, state) / context.maxScore) * 100;

  let chosen = 0;
  for (let i = 0; i < ladder.length; i++) {
    const next = ladder[i];
    if (next === undefined) break;
    if (pct >= next.threshold) chosen = i;
    else break;
  }
  const reached = ladder[chosen] ?? { threshold: 0, label: "" };
  return { index: chosen, label: reached.label, threshold: reached.threshold };
}

/** One Rank of a Puzzle's ladder, with the Score that reaches it in this Puzzle. */
export interface RankScore {
  label: string;
  points: number;
}

/** The fewest whole points that reach each Rank in this Puzzle, lowest first; a Rank's place is `rank`'s `index`. */
export function ladder(context: PuzzleContext): RankScore[] {
  return context.config.rankLadder.map(({ label, threshold }) => ({
    label,
    points: Math.ceil((threshold * context.maxScore) / 100),
  }));
}

/** The Rank above the player's, and how many points short of it they are. */
export interface NextRank {
  label: string;
  pointsAway: number;
}

/** The next Rank up the ladder, or null once the player stands on the top one. */
export function nextRank(context: PuzzleContext, state: PlayState): NextRank | null {
  const next = ladder(context)[rank(context, state).index + 1];
  if (next === undefined) return null;
  return { label: next.label, pointsAway: next.points - score(context, state) };
}

/** How far through the Puzzle: Answers found of the total, and Bonus Words collected. */
export function progress(context: PuzzleContext, state: PlayState): Progress {
  return {
    found: state.foundAnswers.length,
    totalAnswers: context.puzzle.answers.length,
    foundBonus: state.foundBonus.length,
  };
}

/** Derived once here so the shell and the REPL cannot answer it by two formulas. */
export function outcome(context: PuzzleContext, state: PlayState): SessionOutcome {
  const { found, totalAnswers } = progress(context, state);
  if (totalAnswers > 0 && found >= totalAnswers) return "complete";
  return state.ended ? "given-up" : "in-progress";
}

/** The Answers the player has not found, in the Puzzle's order: half of the Reveal. */
export function missedAnswers(context: PuzzleContext, state: PlayState): PuzzleEntry[] {
  const found = new Set(state.foundAnswers);
  return context.puzzle.answers.filter((answer) => !found.has(answer.word));
}

/** The Bonus Words the player never reached, in the Puzzle's order: the other half of the Reveal. */
export function missedBonusWords(context: PuzzleContext, state: PlayState): PuzzleEntry[] {
  const found = new Set(state.foundBonus);
  return context.puzzle.bonusWords.filter((bonus) => !found.has(bonus.word));
}

/**
 * Taking the Reveal: the finds are kept, so Score and Rank freeze, and further
 * Submissions are shut off. An already-ended state comes back as-is.
 */
export function endSession(state: PlayState): PlayState {
  return state.ended ? state : { ...state, ended: true };
}

/** Freezes Score, Rank and progress into plain values, so a later scoring retune never rewrites a past result. */
export function toResult(
  context: PuzzleContext,
  state: PlayState,
  meta: { date: string },
): PuzzleResult {
  const { found, totalAnswers } = progress(context, state);
  return {
    date: meta.date,
    seed: context.seed.word,
    finalScore: score(context, state),
    finalRank: rank(context, state),
    found,
    totalAnswers,
  };
}

// --- The Session facade --------------------------------------------------------

/**
 * A Session as one value: the `PuzzleContext` and `PlayState` pair, with each
 * method delegating to the free function of the same name. `submit` returns a new
 * Session rather than mutating, so React can hold one in `useState`. Restore a
 * saved one with `new Session(context, deserializedState)`.
 */
export class Session {
  constructor(
    readonly context: PuzzleContext,
    readonly state: PlayState = emptyPlayState,
  ) {}

  /** Start a fresh Session: build the context (pinning the Seed if raw), empty state. */
  static start(index: RhymeIndex, seed: string | SeedWord, config?: ScoringConfig): Session {
    return new Session(startSession(index, seed, config));
  }

  /** The built Puzzle (Seed Word, respelling, Answers, Bonus Words). */
  get puzzle(): Puzzle {
    return this.context.puzzle;
  }

  /** The pinned Seed Word this Session is built around. */
  get seed(): SeedWord {
    return this.context.seed;
  }

  /** The fixed Rank denominator: the summed points of every Answer. */
  get maxScore(): number {
    return this.context.maxScore;
  }

  /** The Answer words found so far, in the order they were found. */
  get foundAnswers(): readonly string[] {
    return this.state.foundAnswers;
  }

  /** The Bonus Words collected so far, in the order they were found. */
  get foundBonus(): readonly string[] {
    return this.state.foundBonus;
  }

  /** Whether the player took the Reveal: a client reads this to stop offering entry at all. */
  get ended(): boolean {
    return this.state.ended;
  }

  /** The points a given Answer word is worth (0 if it is not an Answer). */
  pointsFor(word: string): number {
    return this.context.answerScores.get(word) ?? 0;
  }

  /** The player's Score: the summed points of the Answers found. */
  score(): number {
    return score(this.context, this.state);
  }

  /** The player's resolved Rank on the ladder. */
  rank(): Rank {
    return rank(this.context, this.state);
  }

  /** Every Rank with the Score that reaches it in this Puzzle, lowest first. */
  ladder(): RankScore[] {
    return ladder(this.context);
  }

  /** The next Rank up and the points it is away, or null at the top. */
  nextRank(): NextRank | null {
    return nextRank(this.context, this.state);
  }

  /** How far through the Puzzle: Answers found of the total, Bonus collected. */
  progress(): Progress {
    return progress(this.context, this.state);
  }

  /** Clients read this rather than reconstructing it from progress or the Reveal. */
  outcome(): SessionOutcome {
    return outcome(this.context, this.state);
  }

  /** The Answers not yet found, in the Puzzle's order — half of the Reveal. */
  missedAnswers(): PuzzleEntry[] {
    return missedAnswers(this.context, this.state);
  }

  /** The Bonus Words never collected, in the Puzzle's order — the other half. */
  missedBonusWords(): PuzzleEntry[] {
    return missedBonusWords(this.context, this.state);
  }

  /**
   * Take the Reveal: a new, ended Session. This one stays playable, so a caller
   * that has not committed the result can discard the ending.
   */
  end(): Session {
    const state = endSession(this.state);
    return state === this.state ? this : new Session(this.context, state);
  }

  /** Snapshot the Session into a durable, value-typed `PuzzleResult`. */
  toResult(meta: { date: string }): PuzzleResult {
    return toResult(this.context, this.state, meta);
  }

  /**
   * The Session to carry forward is `this` when the Submission was rejected, and
   * `result` is `null` on an ended Session (see `applySubmission`).
   */
  submit(submission: string): { session: Session; result: SubmissionResult | null } {
    const { state, result } = applySubmission(this.context, this.state, submission);
    const session = state === this.state ? this : new Session(this.context, state);
    return { session, result };
  }
}
