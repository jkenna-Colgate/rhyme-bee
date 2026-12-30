/**
 * No local edit buffer: the state is replaced with the file's refreshed copy, so a failed write
 * cannot leave the editor believing a name is gone that is still served.
 */

import { useCallback, useEffect, useState } from "react";
import type { Demotion, DemotionReason } from "../../../src/demotions.ts";
import { EDITOR_DEMOTION_PATH } from "../endpoints.ts";
import type { DemotionState, DemotionWriteResult } from "./demote.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface Demoter {
  state: DemotionState | null;
  writing: string | null;
  error: string | null;
  alreadyDemoted: boolean;
  recorded: Demotion | null;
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

  // Apart from the fetch: the standing list belongs to no date, but the "just demoted" banner must
  // not follow the editor to another day.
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
