/**
 * A Session Record (ADR-0019): the stored snapshot as `sessionSnapshot.ts` writes
 * it, plus `id`, random per Session so a resend replaces its earlier copy, and
 * `indexHash`, sent only for the sender's own today, since nothing recorded which
 * index judged a past date. Nothing in it says who played. The Worker bundles
 * this module, so it imports nothing heavy.
 */

import { hasOnlyFields, refuse, type Validated } from "./report.ts";
import { isCalendarDate } from "./schedule.ts";

export interface SessionRecord {
  /** 32 lower-case hex digits, random per Session. */
  id: string;
  /** The Daily Puzzle's date, `YYYY-MM-DD`, in the player's own calendar. */
  date: string;
  seed: { word: string; rhymeKey: string };
  /** Every Submission as typed, in order, accepted or rejected. */
  submissions: string[];
  /** Whether the Reveal was taken. */
  ended: boolean;
  /** The sending build's Rhyme Index hash, present only on a record for that day. */
  indexHash?: string;
}

/** Generous: a keen player trying everything still lands far short of it. */
export const MAX_SUBMISSIONS = 500;

/** `MAX_SUBMISSIONS` of the longest words with room for the JSON, and under the 64 KiB a page-hiding request may carry. */
export const MAX_RECORD_BYTES = 32 * 1024;

const MAX_WORD_LENGTH = 45;
const MAX_RHYME_KEY_LENGTH = 60;

/** A Session's random id: 32 lower-case hex digits. */
export const SESSION_ID_SHAPE = /^[0-9a-f]{32}$/;
const INDEX_HASH_SHAPE = /^[0-9a-f]{8,64}$/;
/** The Seed Word as the engine pins one: letters only. */
const SEED_SHAPE = /^[a-z]+$/;
/** Space-separated ARPABET with the stress digits stripped, as `rhymeKeyOf` emits. */
const RHYME_KEY_SHAPE = /^[A-Z]+( [A-Z]+)*$/;
/**
 * Looser than the engine's `[a-z]+`: a Submission is kept as typed, malformed ones
 * included (`Don't`). It shuts out the stray paste ADR-0019 names: a digit, a
 * slash, a line break, a sentence's punctuation, or great length.
 */
const SUBMISSION_SHAPE = /^[\p{L}'’-]+( [\p{L}'’-]+)*$/u;

const RECORD_FIELDS = new Set(["id", "date", "seed", "submissions", "ended", "indexHash"]);
const SEED_FIELDS = new Set(["word", "rhymeKey"]);

export type SessionRecordReport = Validated<"record", SessionRecord>;

/**
 * Every field is checked, the date and id strictly because both go into the
 * object key. An unrecognised field refuses the whole record, which also keeps an
 * identifier from riding in.
 */
export function recordFromBody(body: unknown): SessionRecordReport {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return refuse("A Session Record must be a JSON object.");
  }
  const report = body as Record<string, unknown>;
  if (!hasOnlyFields(report, RECORD_FIELDS)) return refuse("Unrecognised field in record.");

  if (typeof report.id !== "string" || !SESSION_ID_SHAPE.test(report.id)) {
    return refuse("That is not a Session id.");
  }
  if (typeof report.date !== "string" || !isCalendarDate(report.date)) {
    return refuse("That is not a date.");
  }

  const seed = report.seed;
  if (typeof seed !== "object" || seed === null || Array.isArray(seed)) {
    return refuse("A Seed Word is required.");
  }
  const seedFields = seed as Record<string, unknown>;
  if (!hasOnlyFields(seedFields, SEED_FIELDS)) return refuse("Unrecognised field in Seed.");
  const { word, rhymeKey } = seedFields;
  if (typeof word !== "string" || word.length > MAX_WORD_LENGTH || !SEED_SHAPE.test(word)) {
    return refuse("That is not a Seed Word.");
  }
  if (
    typeof rhymeKey !== "string" ||
    rhymeKey.length > MAX_RHYME_KEY_LENGTH ||
    !RHYME_KEY_SHAPE.test(rhymeKey)
  ) {
    return refuse("That is not a Rhyme Key.");
  }

  if (!Array.isArray(report.submissions)) return refuse("Submissions must be a list.");
  if (report.submissions.length > MAX_SUBMISSIONS) return refuse("Too many Submissions.");
  for (const submission of report.submissions) {
    if (
      typeof submission !== "string" ||
      submission.length > MAX_WORD_LENGTH ||
      !SUBMISSION_SHAPE.test(submission)
    ) {
      return refuse("A Submission is not word-shaped.");
    }
  }

  if (typeof report.ended !== "boolean") return refuse("Whether it ended is required.");

  const record: SessionRecord = {
    id: report.id,
    date: report.date,
    seed: { word, rhymeKey },
    submissions: [...(report.submissions as string[])],
    ended: report.ended,
  };

  if (report.indexHash !== undefined) {
    if (typeof report.indexHash !== "string" || !INDEX_HASH_SHAPE.test(report.indexHash)) {
      return refuse("That is not an index hash.");
    }
    record.indexHash = report.indexHash;
  }

  return { ok: true, record };
}

/** The stored form of a record: its JSON, one object per bucket entry. */
export function serialiseSessionRecord(record: SessionRecord): string {
  return JSON.stringify(record);
}

/** The route's own validation, so a record the pull reads is one the route would have kept. */
export function parseSessionRecord(text: string): SessionRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const result = recordFromBody(value);
  return result.ok ? result.record : null;
}

/** Its own prefix in the Appeals' bucket, so neither pull meets the other's objects. */
export const SESSION_RECORD_KEY_PREFIX = "sessions/";

/** `sessions/<date>/<id>.json`: a resend overwrites its copy, and a listing reads in date order. */
export function sessionRecordKey(record: Pick<SessionRecord, "date" | "id">): string {
  return `${SESSION_RECORD_KEY_PREFIX}${record.date}/${record.id}.json`;
}
