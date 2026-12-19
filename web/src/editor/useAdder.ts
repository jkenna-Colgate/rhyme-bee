/**
 * The add queue's state, around the pure rules in `add.ts`. Queueing touches no
 * server, so a queued word stays removable until Submit. Submit's fresh readout
 * goes straight to `onDay` rather than being held or refetched, so the screen
 * has one model of the day and no window showing it from before the pass.
 * `elapsedMs` ticks so a Submit spending minutes on agent waits looks running,
 * not hung. Never post one word per request: the batch is judged against one
 * evidence context, and splitting it would make the typing order significant.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { DayReadout } from "../../../scripts/editorDay.ts";
import { EDITOR_ADD_PATH } from "../endpoints.ts";
import {
  aimClash,
  aimHeldFor,
  queueAdd,
  unqueueAdd,
  type AddAim,
  type AddSubmitRequest,
  type AddSubmitResult,
} from "./add.ts";
import { readEndpointResponse } from "./fetchError.ts";

/** Which gesture a request came from: the typed queue, or the pasted list's main pile accepted whole. */
export type AddGesture = "typed" | "pasted";

/**
 * A request that produced no answer, and which panel is owed the sentence. The
 * gesture travels on the failure, since nothing is in flight once it is shown.
 */
export interface AddFailure {
  from: AddGesture;
  message: string;
}

export interface Adder {
  /** The words waiting, in the order they were typed. */
  queue: readonly string[];
  /** The word half-typed into the entry, held here because the day panel unmounts on another tab. */
  typed: string;
  setTyped: (typed: string) => void;
  /** Which words came from the Candidate Queue: their supplement lines say a player asked. */
  appealed: readonly string[];
  /** The standing queue's aim, or `null` when it is empty. */
  aim: AddAim | null;
  /** A word refused before it cost anything: a duplicate, a typo, a full queue. */
  error: string | null;
  /**
   * Which gesture is in flight, from the click until adds, rebuild and re-read
   * are done. Either disables every button, since two would race over
   * `data/supplement.dict` and rebuild twice; only its own panel draws progress.
   */
  inFlight: AddGesture | null;
  /** Milliseconds since the click, so a long Submit is visibly running. */
  elapsedMs: number;
  /** The last Submit's answer, kept on screen until the next one or a day change. */
  result: AddSubmitResult | null;
  /** A Submit that produced no answer at all, or one the endpoint refused. */
  submitError: AddFailure | null;
  /** Queue a word against an aim, which binds the queue to it. `fromCandidate` marks a Candidate's one-gesture add. */
  queueWord: (typed: string, aim: AddAim, fromCandidate?: boolean) => void;
  unqueueWord: (word: string) => void;
  /**
   * Run the queue against its own aim, rebuild, and re-read the day on screen.
   * The date is the day showing, not the aim: an empty Submit is aimed at
   * nothing and a key-aimed one is aimed somewhere the screen is not.
   */
  submit: (date: string) => Promise<void>;
  /**
   * Accept the pasted list's main pile, aimed at the day on screen, through the
   * same route and rebuild as `submit`. It leaves the typed queue alone, which
   * is bound to its own aim, and sends no `appealed`: nobody Appealed these words.
   */
  accept: (words: readonly string[], date: string) => Promise<void>;
}

/** How often the elapsed clock is redrawn while a Submit is in flight. */
const TICK_MS = 500;

export function useAdder(onDay: (readout: DayReadout) => void, date: string | null): Adder {
  const [queue, setQueue] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState("");
  const [appealed, setAppealed] = useState<readonly string[]>([]);
  const [aim, setAim] = useState<AddAim | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState<AddGesture | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<AddSubmitResult | null>(null);
  const [submitError, setSubmitError] = useState<AddFailure | null>(null);

  // Read through a ref so `submit` stays stable while the day changes.
  const day = useRef(onDay);
  day.current = onDay;

  // Mirrored in a ref because the callbacks below are stable across renders.
  // Never read the queue from a `setQueue` updater: with an update pending
  // React defers it, and `submit` would post an empty batch. Every write goes
  // through `hold`.
  const standing = useRef<{
    queue: readonly string[];
    appealed: readonly string[];
    aim: AddAim | null;
  }>({ queue: [], appealed: [], aim: null });
  const hold = useCallback(
    (next: readonly string[], raised: readonly string[], at: AddAim | null): void => {
      // An empty queue is aimed at nothing, so a fresh one can start anywhere.
      const boundTo = next.length === 0 ? null : at;
      // Narrowed on every write, so the list never outlives a removed word.
      const kept = raised.filter((word) => next.includes(word));
      standing.current = { queue: next, appealed: kept, aim: boundTo };
      setQueue(next);
      setAppealed(kept);
      setAim(boundTo);
    },
    [],
  );

  useEffect(() => {
    if (inFlight === null) return;
    const startedAt = Date.now();
    setElapsedMs(0);
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), TICK_MS);
    return () => clearInterval(timer);
  }, [inFlight]);

  // The Submitted section reports what a batch did to one day, so it is cleared
  // when the day changes. This `date` keys the display only; the queue's
  // binding is `aim`.
  useEffect(() => {
    setResult(null);
  }, [date]);

  const queueWord = useCallback(
    (typed: string, at: AddAim, fromCandidate = false) => {
      const clash = aimClash(standing.current.aim, at);
      if (clash !== null) return setError(clash);

      const asked = queueAdd(standing.current.queue, typed);
      if (!asked.ok) return setError(asked.error);
      setError(null);
      // Recorded under the spelling `queueAdd` normalised to, which the endpoint uses.
      const raised = asked.queue[asked.queue.length - 1]!;
      hold(
        asked.queue,
        fromCandidate ? [...standing.current.appealed, raised] : standing.current.appealed,
        at,
      );
    },
    [hold],
  );

  const unqueueWord = useCallback(
    (word: string) => {
      setError(null);
      hold(
        unqueueAdd(standing.current.queue, word),
        standing.current.appealed,
        standing.current.aim,
      );
    },
    [hold],
  );

  /**
   * Post one batch, for either gesture. `settled` runs only on an answer, never
   * on a refusal or a broken connection, because it discards work.
   */
  const post = useCallback(
    async (
      from: AddGesture,
      payload: AddSubmitRequest,
      settled: () => void,
      kept: string,
    ): Promise<void> => {
      setInFlight(from);
      setError(null);
      setSubmitError(null);
      try {
        const response = await fetch(EDITOR_ADD_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const outcome = await readEndpointResponse<AddSubmitResult>(response, "add");
        if (!outcome.ok) {
          setSubmitError({ from, message: outcome.error });
          return;
        }
        const answered = outcome.body;
        setResult(answered);
        settled();
        if (answered.readout !== null) day.current(answered.readout);
      } catch (cause) {
        // A broken connection may have written part of the batch, so this says
        // resending is safe rather than that nothing was written.
        setSubmitError({
          from,
          message:
            `${cause instanceof Error ? cause.message : "The add endpoint could not be reached."} ` +
            `— is the dev server still running? ${kept}, and sending it again is safe: ` +
            "a word that did get written comes back as one that already reads, and is left alone.",
        });
      } finally {
        setInFlight(null);
      }
    },
    [],
  );

  const submit = useCallback(async (date: string) => {
    // Read at the click, since this callback is stable across renders.
    const { queue: batch, appealed: raised, aim: boundTo } = standing.current;

    // An empty queue is posted: it is the rebuild-only Submit, and the endpoint
    // decides at request time whether anything is pending. The aim is checked
    // again though the button is disabled on a mismatch, as the last point a
    // batch can be stopped from landing on another day's key.
    const held = aimHeldFor(boundTo, date);
    if (held !== null) {
      setSubmitError({ from: "typed", message: held });
      return;
    }

    // The key travels only when the queue has one, which makes it the aim.
    await post(
      "typed",
      {
        date,
        words: [...batch],
        appealed: [...raised],
        ...(boundTo?.kind === "key" ? { rhymeKey: boundTo.rhymeKey } : {}),
      },
      // Emptied only on an answer: a refused Submit keeps words still missing.
      () => hold([], [], null),
      "The queue is kept",
    );
  }, [hold, post]);

  /**
   * The pasted pile, accepted whole. Nothing is emptied on the answer: the
   * re-read takes landed words off the pile. An empty batch sends nothing,
   * since there is no rebuild-only accept.
   */
  const accept = useCallback(
    async (words: readonly string[], date: string) => {
      if (words.length === 0) return;
      await post(
        "pasted",
        { date, words: [...words], appealed: [] },
        () => {},
        "The paste is kept",
      );
    },
    [post],
  );

  return {
    queue,
    typed,
    setTyped,
    appealed,
    aim,
    error,
    inFlight,
    elapsedMs,
    result,
    submitError,
    queueWord,
    unqueueWord,
    submit,
    accept,
  };
}
