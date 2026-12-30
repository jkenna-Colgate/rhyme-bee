/**
 * A failure is quiet: the status is advisory, and `pendingWork` treats an absent one as not stale.
 */

import { useCallback, useEffect, useState } from "react";
import { EDITOR_STATUS_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";
import type { EditorStatus } from "./status.ts";

export interface EditorStatusState {
  status: EditorStatus | null;
  error: string | null;
  refresh: () => void;
}

export function useEditorStatus(): EditorStatusState {
  const [status, setStatus] = useState<EditorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);

  useEffect(() => {
    let current = true;

    void (async () => {
      try {
        const response = await fetch(EDITOR_STATUS_PATH);
        const result = await readEndpointResponse<EditorStatus>(response, "status");
        if (!current) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setStatus(result.body);
      } catch (cause) {
        if (!current) return;
        setError(endpointFailure(cause, "status", null));
      }
    })();

    return () => {
      current = false;
    };
  }, [asked]);

  useEffect(() => {
    // Catches a commit made in a terminal without polling `git`. `focus`, not `visibilitychange`:
    // this tab stays visible while the editor is in the other window.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return { status, error, refresh };
}
