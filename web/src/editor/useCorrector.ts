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

export interface CorrectionFailure {
  word: string;
  rhymeKey: RhymeKey;
  message: string;
}

export interface Corrector {
  busy: string | null;
  failure: CorrectionFailure | null;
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

const ENDPOINT_NAME = "correction";

/** The reading is written before the rebuild, which takes most of the time an approval does. */
const MAY_HAVE_WRITTEN =
  "The reading may have been written: check data/supplement.csv before approving again.";

/** `never` because a plain union would still let `phonemes` through with no `mode`. */
type CorrectionAsked =
  | { word: string; rhymeKey: RhymeKey; phonemes?: never; mode?: never }
  | { word: string; rhymeKey: RhymeKey; phonemes: Pronunciation; mode: CorrectionMode };

export function useCorrector(): Corrector {
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<CorrectionFailure | null>(null);
  const [proposal, setProposal] = useState<CorrectionOutcome | null>(null);
  const [result, setResult] = useState<CorrectionWriteResult | null>(null);

  const post = useCallback(async <T,>(body: CorrectionAsked, aftermath?: string): Promise<T | null> => {
    const { word, rhymeKey } = body;
    const fail = (message: string) => setFailure({ word, rhymeKey, message });
    setBusy(word);
    setFailure(null);
    try {
      const response = await fetch(EDITOR_CORRECTION_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const outcome = await readEndpointResponse<T>(response, ENDPOINT_NAME);
      if (!outcome.ok) {
        const broke = response.status >= 500 && aftermath !== undefined;
        fail(broke ? `${outcome.error.replace(/\.$/, "")}. ${aftermath}` : outcome.error);
        return null;
      }
      return outcome.body;
    } catch (cause) {
      fail(endpointFailure(cause, ENDPOINT_NAME, aftermath));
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
      const outcome = await post<CorrectionOutcome>({ word, rhymeKey });
      if (outcome !== null) setProposal(outcome);
    },
    [post],
  );

  const approve = useCallback(
    async (word: string, rhymeKey: RhymeKey, phonemes: Pronunciation, mode: CorrectionMode) => {
      const written = await post<CorrectionWriteResult>(
        { word, rhymeKey, phonemes, mode },
        MAY_HAVE_WRITTEN,
      );
      if (written === null) return;
      setProposal(null);
      setResult(written);
    },
    [post],
  );

  const dismiss = useCallback(() => {
    setProposal(null);
    setFailure(null);
  }, []);

  return { busy, failure, proposal, result, propose, approve, dismiss };
}
