import { isDemotionReason, DEMOTION_REASONS, type DemotionReason } from "../../src/demotions.ts";
import { normaliseWord } from "../../src/cmudict.ts";

export const MAX_DEMOTION_BODY_BYTES = 512;

/** One line `parseDemotions` refuses stops the whole index build. */
const WORD = /^[a-z]+$/;

export type DemotionWriteRequest =
  | { ok: true; word: string; reason: DemotionReason }
  | { ok: false; error: string };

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
