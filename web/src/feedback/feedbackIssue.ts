/**
 * The pure core of the feedback button: what a note may be, and how it becomes
 * a GitHub issue's title and body. The dev plugin and the deployed Worker both
 * file from here, so they refuse the same notes.
 */

import { hasOnlyFields, refuse, type Validated } from "../../../src/report.ts";

/** The live game context stamped onto a feedback issue, read at submit time. */
export interface FeedbackContext {
  seedWord: string;
  score: number;
  rank: string;
  foundAnswers: number;
  totalAnswers: number;
  foundBonus: number;
  url: string;
  timestamp: string;
}

const TITLE_MAX = 72;

/** A fallback title from the note's first line, so an issue is filed even when title generation fails. */
export function deriveTitle(text: string): string {
  const firstLine =
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  const collapsed = firstLine.replace(/\s+/g, " ").trim();
  if (collapsed === "") return "Feedback";
  if (collapsed.length <= TITLE_MAX) return collapsed;
  return collapsed.slice(0, TITLE_MAX - 1).trimEnd() + "…";
}

/** The issue body: the note, then the session context stamped on when available. */
export function buildIssueBody(text: string, context: FeedbackContext | null): string {
  const feedback = text.trim();
  if (context === null) return feedback;
  return [
    feedback,
    "",
    "## Context",
    "",
    `- **Seed Word:** ${context.seedWord}`,
    `- **Score:** ${context.score}`,
    `- **Rank:** ${context.rank}`,
    `- **Answers:** ${context.foundAnswers}/${context.totalAnswers}`,
    `- **Bonus Words:** ${context.foundBonus}`,
    `- **URL:** ${context.url}`,
    `- **When:** ${context.timestamp}`,
  ].join("\n");
}

/** The generated title's first line, unquoted. May be "", which `resolveTitle` treats as none. */
export function cleanGeneratedTitle(raw: string): string {
  const firstLine =
    raw
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return firstLine.replace(/^["'`]+|["'`]+$/g, "").trim();
}

/** The generated title, or `deriveTitle` on any failure, so filing never depends on the LLM. */
export async function resolveTitle(
  text: string,
  generate: () => Promise<string | null>,
): Promise<string> {
  try {
    const generated = (await generate())?.trim();
    if (generated) return generated;
  } catch {
    // A title is a nicety, never a gate.
  }
  return deriveTitle(text);
}

// --- Untrusted notes ---------------------------------------------------------

/** The largest note body the deployed endpoint reads, in bytes. */
export const MAX_NOTE_BYTES = 8192;

/** The fields a note may carry. Anything else is a refusal, not a shrug. */
const NOTE_FIELDS = new Set(["text", "context"]);

/** `FeedbackContext`'s single-line strings, and its counts. Exactly its fields. */
const CONTEXT_STRINGS = ["seedWord", "rank", "url", "timestamp"] as const;
const CONTEXT_COUNTS = ["score", "foundAnswers", "totalAnswers", "foundBonus"] as const;
const CONTEXT_FIELDS = new Set<string>([...CONTEXT_STRINGS, ...CONTEXT_COUNTS]);

export const MAX_TEXT_LENGTH = 4000;
/** `failureMessage` matches this exact string to tell a player to shorten the note. */
export const NOTE_TOO_LONG = "That note is too long.";
const MAX_CONTEXT_STRING_LENGTH = 300;
const MAX_COUNT = 1_000_000;

/** No newline and no other control character — every context field is one line. */
const SINGLE_LINE = /^[^\p{Cc}]*$/u;

/** A note as the endpoint will file it: the player's prose, and their context. */
export interface FeedbackNote {
  text: string;
  context: FeedbackContext | null;
}

/** A whole note or a refusal, never half a note. */
export type NoteReport = Validated<"note", FeedbackNote>;

/**
 * Coerce an untrusted request body into a note, or refuse it. The prose is only
 * capped: it goes into an issue body, not a command line. Each context field is
 * held to its type, length and single line, and an unknown field refuses the
 * whole note, since the game would never send one. No context at all is fine.
 */
export function noteFromReport(body: unknown): NoteReport {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return refuse("A note must be a JSON object.");
  }
  const report = body as Record<string, unknown>;

  if (!hasOnlyFields(report, NOTE_FIELDS)) return refuse("Unrecognised field in note.");

  if (typeof report.text !== "string") return refuse("Note text is required.");
  const text = report.text.trim();
  if (text === "") return refuse("Note text is required.");
  if (text.length > MAX_TEXT_LENGTH) return refuse(NOTE_TOO_LONG);

  if (report.context === undefined || report.context === null) {
    return { ok: true, note: { text, context: null } };
  }

  const context = contextFromReport(report.context);
  if (context === null) return refuse("That is not a session context.");
  return { ok: true, note: { text, context } };
}

function contextFromReport(value: unknown): FeedbackContext | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;

  if (!hasOnlyFields(raw, CONTEXT_FIELDS)) return null;

  const seedWord = line(raw.seedWord);
  const rank = line(raw.rank);
  const url = line(raw.url);
  const timestamp = line(raw.timestamp);
  const score = count(raw.score);
  const foundAnswers = count(raw.foundAnswers);
  const totalAnswers = count(raw.totalAnswers);
  const foundBonus = count(raw.foundBonus);

  if (
    seedWord === null ||
    rank === null ||
    url === null ||
    timestamp === null ||
    score === null ||
    foundAnswers === null ||
    totalAnswers === null ||
    foundBonus === null
  ) {
    return null;
  }

  return { seedWord, score, rank, foundAnswers, totalAnswers, foundBonus, url, timestamp };
}

function line(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length > MAX_CONTEXT_STRING_LENGTH) return null;
  if (!SINGLE_LINE.test(value)) return null;
  return value;
}

function count(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 0 || value > MAX_COUNT) return null;
  return value;
}

// --- What the panel says when a note does not go -----------------------------

/**
 * `status` is `null` when no reply arrived. The message is written here, not
 * taken from the reply: only a long note or a rate limit is the player's to act on.
 */
export function failureMessage(status: number | null, error?: unknown): string {
  if (status === 429) return "Too many notes just now. Wait a minute and send this one again.";
  // 413 is the Worker's byte cap, which a note under MAX_TEXT_LENGTH can still
  // exceed when it is mostly emoji or other multi-byte text.
  if (status === 413 || (status === 400 && error === NOTE_TOO_LONG)) {
    return "That note is too long. Shorten it and send it again.";
  }
  return "Sorry, your note didn't send. It's still here, so try again in a little while.";
}
