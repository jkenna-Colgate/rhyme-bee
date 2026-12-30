import type { TierVerdict } from "./tierOverride.ts";

/** How sure a move must be that more than `share` of players find the word (ADR-0015, amended 2026-10-25). */
export const MOVE_CONFIDENCE = 0.95;

/** Placeholders, unclaimed: none is tuned against real play or ruled on. */
export const TIER_MOVE_SETTINGS = {
  /** A Bonus Word one player in five produces unprompted is retrieved as well as many Answers are. */
  share: 0.2,
  /** The share of a day's Sessions that should reach Laureate. */
  reachabilityFloor: 0.1,
  fewestSessionsPerDay: 20,
} as const;

/**
 * The one-sided Clopper-Pearson lower bound. Exact rather than Wilson, which is generous at this edge:
 * one find in one Session bounds at 0.27 by Wilson and 0.05 exact.
 */
export function findShareLowerBound(
  finds: number,
  sessions: number,
  confidence: number = MOVE_CONFIDENCE,
): number {
  if (finds <= 0 || sessions <= 0) return 0;
  const alpha = 1 - confidence;
  if (finds >= sessions) return Math.pow(alpha, 1 / sessions);

  let low = 0;
  let high = 1;
  for (let step = 0; step < 60; step++) {
    const mid = (low + high) / 2;
    if (upperTail(finds, sessions, mid) < alpha) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** P(X >= k) for X ~ Binomial(n, p), summed in log space so a large n cannot underflow. */
function upperTail(k: number, n: number, p: number): number {
  const logP = Math.log(p);
  const logQ = Math.log1p(-p);
  // log C(n, k), built up once, then stepped term to term.
  let logChoose = 0;
  for (let i = 1; i <= k; i++) logChoose += Math.log(n - k + i) - Math.log(i);
  let tail = 0;
  for (let j = k; j <= n; j++) {
    tail += Math.exp(logChoose + j * logP + (n - j) * logQ);
    logChoose += Math.log(n - j) - Math.log(j + 1);
  }
  return tail;
}

export interface PlayedSession {
  id: string;
  held: readonly string[];
  found: readonly string[];
}

export interface FindCount {
  finds: number;
  sessions: number;
}

/** A resend carries the same id, so a Session met twice counts once, as its last copy. */
function latestCopies<T extends { id: string }>(sessions: readonly T[]): Iterable<T> {
  const latest = new Map<string, T>();
  for (const session of sessions) latest.set(session.id, session);
  return latest.values();
}

/**
 * Pooled over every day and lap, so a word on two Rhyme Keys (`excuse`) gets one verdict rather than
 * one day moving it and the other back. A word the Puzzle does not hold (a Weak Rhyme, an Unconfirmed
 * Rhyme) holds no Tier, so its finds are no evidence about one.
 */
export function poolFinds(sessions: readonly PlayedSession[]): Map<string, FindCount> {
  const pooled = new Map<string, FindCount>();
  for (const session of latestCopies(sessions)) {
    const found = new Set(session.found);
    for (const word of new Set(session.held)) {
      const count = pooled.get(word) ?? { finds: 0, sessions: 0 };
      count.sessions += 1;
      if (found.has(word)) count.finds += 1;
      pooled.set(word, count);
    }
  }
  return pooled;
}

export interface StandingEditorVerdict {
  verdict: TierVerdict;
  locked: boolean;
}

export interface MoveInput {
  pooled: ReadonlyMap<string, FindCount>;
  share: number;
  isBonusWord: (word: string) => boolean;
  /** Whether the pinned prevalence data holds a row for the word itself. */
  hasPrevalence: (word: string) => boolean;
  isName: (word: string) => boolean;
  standing: ReadonlyMap<string, StandingEditorVerdict>;
  moved: ReadonlySet<string>;
}

export interface TierMove extends FindCount {
  word: string;
  lowerBound: number;
}

export type HeldBackReason = "name" | "no-prevalence" | "locked";

export interface HeldBack extends TierMove {
  reason: HeldBackReason;
}

export interface DecidedMoves {
  moves: TierMove[];
  heldBack: HeldBack[];
  /** Only `bonus` can be overridden, as every other verdict already allows an Answer. */
  overridden: { word: string; verdict: TierVerdict }[];
}

/**
 * A name or a word with no prevalence row is held back: players type words just to see what scores,
 * and most rowless Bonus Words are names and junk. Nothing moves down, because a move down feeds
 * itself (ADR-0015).
 */
export function decideMoves(input: MoveInput): DecidedMoves {
  const moves: TierMove[] = [];
  const heldBack: HeldBack[] = [];

  for (const [word, count] of [...input.pooled].sort(([a], [b]) => a.localeCompare(b))) {
    if (input.moved.has(word) || !input.isBonusWord(word)) continue;
    const lowerBound = findShareLowerBound(count.finds, count.sessions);
    if (lowerBound <= input.share) continue;

    const move: TierMove = { word, ...count, lowerBound };
    const reason = heldBackReason(input, word);
    if (reason === null) moves.push(move);
    else heldBack.push({ ...move, reason });
  }

  const overridden: DecidedMoves["overridden"] = [];
  const allMoved = new Set([...input.moved, ...moves.map((m) => m.word)]);
  for (const word of [...allMoved].sort()) {
    const standing = input.standing.get(word);
    if (standing !== undefined && !standing.locked && standing.verdict === "bonus") {
      overridden.push({ word, verdict: standing.verdict });
    }
  }

  return { moves, heldBack, overridden };
}

/** Only the word is read at build time; the rest is the evidence. */
export const TIER_MOVES_HEADER = "word,moved,finds,sessions,lower_bound";

const MOVE_COLUMNS = 5;

export function serialiseTierMove(move: TierMove, moved: string): string {
  return `${move.word},${moved},${move.finds},${move.sessions},${move.lowerBound.toFixed(4)}\n`;
}

/** A row that does not parse throws: dropping it would leave a word at the Tier the evidence moved it from. */
export function parseTierMoves(text: string): Set<string> {
  const words = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line === TIER_MOVES_HEADER) continue;
    const fields = line.split(",");
    if (fields.length !== MOVE_COLUMNS || !/^[a-z]+$/.test(fields[0]!)) {
      throw new Error(
        `Tier move "${line}": expected ${MOVE_COLUMNS} columns (${TIER_MOVES_HEADER}), led by a word.`,
      );
    }
    words.add(fields[0]!);
  }
  return words;
}

export interface DaySession {
  id: string;
  date: string;
  reachedLaureate: boolean;
}

export interface ReachabilitySettings {
  floor: number;
  /** The fewest Sessions a day needs before its share says anything. */
  fewestSessions: number;
}

export interface DayUnderFloor {
  date: string;
  sessions: number;
  reached: number;
  share: number;
}

/** Reported, never acted on: a Session that stopped early looks like one that could not go on. */
export function daysUnderFloor(
  sessions: readonly DaySession[],
  settings: ReachabilitySettings,
): DayUnderFloor[] {
  const days = new Map<string, { sessions: number; reached: number }>();
  for (const session of latestCopies(sessions)) {
    const day = days.get(session.date) ?? { sessions: 0, reached: 0 };
    day.sessions += 1;
    if (session.reachedLaureate) day.reached += 1;
    days.set(session.date, day);
  }

  const under: DayUnderFloor[] = [];
  for (const [date, day] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    if (day.sessions < settings.fewestSessions) continue;
    const share = day.reached / day.sessions;
    if (share < settings.floor) under.push({ date, ...day, share });
  }
  return under;
}

function heldBackReason(input: MoveInput, word: string): HeldBackReason | null {
  if (input.isName(word)) return "name";
  if (!input.hasPrevalence(word)) return "no-prevalence";
  if (input.standing.get(word)?.locked === true) return "locked";
  return null;
}
