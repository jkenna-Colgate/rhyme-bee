/**
 * `PlayState` is the source of truth: Score, Rank and progress are derived from it
 * and never stored in it (ADR-0006).
 */

import { normaliseWord } from "./cmudict.ts";
import type { Puzzle, PuzzleEntry, RhymeIndex, SeedWord } from "./rhymeIndex.ts";
import {
  DEFAULT_SCORING_CONFIG,
  scoreEntry,
  type ScoringConfig,
} from "./scoring.ts";
import { isAccepted, type Verdict } from "./verdict.ts";

export {
  DEFAULT_RANK_LADDER,
  DEFAULT_SCORING_CONFIG,
  scoreEntry,
  type LadderRank,
  type ScoringConfig,
} from "./scoring.ts";

export interface PuzzleContext {
  index: RhymeIndex;
  seed: SeedWord;
  puzzle: Puzzle;
  config: ScoringConfig;
  answerScores: ReadonlyMap<string, number>;
  maxScore: number;
}

export interface PlayState {
  foundAnswers: string[];
  foundBonus: string[];
  ended: boolean;
}

export const emptyPlayState: PlayState = { foundAnswers: [], foundBonus: [], ended: false };

export interface Rank {
  index: number;
  label: string;
  threshold: number;
}

export interface Progress {
  found: number;
  totalAnswers: number;
  foundBonus: number;
}

/**
 * `complete` means every Answer is found, even if the player has since taken the
 * Reveal: finishing and then looking at the Bonus Words is not giving up.
 * `given-up` is the Reveal with Answers missing.
 */
export type SessionOutcome = "in-progress" | "complete" | "given-up";

export interface RankChange {
  from: Rank;
  to: Rank;
}

export interface SubmissionResult {
  word: string;
  verdict: Verdict;
  scoreDelta: number;
  rankChange?: RankChange;
}

/** A snapshot of plain values, so a later scoring retune never rewrites a past result. */
export interface PuzzleResult {
  date: string;
  seed: string;
  finalScore: number;
  finalRank: Rank;
  found: number;
  totalAnswers: number;
}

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
 * Found words go to `adjudicate` as already submitted, so a repeat is rejected
 * while a rejected word, never stored, is judged afresh. An ended Session gives a
 * `null` result: "the game is over" is not an answer to whether a word rhymes, so
 * it is no rejection reason and the guard sits above `adjudicate`.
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

export function score(context: PuzzleContext, state: PlayState): number {
  let total = 0;
  for (const word of state.foundAnswers) total += context.answerScores.get(word) ?? 0;
  return total;
}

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

export interface RankScore {
  label: string;
  points: number;
}

export function ladder(context: PuzzleContext): RankScore[] {
  return context.config.rankLadder.map(({ label, threshold }) => ({
    label,
    points: Math.ceil((threshold * context.maxScore) / 100),
  }));
}

export interface NextRank {
  label: string;
  pointsAway: number;
}

export function nextRank(context: PuzzleContext, state: PlayState): NextRank | null {
  const next = ladder(context)[rank(context, state).index + 1];
  if (next === undefined) return null;
  return { label: next.label, pointsAway: next.points - score(context, state) };
}

export function progress(context: PuzzleContext, state: PlayState): Progress {
  return {
    found: state.foundAnswers.length,
    totalAnswers: context.puzzle.answers.length,
    foundBonus: state.foundBonus.length,
  };
}

export function outcome(context: PuzzleContext, state: PlayState): SessionOutcome {
  const { found, totalAnswers } = progress(context, state);
  if (totalAnswers > 0 && found >= totalAnswers) return "complete";
  return state.ended ? "given-up" : "in-progress";
}

export function missedAnswers(context: PuzzleContext, state: PlayState): PuzzleEntry[] {
  const found = new Set(state.foundAnswers);
  return context.puzzle.answers.filter((answer) => !found.has(answer.word));
}

export function missedBonusWords(context: PuzzleContext, state: PlayState): PuzzleEntry[] {
  const found = new Set(state.foundBonus);
  return context.puzzle.bonusWords.filter((bonus) => !found.has(bonus.word));
}

export function endSession(state: PlayState): PlayState {
  return state.ended ? state : { ...state, ended: true };
}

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

/** `submit` and `end` return a new Session rather than mutating, so React can hold one in `useState`. */
export class Session {
  constructor(
    readonly context: PuzzleContext,
    readonly state: PlayState = emptyPlayState,
  ) {}

  static start(index: RhymeIndex, seed: string | SeedWord, config?: ScoringConfig): Session {
    return new Session(startSession(index, seed, config));
  }

  get puzzle(): Puzzle {
    return this.context.puzzle;
  }

  get seed(): SeedWord {
    return this.context.seed;
  }

  get maxScore(): number {
    return this.context.maxScore;
  }

  get foundAnswers(): readonly string[] {
    return this.state.foundAnswers;
  }

  get foundBonus(): readonly string[] {
    return this.state.foundBonus;
  }

  get ended(): boolean {
    return this.state.ended;
  }

  pointsFor(word: string): number {
    return this.context.answerScores.get(word) ?? 0;
  }

  score(): number {
    return score(this.context, this.state);
  }

  rank(): Rank {
    return rank(this.context, this.state);
  }

  ladder(): RankScore[] {
    return ladder(this.context);
  }

  nextRank(): NextRank | null {
    return nextRank(this.context, this.state);
  }

  progress(): Progress {
    return progress(this.context, this.state);
  }

  outcome(): SessionOutcome {
    return outcome(this.context, this.state);
  }

  missedAnswers(): PuzzleEntry[] {
    return missedAnswers(this.context, this.state);
  }

  missedBonusWords(): PuzzleEntry[] {
    return missedBonusWords(this.context, this.state);
  }

  end(): Session {
    const state = endSession(this.state);
    return state === this.state ? this : new Session(this.context, state);
  }

  toResult(meta: { date: string }): PuzzleResult {
    return toResult(this.context, this.state, meta);
  }

  submit(submission: string): { session: Session; result: SubmissionResult | null } {
    const { state, result } = applySubmission(this.context, this.state, submission);
    const session = state === this.state ? this : new Session(this.context, state);
    return { session, result };
  }
}
