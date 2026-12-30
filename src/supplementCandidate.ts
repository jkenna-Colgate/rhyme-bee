/**
 * The Candidate record: a word somebody says should have counted as an Answer,
 * with the context to rule on it later (ADR-0017). Nothing here adjudicates; the
 * verdict stays in the player's browser (ADR-0013). Every capture path writes this
 * one shape as JSON Lines, an Appeal in dev or deployed and an editor's add on
 * another Rhyme Key, so there is one queue to pull down. The queue is append-only.
 */

import type { AppealReport } from "./appeal.ts";
import { normaliseWord } from "./cmudict.ts";
import { hasOnlyFields, refuse, type Validated } from "./report.ts";
import { isAppealedVerdict, type AppealedVerdict } from "./verdict.ts";

export interface SupplementCandidate {
  /** A player's Submission on an Appeal, or an editor's add: the word being ruled on. */
  word: string;
  /** The Seed Word it was held against: what it must rhyme with. */
  seedWord: string;
  /** The Seed's pinned Rhyme Key: the target a corrected reading must reach. */
  seedRhymeKey: string;
  /** The verdict the engine gave, rejection or unscored outcome. Named `reason` so records already queued still read. */
  reason: AppealedVerdict;
  /** The respelled reading the engine used, for a `does-not-rhyme` rejection and a Bonus Word; null otherwise. */
  engineRespelling: string | null;
  /** When the Appeal was raised (ISO 8601). */
  timestamp: string;
}

/** Serialise one candidate to a single JSON Lines record (newline included). */
export function serialiseCandidate(candidate: SupplementCandidate): string {
  return JSON.stringify(candidate) + "\n";
}

/** A malformed line is dropped rather than thrown, so one corrupt record never blocks ruling on the rest. */
export function parseCandidates(text: string): SupplementCandidate[] {
  const out: SupplementCandidate[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (isCandidate(parsed)) out.push(parsed);
  }
  return out;
}

// --- Untrusted reports -------------------------------------------------------

/** The deployed endpoint's body cap: generous for six short fields, and cheap to refuse. */
export const MAX_REPORT_BYTES = 1024;

/** The fields a report may carry. Anything else is a refusal, not a shrug. */
const REPORT_FIELDS: ReadonlySet<string> = new Set(
  Object.keys({
    word: true,
    seedWord: true,
    seedRhymeKey: true,
    reason: true,
    engineRespelling: true,
  } satisfies Record<keyof AppealReport, true>),
);

/** The accepted Submission shape: the engine's own, letters only. */
const SUBMISSION_SHAPE = /^[a-z]+$/;
/** Space-separated ARPABET with the stress digits stripped, as `rhymeKeyOf` emits. */
const RHYME_KEY_SHAPE = /^[A-Z]+( [A-Z]+)*$/;
/** Hyphen-joined syllables of letters, as `respell` emits. */
const RESPELLING_SHAPE = /^[A-Za-z]+(-[A-Za-z]+)*$/;

export const MAX_WORD_LENGTH = 45;
export const MAX_RHYME_KEY_LENGTH = 60;
export const MAX_RESPELLING_LENGTH = 120;

/** A whole candidate or a refusal, never half a record. Shares its shape with `NoteReport` via `Validated`. */
export type CandidateReport = Validated<"candidate", SupplementCandidate>;

/**
 * The body is whatever a public endpoint was sent, so every field is checked and an
 * unrecognised field refuses the whole report rather than being trimmed. `reason`
 * is checked against the exhaustive outcome tables (ADR-0005), not a second list.
 * The timestamp is the caller's, never the sender's, so a client cannot scatter
 * records across the queue's order.
 */
export function candidateFromReport(body: unknown, timestamp: string): CandidateReport {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return refuse("A report must be a JSON object.");
  }
  const report = body as { [Field in keyof AppealReport]?: unknown };

  if (!hasOnlyFields(report, REPORT_FIELDS)) return refuse("Unrecognised field in report.");

  if (typeof report.word !== "string") return refuse("A word is required.");
  const word = normaliseWord(report.word);
  if (word.length > MAX_WORD_LENGTH) return refuse("That word is too long.");
  if (!SUBMISSION_SHAPE.test(word)) return refuse("A word is letters only.");

  if (typeof report.seedWord !== "string") return refuse("A Seed Word is required.");
  const seedWord = normaliseWord(report.seedWord);
  if (seedWord.length > MAX_WORD_LENGTH) return refuse("That Seed Word is too long.");
  if (!SUBMISSION_SHAPE.test(seedWord)) return refuse("A Seed Word is letters only.");

  if (typeof report.seedRhymeKey !== "string") return refuse("A Rhyme Key is required.");
  const seedRhymeKey = report.seedRhymeKey.trim();
  if (seedRhymeKey.length > MAX_RHYME_KEY_LENGTH) return refuse("That Rhyme Key is too long.");
  if (!RHYME_KEY_SHAPE.test(seedRhymeKey)) return refuse("That is not a Rhyme Key.");

  if (typeof report.reason !== "string" || !isAppealedVerdict(report.reason)) {
    return refuse("That is not a verdict a player can Appeal.");
  }
  const reason = report.reason;

  let engineRespelling: string | null = null;
  if (report.engineRespelling !== undefined && report.engineRespelling !== null) {
    if (typeof report.engineRespelling !== "string") return refuse("That is not a respelling.");
    const respelling = report.engineRespelling.trim();
    if (respelling.length > MAX_RESPELLING_LENGTH) return refuse("That respelling is too long.");
    if (!RESPELLING_SHAPE.test(respelling)) return refuse("That is not a respelling.");
    engineRespelling = respelling;
  }

  return {
    ok: true,
    candidate: { word, seedWord, seedRhymeKey, reason, engineRespelling, timestamp },
  };
}

// --- Object storage ----------------------------------------------------------

/** The object-storage prefix the pull-down lists. It predates the Appeal rename; keep it so stored records still pull down. */
export const CANDIDATE_KEY_PREFIX = "flags/";

/**
 * `flags/<timestamp>-<word>.json`, one object per Appeal: an appended file would
 * lose a report when two players race on a read-modify-write. The timestamp leads
 * so a listing is chronological, with `:` and `.` rewritten to `-` because the
 * pull-down writes these names on Windows. Two Appeals of one word in the same
 * millisecond overwrite with an identical record.
 */
export function candidateKey(candidate: SupplementCandidate): string {
  const stamp = candidate.timestamp.replace(/[:.]/g, "-");
  return `${CANDIDATE_KEY_PREFIX}${stamp}-${candidate.word}.json`;
}

function isCandidate(value: unknown): value is SupplementCandidate {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.word === "string" &&
    typeof c.seedWord === "string" &&
    typeof c.seedRhymeKey === "string" &&
    typeof c.reason === "string" &&
    typeof c.timestamp === "string"
  );
}
