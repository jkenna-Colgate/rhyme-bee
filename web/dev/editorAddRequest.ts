/**
 * Parses an add Submit without the transport, so it can be tested without a dev
 * server. A batch names its target by date or, when raised from the Candidate
 * Queue, by Rhyme Key. For a date, the endpoint resolves the key from
 * `data/schedule.json` rather than taking the browser's copy, so a screen that
 * has drifted from the schedule cannot aim words at the wrong family.
 */

import { normaliseWord } from "../../src/cmudict.ts";
import { isRhymeKeyShape } from "../../src/declines.ts";
import { MAX_SUBMITTED_WORDS, type AddSubmitRequest } from "../src/editor/add.ts";

/** ISO `YYYY-MM-DD`, the spelling the schedule artifact uses. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const WORD = /^[a-z]+$/;

/** Covers a 42-letter word with its quotes and comma; the longest in `data/words.txt` is 29. */
const BYTES_PER_WORD = 45;

/** The field names, date, Rhyme Key, brackets and braces: under 70 bytes, rounded up. */
const ENVELOPE_BYTES = 128;

/**
 * Doubled because `appealed` can name every word a second time. The byte cap is
 * the cheap guard; the word count is the real bound.
 */
export const MAX_ADD_BODY_BYTES = 2 * BYTES_PER_WORD * MAX_SUBMITTED_WORDS + ENVELOPE_BYTES;

/** The accepted arm is `AddSubmitRequest` itself, so the parser and the browser share one shape. */
export type AddWriteRequest = ({ ok: true } & AddSubmitRequest) | { ok: false; error: string };

/**
 * An empty batch is allowed here and decided by the endpoint, which can ask
 * whether the index is stale; this module reads no files. Duplicates are refused
 * rather than collapsed, since a readout shorter than the batch reads as a lost word.
 */
export function addWriteRequest(body: string): AddWriteRequest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, error: "That request body is not a batch of adds." };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, error: "That request body is not a batch of adds." };
  }

  const { date, words, rhymeKey } = parsed as {
    date?: unknown;
    words?: unknown;
    rhymeKey?: unknown;
  };
  // The key first, because whether a date is required at all depends on it.
  let aimedAt: string | undefined;
  if (rhymeKey !== undefined) {
    if (typeof rhymeKey !== "string" || !isRhymeKeyShape(rhymeKey.trim())) {
      return {
        ok: false,
        error:
          `"${String(rhymeKey)}" is not a Rhyme Key. An add raised from a Candidate is aimed at ` +
          "the key the Appeal was recorded against.",
      };
    }
    aimedAt = rhymeKey.trim();
  }
  // A date is `null` only for a batch that names a key, which has no day to re-read.
  if (date !== null && (typeof date !== "string" || !ISO_DATE.test(date))) {
    return {
      ok: false,
      error: `"${String(date)}" is not a date. An add is aimed at a day, written YYYY-MM-DD.`,
    };
  }
  if (date === null && aimedAt === undefined) {
    return {
      ok: false,
      error:
        "An add names a day or a Rhyme Key to aim at, and this names neither. " +
        "A batch with no target has no family to be written against.",
    };
  }
  if (!Array.isArray(words) || words.some((word) => typeof word !== "string")) {
    return { ok: false, error: "An add names words. Expected a list of them." };
  }
  if (words.length > MAX_SUBMITTED_WORDS) {
    return {
      ok: false,
      error:
        `That is ${words.length} words, and one Submit carries ${MAX_SUBMITTED_WORDS}. ` +
        "A batch that size is not a rhyme list any more — narrow what you selected and paste it again.",
    };
  }

  const normalised = (words as string[]).map(normaliseWord);
  const malformed = normalised.find((word) => !WORD.test(word));
  if (malformed !== undefined) {
    return {
      ok: false,
      error: `"${malformed}" is not a word. An add names words, in letters.`,
    };
  }
  if (new Set(normalised).size !== normalised.length) {
    return { ok: false, error: "That batch names the same word twice." };
  }

  const { appealed, error } = appealedIn(parsed, normalised);
  if (error !== null) return { ok: false, error };

  return {
    ok: true,
    date,
    words: normalised,
    appealed,
    ...(aimedAt === undefined ? {} : { rhymeKey: aimedAt }),
  };
}

/**
 * The words a player asked for; absent is `[]`. A word named here and not in the
 * batch is refused, since dropping it would leave a reading with no note and no
 * sign the note was meant to be there.
 */
function appealedIn(
  parsed: unknown,
  words: readonly string[],
): { appealed: string[]; error: string | null } {
  const raw = (parsed as { appealed?: unknown }).appealed;
  if (raw === undefined) return { appealed: [], error: null };
  if (!Array.isArray(raw) || raw.some((word) => typeof word !== "string")) {
    return {
      appealed: [],
      error: "The Candidates in an add are named as a list of words, or not at all.",
    };
  }

  const appealed = (raw as string[]).map(normaliseWord);
  const stray = appealed.find((word) => !words.includes(word));
  if (stray !== undefined) {
    return {
      appealed: [],
      error: `"${stray}" is named as raised from a Candidate but is not in the batch.`,
    };
  }
  if (new Set(appealed).size !== appealed.length) {
    return { appealed: [], error: "That batch names the same Candidate twice." };
  }
  return { appealed, error: null };
}
