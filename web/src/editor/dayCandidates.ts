/**
 * The day's own Candidates, narrowed out of the one Candidate Queue readout by
 * Rhyme Key. It computes nothing: every state was derived server-side, and the
 * browser has neither the readings nor the Normalisation to second-guess it.
 */

import type { RhymeKey } from "../../../src/phonology.ts";
import type {
  ComposedReading,
  ReadingEvidence,
  RelativeEvidence,
} from "../../../src/supplementEvidence.ts";
import type { DemotionReason } from "../../../src/demotions.ts";
import {
  isOutstanding,
  type CandidateQueueReadout,
  type ReadCandidate,
  type ReadUnconfirmedRhyme,
} from "../../../scripts/editor/editorCandidates.ts";

/** One day's slice of the queue. */
export interface DayCandidates {
  /** The key selected on: the day's own, never a key the panel chose. */
  rhymeKey: RhymeKey;
  /** Every Candidate aimed at this key, settled ones included. */
  all: ReadCandidate[];
  /** The ones that still want a ruling, which is what the panel is for. */
  outstanding: ReadCandidate[];
  /** The Seed Words they were raised against, first seen first. More than one means another Puzzle's players Appealed into this family. */
  seedWords: string[];
}

/** The Candidates aimed at one Rhyme Key: empty, never null, whether the queue is absent or the day has none. */
export function candidatesForDay(
  queue: CandidateQueueReadout | null,
  rhymeKey: RhymeKey,
): DayCandidates {
  const group = queue?.groups.find((g) => g.rhymeKey === rhymeKey);
  if (group === undefined) return { rhymeKey, all: [], outstanding: [], seedWords: [] };
  return {
    rhymeKey,
    all: group.candidates,
    outstanding: group.candidates.filter(isOutstanding),
    seedWords: group.seedWords,
  };
}

/** Which card a Candidate's state selects. */
export function cardFor(candidate: ReadCandidate): CandidateCard {
  switch (candidate.state) {
    case "resolved":
      return "settled";
    case "declined":
      return "settled";
    case "needs-tier":
      return "tier";
    case "is-a-name":
      return "name";
    case "suggested-demotion":
      return "suggested-demotion";
    case "unconfirmed-rhyme":
      return "unconfirmed";
    case "needs-correction":
      return "correction";
    case "addable":
      // A word the pinned sources already read, on the target, and which lacks
      // only wordhood: there is no reading to derive and none to correct, so it
      // is the plain add and not the derivation card.
      return candidate.relatives.length > 0 || candidate.composed !== null
        ? "derivation"
        : "add";
  }
}

/**
 * `resolved` and `declined` share `settled`, and `addable` splits on whether
 * there is anything to derive from. A standing Unconfirmed Rhyme draws
 * `unconfirmed`, so its Candidate offers the line's controls and not a second set.
 */
export type CandidateCard =
  | "settled"
  | "tier"
  | "name"
  | "suggested-demotion"
  | "unconfirmed"
  | "correction"
  | "add"
  | "derivation";

/** The evidence one card shows. Every card gets all three, emptied where its case does not turn on them. */
export interface CardEvidence {
  /** The word's own readings, each with the Rhyme Key it computes to. */
  readings: ReadingEvidence[];
  /** Inflectional relatives a reading could be derived from. */
  relatives: RelativeEvidence[];
  /** A reading composed from a compound split, when one reaches the target. */
  composed: ComposedReading | null;
}

const NOTHING: CardEvidence = { readings: [], relatives: [], composed: null };

/**
 * A card shows the evidence its own case turns on and not the rest: a
 * correction card the direct readings, a derivation card the relatives and the
 * composed reading. `gatherEvidence` finds no relatives for a word that reads
 * anyway; emptying them here keeps the rule from depending on that.
 */
export function evidenceFor(candidate: ReadCandidate): CardEvidence {
  switch (candidate.state) {
    case "declined":
    case "is-a-name":
    case "suggested-demotion":
      // None of these rulings is made from a reading. A Decline is already
      // made, and a name or a non-word is never valid however well it rhymes.
      return NOTHING;
    case "resolved":
    case "needs-tier":
    case "needs-correction":
      return { readings: candidate.readings, relatives: [], composed: null };
    case "unconfirmed-rhyme":
      // The engine's own readings, which an Overrule's line is weighed against.
      // A Missing Reading has none.
      return { readings: candidate.listed.readings, relatives: [], composed: null };
    case "addable":
      return cardFor(candidate) === "derivation"
        ? { readings: [], relatives: candidate.relatives, composed: candidate.composed }
        : { readings: candidate.readings, relatives: [], composed: null };
  }
}

/**
 * Offered on `addable` alone, where the engine holds no reading it will accept.
 * A `needs-correction` word has one, and an add there would replace a
 * pronunciation nobody approved replacing.
 */
export function offersAdd(candidate: ReadCandidate): boolean {
  return candidate.state === "addable";
}

/**
 * The Decline the Judge's wordhood answer suggests, or null. It marks a ruling
 * the Decline offers and chooses none: making a Demotion is the editor's act.
 */
export function suggestedDemotion(candidate: ReadCandidate): DemotionReason | null {
  return candidate.state === "suggested-demotion" ? candidate.reason : null;
}

/**
 * The day's standing Unconfirmed Rhymes. A line whose word is already a
 * Candidate on this key is left out, so each pair shows once, on the Candidate's
 * card. Both words are normalised server-side, so they compare as they are.
 */
export function unconfirmedForDay(
  queue: CandidateQueueReadout | null,
  rhymeKey: RhymeKey,
): ReadUnconfirmedRhyme[] {
  const appealed = new Set(candidatesForDay(queue, rhymeKey).all.map((c) => c.word));
  return (queue?.unconfirmedRhymes ?? []).filter(
    (u) => u.line.rhymeKey === rhymeKey && !appealed.has(u.line.word),
  );
}
