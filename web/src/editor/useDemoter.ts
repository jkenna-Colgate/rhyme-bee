/**
 * The demote gesture's data layer: what `data/demotions.txt` says now, and the
 * one call that adds to it. No local edit buffer: the state is replaced with the
 * file's refreshed copy, so a failed write cannot leave the editor believing a
 * name is gone that is still served. Fetched once, since wordhood belongs to no
 * date. A failed write is loud, because it leaves a name in tomorrow's Puzzle.
 */

import { useCallback, useEffect, useState } from "react";
import type { Demotion, DemotionReason } from "../../../src/demotions.ts";
import { EDITOR_DEMOTION_PATH } from "../endpoints.ts";
import type { DemotionState, DemotionWriteResult } from "./demote.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface Demoter {
  state: DemotionState | null;
  /** A demotion in flight, so the word clicked can say it is being written. */
  writing: string | null;
  /** A request that produced no state, or a write the file refused. */
  error: string | null;
  /** True when `error` is the 409 for a word already demoted, whose sentence the banner must not contradict. */
  alreadyDemoted: boolean;
  /** The last demotion recorded, kept on screen until the next one or a day change. */
  recorded: Demotion | null;
  /** Demote a word. Resolves once the file has it and the state is refreshed. */
  demote: (word: string, reason: DemotionReason) => Promise<void>;
}

export function useDemoter(date: string | null): Demoter {
  const [state, setState] = useState<DemotionState | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alreadyDemoted, setAlreadyDemoted] = useState(false);
  const [recorded, setRecorded] = useState<Demotion | null>(null);

  useEffect(() => {
    let current = true;

    void (async () => {
      try {
        const response = await fetch(EDITOR_DEMOTION_PATH);
        const result = await readEndpointResponse<DemotionState>(response, "demotion");
        if (!current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setState(result.body);
      } catch (cause) {
        if (current) setError(endpointFailure(cause, "demotion"));
      }
    })();

    return () => {
      current = false;
    };
  }, []);

  // Apart from the fetch and keyed on the day: the standing list must not be
  // re-read per day, but the "just demoted" banner must not follow the editor.
  useEffect(() => {
    setAlreadyDemoted(false);
    setRecorded(null);
  }, [date]);

  const demote = useCallback(async (word: string, chosen: DemotionReason) => {
    setWriting(word);
    setError(null);
    setAlreadyDemoted(false);
    try {
      const response = await fetch(EDITOR_DEMOTION_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word, reason: chosen }),
      });
      const outcome = await readEndpointResponse<DemotionWriteResult>(response, "demotion");
      if (!outcome.ok) {
        setError(outcome.error);
        setAlreadyDemoted(response.status === 409);
        return;
      }
      const result = outcome.body;
      setRecorded(result.appended);
      setState(result.state);
    } catch (cause) {
      setError(endpointFailure(cause, "demotion"));
    } finally {
      setWriting(null);
    }
  }, []);

  return { state, writing, error, alreadyDemoted, recorded, demote };
}
