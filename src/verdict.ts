import type { Pronunciation } from "./phonology.ts";

export type RejectionReason =
  | "is-the-seed-word"
  | "already-submitted"
  | "malformed"
  | "not-a-known-word"
  | "proper-noun"
  | "does-not-rhyme";

export const REJECTION_MESSAGE: Record<RejectionReason, string> = {
  // Most Appealed rhymes are missing readings, so this claims less than "doesn't rhyme" (ADR-0020).
  "does-not-rhyme": "not on our rhyme list",
  "is-the-seed-word": "that’s the Seed Word itself",
  "already-submitted": "you’ve already found that",
  "proper-noun": "proper nouns don’t count",
  "not-a-known-word": "not a word we know",
  malformed: "letters only, please",
};

export type Tier = "answer" | "bonus";

/** The shipped Answer line, where the Tier sitting's marks placed it (ADR-0003 amended). */
export const ANSWER_LINE = 1.0;

/**
 * One function because the index and the sentinel guard (ADR-0015) must agree
 * exactly: a guard restating it would pass after the comparison changed.
 */
export function tierFor(knownness: number, knownnessThreshold: number): Tier {
  return knownness >= knownnessThreshold ? "answer" : "bonus";
}

export interface TieredVerdict {
  outcome: Tier;
  pronunciation: Pronunciation;
  respelling: string;
  length: number;
  knownness: number | null;
}

/**
 * Accepted without Points and holding no Tier, so no knownness. An Unconfirmed
 * Rhyme carries no pronunciation, since on a Missing Reading there is none.
 */
export interface UntieredVerdict {
  outcome: "unconfirmed" | "weak";
  length: number;
}

export type AcceptedVerdict = TieredVerdict | UntieredVerdict;

export interface RejectedVerdict {
  outcome: "rejected";
  reason: RejectionReason;
  /** For `does-not-rhyme`, the reading the game used, so the player can see why. */
  pronunciation?: Pronunciation;
  respelling?: string;
}

export type Verdict = AcceptedVerdict | RejectedVerdict;

export function isAccepted(verdict: Verdict): verdict is AcceptedVerdict {
  return verdict.outcome !== "rejected";
}

export function isTiered(verdict: Verdict): verdict is TieredVerdict {
  return verdict.outcome === "answer" || verdict.outcome === "bonus";
}

/** A client shows all three as a Bonus Word. */
export type UnscoredOutcome = Exclude<AcceptedVerdict["outcome"], "answer">;

/** A record and not a list, so a new unscored outcome does not compile until it is here. */
const UNSCORED_OUTCOMES: Record<UnscoredOutcome, true> = { bonus: true, unconfirmed: true, weak: true };

export type AppealedVerdict = Exclude<RejectionReason, "malformed"> | UnscoredOutcome;

/**
 * Null for an Answer, which nobody Appeals, and for a malformed Submission, since a
 * report's word is letters only. A client offers the Appeal control exactly when
 * this is not null.
 */
export function appealedVerdict(verdict: Verdict): AppealedVerdict | null {
  if (verdict.outcome === "rejected") return verdict.reason === "malformed" ? null : verdict.reason;
  if (verdict.outcome === "answer") return null;
  return verdict.outcome;
}

export function isAppealedVerdict(value: string): value is AppealedVerdict {
  if (value === "malformed") return false;
  return Object.hasOwn(REJECTION_MESSAGE, value) || Object.hasOwn(UNSCORED_OUTCOMES, value);
}
