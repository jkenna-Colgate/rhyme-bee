/**
 * Holds no copy of the standing rulings, since the queue read derives `declined` server-side. The
 * Candidate leaves the screen when `EditorApp` re-reads the queue on `recorded`.
 */

import { useCallback, useEffect, useState } from "react";
import type { Decline } from "../../../src/declines.ts";
import { EDITOR_DECLINE_PATH } from "../endpoints.ts";
import type { DeclineWriteResult } from "./decline.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface Decliner {
  writing: string | null;
  error: string | null;
  recorded: Decline | null;
  decline: (word: string, rhymeKey: string) => Promise<void>;
}

export function useDecliner(date: string | null): Decliner {
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<Decline | null>(null);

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
