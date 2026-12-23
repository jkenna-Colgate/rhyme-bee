/**
 * What the Editor's Pass asks about a list of words: facts about each word,
 * never a verdict, so the grouping into piles stays in the browser and can
 * change without changing the wire. The shapes live here because the browser
 * builds the request and cannot import the plugin that builds the reply.
 */

import type { RhymeKey } from "../../../src/phonology.ts";
import type { WordEvidence } from "../../../src/supplementEvidence.ts";

/** `WordEvidence` plus knownness, which `EvidenceContext` does not carry. */
export interface WordFacts extends WordEvidence {
  /**
   * The word's own prevalence row, never a lemma's, or `null`. It orders and
   * never admits: a word with no row is a Bonus Word (ADR-0003), not a non-word.
   */
  knownness: number | null;
}

/** One Rhyme Key, never a set: composing against many is ADR-0014's measured failure. */
export interface EvidenceRequest {
  rhymeKey: RhymeKey;
  words: string[];
}

/** The reply echoes its key, since the day can move while the request is in flight. */
export interface EvidenceReply {
  rhymeKey: RhymeKey;
  words: WordFacts[];
}
