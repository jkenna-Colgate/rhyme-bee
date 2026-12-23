/**
 * The Tier move from Session Records (ADR-0015 amended): a Bonus Word enough
 * players produce becomes an Answer, with nobody ruling on it. Moves go to Answer
 * only, since a word a Session never found may mean the Session stopped early.
 */

import type { TierVerdict } from "./tierOverride.ts";

/** The confidence a move needs that more than `share` of players find the word (claimed: 95%). */
export const MOVE_CONFIDENCE = 0.95;

/** Placeholders, unclaimed: none is tuned against real play or ruled on. Change them here; nothing else holds a copy. */
export const TIER_MOVE_SETTINGS = {
  /** A Bonus Word one player in five produces unprompted is retrieved as well as many Answers are. */
  share: 0.2,
  /** The share of a day's Sessions that should reach Laureate. */
  reachabilityFloor: 0.1,
  /** The fewest Sessions a day needs before its share is reported against the floor. */
  fewestSessionsPerDay: 20,
} as const;

/**
 * The one-sided Clopper-Pearson (exact binomial) lower bound on a find share, by
 * bisection on the binomial tail. Exact rather than Wilson, which is generous at
 * this edge: one find in one Session bounds at 0.27 by Wilson and 0.05 exact.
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

/** One replayed Session, as far as the pooling reads it. */
export interface PlayedSession {
  /** The Session Record's id. A resend carries the same one. */
  id: string;
  /** Every word the Session's Puzzle holds: its Answers and its Bonus Words. */
  held: readonly string[];
  /** Every word the Session accepted, Answer or not. */
  found: readonly string[];
}

/** One word's evidence: Sessions that found it, of the Sessions whose Puzzle held it. */
export interface FindCount {
  finds: number;
  sessions: number;
}

/** A resend overwrites a Session Record, so a Session met twice counts once, as its last copy. */
function latestCopies<T extends { id: string }>(sessions: readonly T[]): Iterable<T> {
  const latest = new Map<string, T>();
  for (const session of sessions) latest.set(session.id, session);
  return latest.values();
}

/**
 * Each word's finds pooled over every day and lap it is in, so a word on two Rhyme
 * Keys (`excuse`) gets one verdict rather than one day moving it and the other
 * back. A word the Puzzle does not hold (a Weak Rhyme, an Unconfirmed Rhyme) holds
 * no Tier, so its finds are no evidence about one.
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

/** The editor's standing Tier verdict on a word, as the moves read it. */
export interface StandingEditorVerdict {
  verdict: TierVerdict;
  /** Set from the Editor's Pass. A locked verdict beats a move. */
  locked: boolean;
}

export interface MoveInput {
  pooled: ReadonlyMap<string, FindCount>;
  /** The find share a move must be confident is exceeded. */
  share: number;
  /** Whether the word is a Bonus Word in the index the Sessions were replayed against. */
  isBonusWord: (word: string) => boolean;
  /** Whether the pinned prevalence data holds a row for the word itself. */
  hasPrevalence: (word: string) => boolean;
  /** Whether the word is in the names data. */
  isName: (word: string) => boolean;
  /** `data/tier-overrides.csv`, resolved to one verdict per word. */
  standing: ReadonlyMap<string, StandingEditorVerdict>;
  /** Every word `data/tier-moves.csv` already moves. */
  moved: ReadonlySet<string>;
}

/** A word moved to Answer, with the evidence that moved it. */
export interface TierMove extends FindCount {
  word: string;
  /** The one-sided lower bound on the find share, which cleared the share. */
  lowerBound: number;
}

/** Why a word that cleared the share does not move. */
export type HeldBackReason = "name" | "no-prevalence" | "locked";

export interface HeldBack extends TierMove {
  reason: HeldBackReason;
}

export interface DecidedMoves {
  /** New moves, to be appended to `data/tier-moves.csv`. */
  moves: TierMove[];
  /** Every word that cleared the share and was held back, and why. */
  heldBack: HeldBack[];
  /** Every unlocked editor verdict a move overrides: only `bonus` can be, as every other verdict already allows an Answer. */
  overridden: { word: string; verdict: TierVerdict }[];
}

/**
 * A Bonus Word moves when the lower bound on its pooled find share exceeds `share`,
 * it has a prevalence row and is not a name (players type words just to see what
 * scores, and most rowless Bonus Words are names and junk), and no locked editor
 * verdict holds it. Nothing moves down: a move down feeds itself, as a smaller
 * maximum Score brings Laureate sooner and players stop sooner (ADR-0015).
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

// --- the moves file -------------------------------------------------------------

/**
 * The job's own file, never `data/tier-overrides.csv`, whose header says the
 * Editor's Pass writes it. Append-only; only the word is read at build time, and
 * the rest is the evidence, kept as an audit trail.
 */
export const TIER_MOVES_HEADER = "word,moved,finds,sessions,lower_bound";

const MOVE_COLUMNS = 5;

/** One move as a newline-terminated line, ready to append. */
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

/** One replayed Session, as far as the Reachability lines read it. */
export interface DaySession {
  id: string;
  /** The Daily Puzzle's date. */
  date: string;
  reachedLaureate: boolean;
}

export interface ReachabilitySettings {
  /** The share of a day's Sessions that should reach Laureate. */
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

/**
 * Days with enough Sessions whose share reaching Laureate is under the floor.
 * Reported, never acted on: a Session that stopped early looks like one that could
 * not go on. Per day, because Session Records are unlinked (ADR-0019).
 */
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
