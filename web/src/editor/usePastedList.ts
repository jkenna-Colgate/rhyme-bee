/**
 * The lookup is a button rather than an effect on the residue, because each request parses CMUdict
 * and runs Normalisation uncached.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DayReadout } from "../../../scripts/editor/editorDay.ts";
import { EDITOR_EVIDENCE_PATH } from "../endpoints.ts";
import type { AddSubmitResult } from "./add.ts";
import type { EvidenceReply } from "./evidence.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";
import { joinPastedList, mergeRefusals, type PastedList } from "./pastedList.ts";

/** One empty value, so clearing on a day change is not a re-render. */
const NO_REFUSALS: ReadonlyMap<string, string> = new Map();

const NOTHING_DISMISSED: ReadonlySet<string> = new Set<string>();

export interface Paste {
  text: string;
  setText: (text: string) => void;
  list: PastedList;
  look: () => Promise<void>;
  looking: boolean;
  refused: ReadonlyMap<string, string>;
  /** A Dismissal: writes nothing, and is kept across a day change, since wordhood is the word's. */
  dismiss: (word: string) => void;
  error: string | null;
}

export function usePastedList(
  readout: DayReadout | null,
  result: AddSubmitResult | null,
  demoted: ReadonlySet<string>,
): Paste {
  const [text, setText] = useState("");
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(NOTHING_DISMISSED);
  const [looked, setLooked] = useState<EvidenceReply | null>(null);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<ReadonlyMap<string, string>>(NO_REFUSALS);

  const rhymeKey = readout !== null && readout.outcome === "day" ? readout.rhymeKey : null;

  // Declared above the merge, so a day change clears before it merges.
  useEffect(() => {
    setRefused(NO_REFUSALS);
  }, [rhymeKey]);

  useEffect(() => {
    if (rhymeKey === null) return;
    setRefused((held) => mergeRefusals(held, result?.outcome ?? null, rhymeKey));
  }, [rhymeKey, result]);

  // A stale `looked` is safe to hand over: the join refuses a reply gathered for another key or not
  // covering the whole residue.
  const gone = useMemo(() => {
    if (dismissed.size === 0) return demoted;
    return new Set([...demoted, ...dismissed]);
  }, [demoted, dismissed]);

  const list = useMemo(
    () => joinPastedList(text, readout, looked, gone),
    [text, readout, looked, gone],
  );

  const dismiss = useCallback((word: string) => {
    setDismissed((held) => new Set(held).add(word));
  }, []);

  const look = useCallback(async () => {
    const day = readout !== null && readout.outcome === "day" ? readout : null;
    if (day === null || list.lookup.length === 0) return;

    setLooking(true);
    setError(null);
    try {
      const response = await fetch(EDITOR_EVIDENCE_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rhymeKey: day.rhymeKey, words: list.lookup }),
      });
      const read = await readEndpointResponse<EvidenceReply>(response, "evidence");
      if (read.ok) setLooked(read.body);
      else setError(read.error);
    } catch (cause) {
      setError(endpointFailure(cause, "evidence", null));
    } finally {
      setLooking(false);
    }
  }, [readout, list.lookup]);

  return { text, setText, list, look, looking, refused, dismiss, error };
}
