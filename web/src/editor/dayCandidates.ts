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

export interface DayCandidates {
  rhymeKey: RhymeKey;
  /** Settled ones included. */
  all: ReadCandidate[];
  outstanding: ReadCandidate[];
  /** More than one means another Puzzle's players Appealed into this family. */
  seedWords: string[];
}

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
      return candidate.relatives.length > 0 || candidate.composed !== null
        ? "derivation"
        : "add";
  }
}

export type CandidateCard =
  | "settled"
  | "tier"
  | "name"
  | "suggested-demotion"
  | "unconfirmed"
  | "correction"
  | "add"
  | "derivation";

export interface CardEvidence {
  readings: ReadingEvidence[];
  relatives: RelativeEvidence[];
  composed: ComposedReading | null;
}

const NOTHING: CardEvidence = { readings: [], relatives: [], composed: null };

/** A card shows the evidence its own case turns on and not the rest. */
export function evidenceFor(candidate: ReadCandidate): CardEvidence {
  switch (candidate.state) {
    case "declined":
    case "is-a-name":
    case "suggested-demotion":
      // None of these rulings is made from a reading.
      return NOTHING;
    case "resolved":
    case "needs-tier":
    case "needs-correction":
      return { readings: candidate.readings, relatives: [], composed: null };
    case "unconfirmed-rhyme":
      // What an Overrule's line is weighed against. A Missing Reading has none.
      return { readings: candidate.listed.readings, relatives: [], composed: null };
    case "addable":
      return cardFor(candidate) === "derivation"
        ? { readings: [], relatives: candidate.relatives, composed: candidate.composed }
        : { readings: candidate.readings, relatives: [], composed: null };
  }
}

/**
 * A `needs-correction` word has a reading, and an add there would replace a pronunciation nobody
 * approved replacing.
 */
export function offersAdd(candidate: ReadCandidate): boolean {
  return candidate.state === "addable";
}

export function suggestedDemotion(candidate: ReadCandidate): DemotionReason | null {
  return candidate.state === "suggested-demotion" ? candidate.reason : null;
}

/**
 * A line whose word is already a Candidate on this key is left out, so each pair shows once, on the
 * Candidate's card.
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
