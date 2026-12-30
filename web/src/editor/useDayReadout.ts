/**
 * Fetches the day. A readout's three cases all arrive as a 200 for the view to
 * render; an error here is a request that produced no readout. The first request
 * carries no date, because the endpoint decides which day the screen opens on.
 */

import { useCallback, useEffect, useState } from "react";
import type { DayReadout } from "../../../scripts/editor/editorDay.ts";
import { EDITOR_DAY_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface DayReadoutState {
  readout: DayReadout | null;
  /** True until the first readout arrives, and again for every jump after it. */
  loading: boolean;
  /** A request that produced no readout. Never one of the readout's own cases. */
  error: string | null;
  /** Jump to a day. `null` asks the endpoint for the day it opens on. */
  goTo: (date: string | null) => void;
  /** Put a readout another request produced (Submit's rebuilt day) on screen, without a refetch. */
  show: (readout: DayReadout) => void;
}

export function useDayReadout(): DayReadoutState {
  const [date, setDate] = useState<string | null>(null);
  const [readout, setReadout] = useState<DayReadout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // A reply for a day no longer asked for must not land: a date can be
    // retyped faster than a day is built.
    let current = true;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const url = date === null ? EDITOR_DAY_PATH : `${EDITOR_DAY_PATH}?date=${date}`;
        const response = await fetch(url);
        const result = await readEndpointResponse<DayReadout>(response, "day");
        if (!current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setReadout(result.body);
      } catch (cause) {
        if (current) setError(endpointFailure(cause, "day", null));
      } finally {
        if (current) setLoading(false);
      }
    })();

    return () => {
      current = false;
    };
  }, [date]);

  const goTo = useCallback((next: string | null) => setDate(next), []);
  const show = useCallback((next: DayReadout) => setReadout(next), []);
  return { readout, loading, error, goTo, show };
}
