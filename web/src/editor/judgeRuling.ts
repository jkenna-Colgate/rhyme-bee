/**
 * What the Judge left, in the editor's terms: the sentence beside a Candidate it
 * ruled on, and the proposal a Confirm approves. The sentences say what the
 * Judge did, never what the editor should; they are tables over closed unions.
 */

import type { ReadUnconfirmedRhyme } from "../../../scripts/editor/editorCandidates.ts";
import type { JudgeRulingRecord, Landed } from "../../../src/judgeLanding.ts";
import type { WhatTheGameKnew } from "../../../src/judge.ts";
import { respell } from "../../../src/respelling.ts";
import type { CorrectionProposal } from "../../../scripts/editor/correctionOutcome.ts";

/** What the game knew, which is what a ruling is named for. */
export const KNEW_SENTENCE: Record<WhatTheGameKnew, string> = {
  "missing-reading": "a Missing Reading: the game held no reading for the word",
  overrule: "an Overrule: the game's reading misses this Rhyme Key",
};

/** What the ruling wrote, and so what is left for the editor. */
export const LANDED_SENTENCE: Record<Landed, string> = {
  reading: "It wrote the reading, so the word rhymes on this key by itself.",
  "unconfirmed-rhyme": "It listed an Unconfirmed Rhyme: accepted on this key without Points until you confirm or Decline it.",
  "suggested-demotion": "It wrote nothing, and suggests a Demotion.",
  nothing: "It wrote nothing, and the Candidate waits for your ruling.",
};

const WORDHOOD_SENTENCE: Record<NonNullable<JudgeRulingRecord["wordhood"]>["verdict"], string> = {
  word: "a word",
  name: "a name",
  "not-a-word": "not a word",
};

/**
 * The Judge's ruling as a few plain sentences: what it heard, how sure it was,
 * what the game knew, and what landed. Its own one-sentence reason is shown
 * apart, as written.
 */
export function judgeRulingSentence(r: JudgeRulingRecord): string {
  const heard = r.verdict === "rhyme"
    ? `judged it a Rhyme${r.reading ? `, hearing ${r.reading}` : ""}`
    : "judged it no Rhyme";
  const wordhood = r.wordhood
    ? ` Asked whether it is a word, it said ${WORDHOOD_SENTENCE[r.wordhood.verdict]} (${r.wordhood.confidence} confidence).`
    : "";
  const landed = r.heldBack === "scheduled-seed-word"
    ? "It wrote nothing: the word is a scheduled Seed Word, which is never an Unconfirmed Rhyme."
    : LANDED_SENTENCE[r.landed];
  return `The Judge (${r.model}, ${r.date}) ${heard} at ${r.confidence} confidence, on ${KNEW_SENTENCE[r.knew]}.${wordhood} ${landed}`;
}

/**
 * How an Unconfirmed Rhyme is confirmed: `approve` the Judge's reading in hand,
 * `ask` for a correction on an Overrule, or `add` on a Missing Reading, since
 * the correction route answers `nothing-to-correct` for a word with no reading.
 */
export type ConfirmGesture = "approve" | "ask" | "add";

/** Which of the three a line offers. Pure, so the choice is tested away from the card. */
export function confirmGesture(u: ReadUnconfirmedRhyme): ConfirmGesture {
  if (u.proposal !== null) return "approve";
  return u.readings.length > 0 ? "ask" : "add";
}

/**
 * The proposal a Confirm approves: the Judge's reading beside the engine's own,
 * through the correction route like any other reading (ADR-0017 amended). Null
 * when there is no reading to confirm, and the editor asks an agent or queues
 * an add instead (`confirmGesture`).
 */
export function confirmProposal(u: ReadUnconfirmedRhyme): CorrectionProposal | null {
  if (u.proposal === null) return null;
  return {
    outcome: "proposed",
    word: u.line.word,
    target: u.line.rhymeKey,
    current: u.readings,
    phonemes: u.proposal.phonemes,
    key: u.proposal.key,
    respelling: respell(u.proposal.phonemes),
    reaches: u.proposal.reaches,
  };
}
