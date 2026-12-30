/**
 * The Candidate Queue's data layer: one fetch of the whole readout, states
 * already resolved. Not keyed to the day, since most Candidates belong to none.
 * Refetched after the writes that can retire a Candidate (see EditorApp). A
 * failure is quiet: the queue is pulled from R2 by hand, and an unpulled queue
 * must not break the day.
 */

import { useCallback, useEffect, useState } from "react";
import type { CandidateQueueReadout } from "../../../scripts/editor/editorCandidates.ts";
import { EDITOR_CANDIDATES_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface CandidateQueueState {
  queue: CandidateQueueReadout | null;
  /** A request that produced no queue. The panel says so; nothing else stops. */
  error: string | null;
  loading: boolean;
  /** Ask again. Called after every write the tool makes. */
  refresh: () => void;
}

export function useCandidateQueue(): CandidateQueueState {
  const [queue, setQueue] = useState<CandidateQueueReadout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Bumped, not set, so two writes in a row produce two reads.
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);

  useEffect(() => {
    // The editor can make two writes inside one read, so a superseded reply must not land.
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
