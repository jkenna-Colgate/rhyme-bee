/**
 * Parses an evidence lookup without the transport. The Rhyme Key is named
 * outright rather than resolved from a date, unlike an add, because nothing
 * here writes: the key travels back on the reply so the browser can check it is
 * still the one on screen.
 */

import { normaliseWord } from "../../src/cmudict.ts";
import { isRhymeKeyShape } from "../../src/declines.ts";
import type { EvidenceRequest } from "../src/editor/evidence.ts";

const WORD = /^[a-z]+$/;

/**
 * A lookup costs a map read per word and waits on nothing, so this is no sizing
 * of the work: it refuses only a body that could be a mistake, far past any
 * third-party rhyme list for one key.
 */
export const MAX_EVIDENCE_WORDS = 5000;

/** As in `editorAddRequest.ts`: a 42-letter word with its quotes and comma. */
const BYTES_PER_WORD = 45;

/** The field names, Rhyme Key, brackets and braces: under 70 bytes, rounded up. */
const ENVELOPE_BYTES = 128;

export const MAX_EVIDENCE_BODY_BYTES = BYTES_PER_WORD * MAX_EVIDENCE_WORDS + ENVELOPE_BYTES;

export type EvidenceReadRequest =
  | ({ ok: true } & EvidenceRequest)
  | { ok: false; error: string };

/**
 * An empty list is a well-formed question with an empty answer. Duplicates are
 * refused, as in `editorAddRequest.ts`: a reply shorter than its list reads as lost words.
 */
export function evidenceReadRequest(body: string): EvidenceReadRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not an evidence lookup." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not an evidence lookup." };
  }

  const { rhymeKey, words } = parsed as { rhymeKey?: unknown; words?: unknown };
  if (typeof rhymeKey !== "string" || !isRhymeKeyShape(rhymeKey.trim())) {
    return {
      ok: false,
      error:
        `"${String(rhymeKey)}" is not a Rhyme Key. A lookup is held against one key — ` +
        "the day's — and never a set of them.",
    };
  }
  if (!Array.isArray(words) || words.some((word) => typeof word !== "string")) {
    return { ok: false, error: "A lookup names words. Expected a list of them." };
  }
  if (words.length > MAX_EVIDENCE_WORDS) {
    return {
      ok: false,
      error:
        `That is ${words.length} words, and one lookup answers about ${MAX_EVIDENCE_WORDS}. ` +
        "That is more than any rhyme list published for a single Rhyme Key, so it is worth checking what was pasted.",
    };
  }

  const normalised = (words as string[]).map(normaliseWord);
  const malformed = normalised.find((word) => !WORD.test(word));
  if (malformed !== undefined) {
    return {
      ok: false,
      error: `"${malformed}" is not a word. A lookup names words, in letters.`,
    };
  }
  if (new Set(normalised).size !== normalised.length) {
    return { ok: false, error: "That lookup names the same word twice." };
  }

  return { ok: true, rhymeKey: rhymeKey.trim(), words: normalised };
}
