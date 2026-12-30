/**
 * The verdict contract: `adjudicate` says why a Submission failed (ADR-0005), and
 * every acceptance reports the reading that justified it, so `tear` for `beer`
 * shows /IH R/ and not /EH R/.
 */

import type { Pronunciation } from "./phonology.ts";

/** The closed set of rejection reasons. Adding one is a deliberate change. */
export type RejectionReason =
  | "is-the-seed-word"
  | "already-submitted"
  | "malformed"
  | "not-a-known-word"
  | "proper-noun"
  | "does-not-rhyme";

/**
 * Each rejection reason in words a player can read, here rather than in a view so
 * the shell and the REPL say the same thing. Exhaustive by type, so a new reason
 * does not compile until it has words (ADR-0005). A fragment completing "…".
 */
export const REJECTION_MESSAGE: Record<RejectionReason, string> = {
  // Most Appealed rhymes are missing readings, so this claims less than "doesn't rhyme" (ADR-0020).
  "does-not-rhyme": "not on our rhyme list",
  "is-the-seed-word": "that’s the Seed Word itself",
  "already-submitted": "you’ve already found that",
  "proper-noun": "proper nouns don’t count",
  "not-a-known-word": "not a word we know",
  malformed: "letters only, please",
};

/** How a Submission that rhymes and is a word is tiered (ADR-0003). */
export type Tier = "answer" | "bonus";

/** The shipped Answer line, where the Tier sitting's marks placed it (ADR-0003 amended). */
export const ANSWER_LINE = 1.0;

/**
 * The comparison the lemma walk ends at. One function because the index and the
 * sentinel guard (ADR-0015) must agree exactly: a guard restating it would pass
 * after the comparison changed.
 */
export function tierFor(knownness: number, knownnessThreshold: number): Tier {
  return knownness >= knownnessThreshold ? "answer" : "bonus";
}

/** A Submission that rhymes and is a word: it holds a Tier. */
export interface TieredVerdict {
  outcome: Tier;
  /** The pronunciation whose Rhyme Key matched the Seed Word. */
  pronunciation: Pronunciation;
  /** Plain-English respelling of that pronunciation, stress marked. */
  respelling: string;
  /** Letter count of the surface form, exposed so scoring can be built later. */
  length: number;
  /** Word-prevalence score, or null when the word is absent from the data. */
  knownness: number | null;
}

/**
 * Accepted without Points and holding no Tier, so no knownness; shown as a Bonus
 * Word and never in the Reveal. `unconfirmed` is an Unconfirmed Rhyme, which
 * carries no pronunciation since on a Missing Reading there is none. `weak` is a
 * Weak Rhyme (ADR-0020), worked out at submission.
 */
export interface UntieredVerdict {
  outcome: "unconfirmed" | "weak";
  /** Letter count of the surface form, as a Tiered verdict reports it. */
  length: number;
}

/** Every verdict that accepts the Submission. */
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

/** True for an accepted word that holds a Tier, and so reports its reading. */
export function isTiered(verdict: Verdict): verdict is TieredVerdict {
  return verdict.outcome === "answer" || verdict.outcome === "bonus";
}

/** Every accepted outcome that scores nothing. A client shows all three as a Bonus Word. */
export type UnscoredOutcome = Exclude<AcceptedVerdict["outcome"], "answer">;

/** Exhaustive by type, so the Appeal's validation cannot fall behind a new unscored outcome. */
const UNSCORED_OUTCOMES: Record<UnscoredOutcome, true> = { bonus: true, unconfirmed: true, weak: true };

/** The rejection reason or unscored outcome an Appeal says the engine gave (ADR-0020). */
export type AppealedVerdict = Exclude<RejectionReason, "malformed"> | UnscoredOutcome;

/**
 * Null for an Answer, which nobody Appeals, and for a malformed Submission, since
 * a report's word is letters only; a client offers the Appeal control exactly when this is not null.
 */
export function appealedVerdict(verdict: Verdict): AppealedVerdict | null {
  if (verdict.outcome === "rejected") return verdict.reason === "malformed" ? null : verdict.reason;
  if (verdict.outcome === "answer") return null;
  return verdict.outcome;
}

/** True for a string an Appeal may carry as its verdict. */
export function isAppealedVerdict(value: string): value is AppealedVerdict {
  if (value === "malformed") return false;
  return Object.hasOwn(REJECTION_MESSAGE, value) || Object.hasOwn(UNSCORED_OUTCOMES, value);
}
