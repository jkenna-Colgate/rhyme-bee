/**
 * The proposal lives only in the browser: asking writes nothing (ADR-0017), and a server copy could
 * approve a reading the editor never saw.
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
  busy: string | null;
  error: string | null;
  proposal: CorrectionOutcome | null;
  result: CorrectionWriteResult | null;
  propose: (word: string, rhymeKey: RhymeKey) => Promise<void>;
  approve: (
    word: string,
    rhymeKey: RhymeKey,
    phonemes: Pronunciation,
    mode: CorrectionMode,
  ) => Promise<void>;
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
      // Cleared first, so a slow agent cannot leave the old reading on screen looking like an
      // answer to the new question.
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
