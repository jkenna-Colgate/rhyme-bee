/**
 * Parses a demotion without the transport. It names no day: wordhood belongs to
 * the word, so a word demoted from one day's screen is gone from every day.
 */

import { isDemotionReason, DEMOTION_REASONS, type DemotionReason } from "../../src/demotions.ts";
import { normaliseWord } from "../../src/cmudict.ts";

/** A word and one of two fixed reasons: well under a hundred bytes of JSON. */
export const MAX_DEMOTION_BODY_BYTES = 512;

/** A line `parseDemotions` refuses stops the index build over the whole file. */
const WORD = /^[a-z]+$/;

export type DemotionWriteRequest =
  | { ok: true; word: string; reason: DemotionReason }
  | { ok: false; error: string };

/**
 * The reason has no default: it is the rejection the player receives, and a
 * guess would call an abbreviation a name or refuse a name without saying so.
 * The word is normalised as `parseDemotions` reads it back.
 */
export function demotionWriteRequest(body: string): DemotionWriteRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not a demotion." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not a demotion." };
  }

  const { word, reason } = parsed as { word?: unknown; reason?: unknown };
  if (typeof word !== "string" || !WORD.test(normaliseWord(word))) {
    return {
      ok: false,
      error: `"${String(word)}" is not a word. A demotion names one word, in letters.`,
    };
  }
  if (typeof reason !== "string" || !isDemotionReason(reason)) {
    return {
      ok: false,
      error:
        `"${String(reason)}" is not a reason. Expected one of ${DEMOTION_REASONS.join(", ")} — ` +
        "the reason is the rejection the player receives, so it is not optional.",
    };
  }

  return { ok: true, word: normaliseWord(word), reason };
}
