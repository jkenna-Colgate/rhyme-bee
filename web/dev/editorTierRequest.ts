import { normaliseWord } from "../../src/cmudict.ts";
import { isTierVerdict, notAVerdict, type TierVerdict } from "../../src/tierOverride.ts";

export const MAX_TIER_BODY_BYTES = 512;

const WORD = /^[a-z]+$/;

export type TierWriteRequest =
  | { ok: true; word: string; verdict: TierVerdict; locked?: boolean }
  | { ok: false; error: string };

export function tierWriteRequest(body: string): TierWriteRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not a judgement." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not a judgement." };
  }

  const { word, verdict, locked } = parsed as {
    word?: unknown;
    verdict?: unknown;
    locked?: unknown;
  };
  if (typeof word !== "string" || !WORD.test(normaliseWord(word))) {
    return {
      ok: false,
      error: `"${String(word)}" is not a word. A judgement names one word, in letters.`,
    };
  }
  if (typeof verdict !== "string" || !isTierVerdict(verdict)) {
    return { ok: false, error: notAVerdict(String(verdict)) };
  }
  if (locked !== undefined && typeof locked !== "boolean") {
    return { ok: false, error: `"${String(locked)}" is not a lock. It is true or false.` };
  }

  return {
    ok: true,
    word: normaliseWord(word),
    verdict,
    ...(typeof locked === "boolean" ? { locked } : {}),
  };
}
