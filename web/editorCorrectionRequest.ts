/**
 * Parses a correction request without the transport. One route answers both
 * asks: a word and a Rhyme Key asks for a proposal and writes nothing; the same
 * plus a reading and a mode approves it. "Nothing is written until you approve"
 * is therefore a fact about a body with no `phonemes`, which this module can test.
 */

import { normaliseWord } from "../src/cmudict.ts";
import { isRhymeKeyShape } from "../src/declines.ts";
import type { Pronunciation, RhymeKey } from "../src/phonology.ts";
import { CORRECTION_MODES, type CorrectionMode } from "./src/editor/correction.ts";

const WORD = /^[a-z]+$/;

/**
 * Checked again on approval because the reading becomes a line of committed
 * data: `parseCmudict` reads whatever follows the head word as phonemes.
 */
const PHONEME = /^[A-Z]{1,3}[012]?$/;

/** A bound on unbounded input to a committed file; no real reading is near it. */
const MAX_PHONEMES = 64;

/** 64 phonemes with quoting, plus about a hundred bytes of envelope, rounded up. */
export const MAX_CORRECTION_BODY_BYTES = 1024;

export type CorrectionRequest =
  | { ok: true; ask: "propose"; word: string; rhymeKey: RhymeKey }
  | {
      ok: true;
      ask: "approve";
      word: string;
      rhymeKey: RhymeKey;
      phonemes: Pronunciation;
      mode: CorrectionMode;
    }
  | { ok: false; error: string };

/**
 * `mode` is required rather than defaulted on an approval: choosing between
 * replacing a reading and joining it is the editor's choice (ADR-0017).
 */
export function correctionRequest(body: string): CorrectionRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not a correction." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not a correction." };
  }

  const { word, rhymeKey, phonemes, mode } = parsed as {
    word?: unknown;
    rhymeKey?: unknown;
    phonemes?: unknown;
    mode?: unknown;
  };

  if (typeof word !== "string" || !WORD.test(normaliseWord(word))) {
    return {
      ok: false,
      error: `"${String(word)}" is not a word. A correction names one word, in letters.`,
    };
  }
  if (typeof rhymeKey !== "string" || !isRhymeKeyShape(rhymeKey.trim())) {
    return {
      ok: false,
      error:
        `"${String(rhymeKey)}" is not a Rhyme Key. A correction is judged against the key the ` +
        "Candidate was recorded against, which is what the proposal has to reach.",
    };
  }

  const named = normaliseWord(word);
  const target = rhymeKey.trim();

  if (phonemes === undefined) {
    if (mode !== undefined) {
      return {
        ok: false,
        error:
          "That names replace or join but no reading to write. Ask for a proposal first — " +
          "nothing is written until a reading is approved.",
      };
    }
    return { ok: true, ask: "propose", word: named, rhymeKey: target };
  }

  if (
    !Array.isArray(phonemes) ||
    phonemes.length === 0 ||
    phonemes.length > MAX_PHONEMES ||
    phonemes.some((p) => typeof p !== "string" || !PHONEME.test(p))
  ) {
    return {
      ok: false,
      error:
        "That is not a reading. An approved correction names the phonemes as a list of ARPAbet " +
        "symbols, with stress digits on the vowels.",
    };
  }
  // Imported rather than re-listed, so the browser cannot send a mode this route refuses.
  if (typeof mode !== "string" || !CORRECTION_MODES.some((m) => m === mode)) {
    return {
      ok: false,
      error:
        `"${String(mode)}" is not a choice. A correction either replaces the engine's reading ` +
        "or joins it as an alternate, and only the editor knows which.",
    };
  }

  return {
    ok: true,
    ask: "approve",
    word: named,
    rhymeKey: target,
    phonemes: phonemes as Pronunciation,
    mode: mode as CorrectionMode,
  };
}
