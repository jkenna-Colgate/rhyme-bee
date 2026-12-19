/**
 * The add queue: words the Editor's Pass turned up as missing, held in the
 * browser so a mistyped word costs nothing until Submit. A queue carries its
 * aim, so one typed against Monday cannot land on Tuesday's Rhyme Key. A day
 * aim travels as a date and the endpoint resolves the key, so a screen that has
 * drifted from the schedule cannot aim an add with a key of its own.
 */

import { normaliseWord } from "../../../src/cmudict.ts";
import type { DayReadout } from "../../../scripts/editorDay.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import type { ScheduledSeedWordCheck } from "../../../src/seedWord.ts";
import type { AddOutcome } from "./addOutcome.ts";

/** A scheduled day or a Rhyme Key named outright, as a union so a queue cannot be aimed at both or neither. */
export type AddAim =
  | { kind: "day"; date: string }
  | { kind: "key"; rhymeKey: RhymeKey };

/** Whether two aims name the same target, which is what lets one queue hold both words. */
function sameAim(a: AddAim, b: AddAim): boolean {
  if (a.kind === "day") return b.kind === "day" && a.date === b.date;
  return b.kind === "key" && a.rhymeKey === b.rhymeKey;
}

/**
 * How many words the editor may type into one queue: a guard on the entry field
 * against a paste into the wrong box or a stuck key. Not a cost bound, since a
 * paste sends up to {@link MAX_SUBMITTED_WORDS} through the same agent time. The
 * route enforces only that cap, because it cannot tell a typed batch from a
 * pasted one and must not be told.
 */
export const MAX_QUEUED_WORDS = 50;

/**
 * How many words one Submit may carry: a transport bound, past which a body is
 * a mistake rather than a rhyme list, and the one `MAX_ADD_BODY_BYTES` is
 * derived from. How long the batch runs is the editor's to accept.
 */
export const MAX_SUBMITTED_WORDS = 2000;

/**
 * The per-word agent bound in `scripts/editorAdd.ts`, copied because importing
 * it would pull process spawning into the browser bundle. It only sizes a
 * sentence about how long a Submit might take.
 */
export const WORST_CASE_MS_PER_WORD = 60_000;

const WORD = /^[a-z]+$/;

/**
 * Whether a spelling has the shape of a word: lower-case letters, as
 * `data/words.txt` holds them. The pasted list asks the same question, so it
 * cannot nominate a word the queue would refuse.
 */
export function isWord(word: string): boolean {
  return WORD.test(word);
}

export type QueueResult = { ok: true; queue: string[] } | { ok: false; error: string };

/**
 * Add a typed word to the queue, normalised as the demotion parser and route
 * normalise. A duplicate is refused: it would append the same line to
 * `data/supplement.dict` twice.
 */
export function queueAdd(queue: readonly string[], typed: string): QueueResult {
  const word = normaliseWord(typed);
  if (word === "") return { ok: false, error: "Type a word to add." };
  if (!isWord(word)) {
    return { ok: false, error: `“${typed.trim()}” is not a word. An add names one word, in letters.` };
  }
  if (queue.includes(word)) return { ok: false, error: `${word} is already queued.` };
  if (queue.length >= MAX_QUEUED_WORDS) {
    return {
      ok: false,
      error:
        `That is ${MAX_QUEUED_WORDS} words already, which is as many as one Submit carries. ` +
        "Submit these, then queue the rest.",
    };
  }
  return { ok: true, queue: [...queue, word] };
}

export function unqueueAdd(queue: readonly string[], word: string): string[] {
  return queue.filter((queued) => queued !== word);
}

/**
 * Whether a word aimed at `wanted` may join a queue aimed at `held`: `null` when
 * it may, else the sentence to show. One Submit carries one target, so a mixed
 * queue would write some words to a family nobody chose. The queue is kept
 * rather than cleared, because a pass routinely glances at the next day.
 */
export function aimClash(held: AddAim | null, wanted: AddAim): string | null {
  if (held === null || sameAim(held, wanted)) return null;
  if (held.kind === "day") {
    return (
      `These words were typed against ${held.date}, and an add is aimed at the day's own Rhyme Key. ` +
      `Go back to ${held.date} to submit them, or take them out of the queue to start one for this day.`
    );
  }
  return (
    `These words were raised from the Candidate Queue and are aimed at ${held.rhymeKey}. ` +
    "Submit them, or take them out of the queue, before starting one for this day."
  );
}

/**
 * Whether a queue may be submitted while `date` is on screen: `null` when it
 * may, else the sentence to show. A day-aimed queue is held to its day because
 * Submit answers with the day it wrote, which would replace the one on screen.
 * A key-aimed queue is held by nothing, since most Candidates belong to no day.
 */
export function aimHeldFor(held: AddAim | null, date: string): string | null {
  if (held === null || held.kind === "key") return null;
  return aimClash(held, { kind: "day", date });
}

/** What one Submit asks for: its aim and its words. */
export interface AddSubmitRequest {
  /**
   * The day on screen: the aim when `rhymeKey` is absent, resolved to a key by
   * the endpoint, and the day the answer re-reads. `null` only for a key-aimed
   * batch raised before any day had loaded.
   */
  date: string | null;
  /** The Rhyme Key a Candidate supplied, aimed at directly. Absent for an ordinary add, aimed by its day. */
  rhymeKey?: RhymeKey;
  words: string[];
  /** Which of `words` came from the Candidate Queue, so their supplement lines say a player asked for them. */
  appealed: string[];
}

/**
 * Whether Submit's rebuild ran. A failure is not the adds': their readings are
 * already in `data/supplement.dict`, and the editor should rebuild, not retype.
 */
export type RebuildResult = { ok: true } | { ok: false; error: string };

/**
 * What the endpoint answers a Submit with. `readout` is null when the rebuild
 * failed, because a day re-read from the old index would show figures that look
 * like the pass and are not, and null for a key-aimed batch with no date.
 */
export interface AddSubmitResult {
  /** Null for a rebuild-only Submit, so it is not shown as a batch of nothing. */
  outcome: AddOutcome | null;
  rebuilt: RebuildResult;
  readout: DayReadout | null;
  /**
   * The Seed Word test on each scheduled day whose Seed Word got a reading, run
   * on the rebuilt index. Null when it could not run: the old index predates
   * the reading.
   */
  seedWords: ScheduledSeedWordCheck[] | null;
}
