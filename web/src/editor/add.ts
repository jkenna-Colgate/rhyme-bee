/** A queue carries its aim, so one typed against Monday cannot land on Tuesday's Rhyme Key. */

import { normaliseWord } from "../../../src/cmudict.ts";
import type { DayReadout } from "../../../scripts/editor/editorDay.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import type { ScheduledSeedWordCheck } from "../../../src/seedWord.ts";
import type { AddOutcome } from "../../../scripts/editor/addOutcome.ts";
import type { RebuildResult } from "../../../scripts/editor/rebuildResult.ts";

export type AddAim =
  | { kind: "day"; date: string }
  | { kind: "key"; rhymeKey: RhymeKey };

function sameAim(a: AddAim, b: AddAim): boolean {
  if (a.kind === "day") return b.kind === "day" && a.date === b.date;
  return b.kind === "key" && a.rhymeKey === b.rhymeKey;
}

/**
 * A guard on the entry field against a paste into the wrong box or a stuck key. Not a cost bound,
 * since a paste sends up to {@link MAX_SUBMITTED_WORDS} through the same agent time. The route
 * enforces only that cap, because it cannot tell a typed batch from a pasted one.
 */
export const MAX_QUEUED_WORDS = 50;

/**
 * A transport bound, past which a body is a mistake rather than a rhyme list. How long the batch
 * runs is the editor's to accept.
 */
export const MAX_SUBMITTED_WORDS = 2000;

/**
 * `AGENT_TIMEOUT_MS` in `scripts/editor/editorAdd.ts`, copied because importing it would pull
 * process spawning into the browser bundle.
 */
export const WORST_CASE_MS_PER_WORD = 60_000;

const WORD = /^[a-z]+$/;

/** The pasted list asks the same question, so it cannot nominate a word the queue would refuse. */
export function isWord(word: string): boolean {
  return WORD.test(word);
}

export type QueueResult = { ok: true; queue: string[] } | { ok: false; error: string };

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
 * `null` when a word aimed at `wanted` may join, else the sentence to show. One Submit carries one
 * target, so a mixed queue would write some words to a family nobody chose.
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
 * `null` when the queue may be submitted with `date` on screen, else the sentence to show. A day's
 * queue is held to its day because Submit answers with the day it wrote, which would replace the
 * one on screen.
 */
export function aimHeldFor(held: AddAim | null, date: string): string | null {
  if (held === null || held.kind === "key") return null;
  return aimClash(held, { kind: "day", date });
}

export interface AddSubmitRequest {
  /**
   * The day on screen: the aim when `rhymeKey` is absent, and the day the answer re-reads. `null`
   * only for a key-aimed batch raised before any day had loaded.
   */
  date: string | null;
  rhymeKey?: RhymeKey;
  words: string[];
  /**
   * Which of `words` came from the Candidate Queue, so their supplement rows say a player asked for
   * them.
   */
  appealed: string[];
}

/**
 * `readout` is null when the rebuild failed, because a day re-read from the old index would show
 * figures that look like the pass and are not.
 */
export interface AddSubmitResult {
  /** Null for a rebuild-only Submit. */
  outcome: AddOutcome | null;
  rebuilt: RebuildResult;
  readout: DayReadout | null;
  /** Null when it could not run, as on an index that predates the reading. */
  seedWords: ScheduledSeedWordCheck[] | null;
}
