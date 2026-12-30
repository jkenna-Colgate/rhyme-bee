import { normaliseWord } from "../../src/cmudict.ts";
import { isRhymeKeyShape } from "../../src/declines.ts";
import type { RhymeKey } from "../../src/phonology.ts";

export const MAX_DECLINE_BODY_BYTES = 512;

/**
 * `parseDeclines` drops a line it cannot read, silently, so the word is checked before it is
 * written.
 */
const WORD = /^[a-z]+$/;

export type DeclineWriteRequest =
  | { ok: true; word: string; rhymeKey: RhymeKey }
  | { ok: false; error: string };

export function declineWriteRequest(body: string): DeclineWriteRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not a Decline." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not a Decline." };
  }

  const { word, rhymeKey } = parsed as { word?: unknown; rhymeKey?: unknown };
  if (typeof word !== "string" || !WORD.test(normaliseWord(word))) {
    return {
      ok: false,
      error: `"${String(word)}" is not a word. A Decline names one word, in letters.`,
    };
  }
  if (typeof rhymeKey !== "string" || !isRhymeKeyShape(rhymeKey.trim())) {
    return {
      ok: false,
      error:
        `"${String(rhymeKey)}" is not a Rhyme Key. A Decline is recorded against the word and ` +
        "the key together, so that declining a word for one target does not hide it when it is " +
        "Appealed against another.",
    };
  }

  return { ok: true, word: normaliseWord(word), rhymeKey: rhymeKey.trim() };
}
