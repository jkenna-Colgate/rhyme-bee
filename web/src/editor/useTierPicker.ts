/**
 * No local edit buffer: the state is replaced with the file's refreshed copy, so nothing is on
 * screen that is not on disk (ADR-0015).
 */

import { useCallback, useEffect, useState } from "react";
import type { TierVerdict } from "../../../src/tierOverride.ts";
import { EDITOR_TIER_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";
import type { TierPickerState, TierWriteResult } from "./retier.ts";

export interface TierPicker {
  state: TierPickerState | null;
  writing: string | null;
  error: string | null;
  recorded: TierWriteResult | null;
  /** Without `locked`, the word keeps the lock it has. */
  judge: (word: string, verdict: TierVerdict, locked?: boolean) => Promise<void>;
}

export function useTierPicker(date: string | null): TierPicker {
  const [state, setState] = useState<TierPickerState | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<TierWriteResult | null>(null);

  useEffect(() => {
    if (date === null) return;
    let current = true;
    setRecorded(null);

    void (async () => {
      try {
        const response = await fetch(`${EDITOR_TIER_PATH}?date=${date}`);
        const result = await readEndpointResponse<TierPickerState>(response, "Tier");
        if (!current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setState(result.body);
      } catch (cause) {
        if (current) setError(endpointFailure(cause, "Tier"));
      }
    })();

    return () => {
      current = false;
    };
  }, [date]);

  const judge = useCallback(
    async (word: string, verdict: TierVerdict, locked?: boolean) => {
      // Post against `date`, the readout's own, never `state.date`, which lags until the read
      // lands. An empty date would resolve to tomorrow, not refuse.
      if (date === null) return;
      setWriting(word);
      setError(null);
      try {
        const response = await fetch(`${EDITOR_TIER_PATH}?date=${date}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ word, verdict, locked }),
        });
        const outcome = await readEndpointResponse<TierWriteResult>(response, "Tier");
        if (!outcome.ok) {
          setError(outcome.error);
          return;
        }
        const result = outcome.body;
        setRecorded(result);
        setState(result.state);
      } catch (cause) {
        setError(endpointFailure(cause, "Tier"));
      } finally {
        setWriting(null);
      }
    },
    [date],
  );

  return { state, writing, error, recorded, judge };
}
