/**
 * The status readout's data layer: two facts about the repository, fetched
 * rather than inferred so the panel never states something about the disk on
 * its own authority. Refetched on mount, after every write, and on window focus,
 * which catches a commit made in a terminal without polling `git`. A failure is
 * quiet: the status is advisory, and `pendingWork` treats an absent one as not stale.
 */

import { useCallback, useEffect, useState } from "react";
import { EDITOR_STATUS_PATH } from "../endpoints.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";
import type { EditorStatus } from "./status.ts";

export interface EditorStatusState {
  status: EditorStatus | null;
  /** A request that produced no status. The panel says so; nothing else stops. */
  error: string | null;
  /** Ask again. Called after every write the tool makes. */
  refresh: () => void;
}

export function useEditorStatus(): EditorStatusState {
  const [status, setStatus] = useState<EditorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped, not set: two writes landing in one render must still produce two reads.
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);

  useEffect(() => {
    // The editor can click faster than `git status` returns, so a superseded reply must not land.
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
    // `focus`, not `visibilitychange`: the editor's other window is a terminal,
    // so this tab stays visible while unfocused.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return { status, error, refresh };
}
