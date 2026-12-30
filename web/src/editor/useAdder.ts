/**
 * Never post one word per request: the batch is judged against one evidence context, and splitting
 * it would make the typing order significant.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { DayReadout } from "../../../scripts/editor/editorDay.ts";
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

export type AddGesture = "typed" | "pasted";

export interface AddFailure {
  from: AddGesture;
  message: string;
}

export interface Adder {
  queue: readonly string[];
  typed: string;
  setTyped: (typed: string) => void;
  appealed: readonly string[];
  aim: AddAim | null;
  error: string | null;
  /**
   * Either gesture disables every button, since two would race over `data/supplement.csv` and
   * rebuild twice.
   */
  inFlight: AddGesture | null;
  elapsedMs: number;
  result: AddSubmitResult | null;
  submitError: AddFailure | null;
  queueWord: (typed: string, aim: AddAim, fromCandidate?: boolean) => void;
  unqueueWord: (word: string) => void;
  /**
   * `date` is the day showing, not the aim: an empty Submit is aimed at nothing and a key-aimed one
   * is aimed somewhere the screen is not.
   */
  submit: (date: string) => Promise<void>;
  /**
   * Leaves the typed queue alone, which is bound to its own aim, and sends no `appealed`: nobody
   * Appealed these words.
   */
  accept: (words: readonly string[], date: string) => Promise<void>;
}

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

  const day = useRef(onDay);
  day.current = onDay;

  // Mirrored in a ref because the callbacks below are stable across renders. Never read the queue
  // from a `setQueue` updater: with an update pending React defers it, and `submit` would post an
  // empty batch. Every write goes through `hold`.
  const standing = useRef<{
    queue: readonly string[];
    appealed: readonly string[];
    aim: AddAim | null;
  }>({ queue: [], appealed: [], aim: null });
  const hold = useCallback(
    (next: readonly string[], raised: readonly string[], at: AddAim | null): void => {
      // An empty queue is aimed at nothing, so a fresh one can start anywhere.
      const boundTo = next.length === 0 ? null : at;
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

  // The result reports what a batch did to one day. The queue is not cleared with it: `aim` binds
  // that.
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
      // The spelling `queueAdd` normalised to, which the endpoint uses.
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
   * `settled` runs only on an answer, never on a refusal or a broken connection, because it
   * discards work.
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
    const { queue: batch, appealed: raised, aim: boundTo } = standing.current;

    // An empty queue is posted: it is the rebuild-only Submit. The aim is checked again though the
    // button is disabled on a mismatch, as the last point a batch can be stopped from landing on
    // another day's key.
    const held = aimHeldFor(boundTo, date);
    if (held !== null) {
      setSubmitError({ from: "typed", message: held });
      return;
    }

    await post(
      "typed",
      {
        date,
        words: [...batch],
        appealed: [...raised],
        ...(boundTo?.kind === "key" ? { rhymeKey: boundTo.rhymeKey } : {}),
      },
      () => hold([], [], null),
      "The queue is kept",
    );
  }, [hold, post]);

  /** Nothing is emptied on the answer: the re-read takes landed words off the pile. */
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
