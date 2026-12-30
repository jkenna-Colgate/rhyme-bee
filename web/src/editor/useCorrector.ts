/**
 * The correction gesture's data layer: the two calls the correction route
 * answers, and the proposal held between them. The proposal lives only in the
 * browser, since asking writes nothing (ADR-0017) and a server copy could
 * approve a reading the editor never saw. One at a time: a card shows it only
 * for its own word and Rhyme Key. A failure stays beside its proposal, because
 * a write that failed after landing leaves the reading on disk and not in the index.
 */

import { useCallback, useState } from "react";
import type { Pronunciation, RhymeKey } from "../../../src/phonology.ts";
import { EDITOR_CORRECTION_PATH } from "../endpoints.ts";
import type {
  CorrectionMode,
  CorrectionOutcome,
  CorrectionWriteResult,
} from "../../../scripts/editor/correctionOutcome.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

export interface Corrector {
  /** The word a request is in flight for, so its card can say so. */
  busy: string | null;
  /** A request that produced no answer, or a write the endpoint refused. */
  error: string | null;
  /** The proposal on screen, written nowhere. Null until one is asked for. */
  proposal: CorrectionOutcome | null;
  /** The last correction that landed: what was written, and what moved. */
  result: CorrectionWriteResult | null;
  /** Ask an agent for a reading. Writes nothing. */
  propose: (word: string, rhymeKey: RhymeKey) => Promise<void>;
  /** Approve one, replacing the engine's reading or joining it. */
  approve: (
    word: string,
    rhymeKey: RhymeKey,
    phonemes: Pronunciation,
    mode: CorrectionMode,
  ) => Promise<void>;
  /** Put a proposal down without approving it. Nothing was written. */
  dismiss: () => void;
}

export function useCorrector(): Corrector {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<CorrectionOutcome | null>(null);
  const [result, setResult] = useState<CorrectionWriteResult | null>(null);

  const post = useCallback(async <T,>(word: string, body: unknown, what: string): Promise<T | null> => {
    setBusy(word);
    setError(null);
    try {
      const response = await fetch(EDITOR_CORRECTION_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const outcome = await readEndpointResponse<T>(response, what);
      if (!outcome.ok) {
        setError(outcome.error);
        return null;
      }
      return outcome.body;
    } catch (cause) {
      setError(endpointFailure(cause, what));
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const propose = useCallback(
    async (word: string, rhymeKey: RhymeKey) => {
      // The previous proposal goes first, so a slow agent cannot leave the old
      // reading on screen looking like an answer to the new question.
      setProposal(null);
      setResult(null);
      const outcome = await post<CorrectionOutcome>(word, { word, rhymeKey }, "correction");
      if (outcome !== null) setProposal(outcome);
    },
    [post],
  );

  const approve = useCallback(
    async (word: string, rhymeKey: RhymeKey, phonemes: Pronunciation, mode: CorrectionMode) => {
      const written = await post<CorrectionWriteResult>(
        word,
        { word, rhymeKey, phonemes, mode },
        "correction",
      );
      if (written === null) return;
      // The proposal is spent: it is on disk now, and leaving it on screen would
      // offer the editor a second approval of a reading already written.
      setProposal(null);
      setResult(written);
    },
    [post],
  );

  const dismiss = useCallback(() => {
    setProposal(null);
    setError(null);
  }, []);

  return { busy, error, proposal, result, propose, approve, dismiss };
}
