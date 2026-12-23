/**
 * The Decline gesture's data layer: the one call that adds a ruling to
 * `data/declines.txt`. It holds no copy of the standing rulings, since the queue
 * read derives `declined` server-side, and the route has no `GET`. Nothing is
 * off the screen that is not on disk: the Candidate leaves when `EditorApp`
 * re-reads the queue on `recorded`. A failed write is quiet, unlike a failed
 * demotion, because it changes nothing but leaving the Candidate queued.
 */

import { useCallback, useEffect, useState } from "react";
import type { Decline } from "../../../src/declines.ts";
import { EDITOR_DECLINE_PATH } from "../endpoints.ts";
import type { DeclineWriteResult } from "./decline.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface Decliner {
  /** A ruling in flight, so the word clicked can say it is being written. */
  writing: string | null;
  /** A request that produced no answer, or a write the file refused. */
  error: string | null;
  /** The last ruling recorded, kept on screen until the next one or a day change. */
  recorded: Decline | null;
  /** Decline a Candidate. Resolves once the file has it. */
  decline: (word: string, rhymeKey: string) => Promise<void>;
}

export function useDecliner(date: string | null): Decliner {
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<Decline | null>(null);

  // Keyed on the day so the "just declined" banner does not follow the editor to another day.
  useEffect(() => {
    setRecorded(null);
  }, [date]);

  const decline = useCallback(async (word: string, rhymeKey: string) => {
    setWriting(word);
    setError(null);
    try {
      const response = await fetch(EDITOR_DECLINE_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ word, rhymeKey }),
      });
      const outcome = await readEndpointResponse<DeclineWriteResult>(response, "Decline");
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }
      setRecorded(outcome.body.appended);
    } catch (cause) {
      setError(endpointFailure(cause, "Decline"));
    } finally {
      setWriting(null);
    }
  }, []);

  return { writing, error, recorded, decline };
}
