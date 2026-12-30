/**
 * Not keyed to the day, since most Candidates belong to none. A failure is quiet: the queue is
 * pulled from R2 by hand, and an unpulled queue must not break the day.
 */

import { useCallback, useEffect, useState } from "react";
import type { CandidateQueueReadout } from "../../../scripts/editor/editorCandidates.ts";
import { EDITOR_CANDIDATES_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface CandidateQueueState {
  queue: CandidateQueueReadout | null;
  error: string | null;
  loading: boolean;
  refresh: () => void;
}

export function useCandidateQueue(): CandidateQueueState {
  const [queue, setQueue] = useState<CandidateQueueReadout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);

  useEffect(() => {
    let current = true;
    setLoading(true);

    void (async () => {
      try {
        const response = await fetch(EDITOR_CANDIDATES_PATH);
        const result = await readEndpointResponse<CandidateQueueReadout>(response, "Candidate Queue");
        if (!current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setQueue(result.body);
      } catch (cause) {
        if (!current) return;
        setError(endpointFailure(cause, "Candidate Queue", null));
      } finally {
        if (current) setLoading(false);
      }
    })();

    return () => {
      current = false;
    };
  }, [asked]);

  return { queue, error, loading, refresh };
}
