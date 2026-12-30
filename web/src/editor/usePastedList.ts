/**
 * The pasted rhyme list and the facts its residue was looked up against, held
 * in memory for the sitting and gone with the tab. It lives in the shell, not
 * the panel, so it survives a tab switch and a rebuild without a re-paste. The
 * lookup is a button rather than an effect on the residue, because each request
 * parses CMUdict and runs Normalisation uncached. The join refuses a stale reply
 * itself; an accept's re-read shrinks the residue to a subset the old reply
 * still answers, so the piles stay.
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

/** One empty value, for `NO_REFUSALS`'s reason. */
const NOTHING_DISMISSED: ReadonlySet<string> = new Set<string>();

export interface Paste {
  /** What the editor pasted, verbatim. */
  text: string;
  setText: (text: string) => void;
  /** That text joined against the day on screen, with the piles when they hold. */
  list: PastedList;
  /** Ask what is true of the residue and the omitted Answers, in one request. A no-op with nothing to ask about. */
  look: () => Promise<void>;
  /** Whether a lookup is in flight. */
  looking: boolean;
  /**
   * The readings this sitting's adds sourced for the day's Rhyme Key and could
   * not use, accumulated across requests, since the one outcome on screen would
   * drop an earlier refusal. Cleared with the day.
   */
  refused: ReadonlyMap<string, string>;
  /**
   * A Dismissal: take a word with no wordhood out of the names-and-non-words
   * pile, writing nothing. Kept across a day change, since wordhood is the
   * word's. Not a Decline, which two tabs over always writes.
   */
  dismiss: (word: string) => void;
  /** What went wrong with the last lookup, if anything. Nothing was written. */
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

  // A refusal is about this key, so it is dropped with the day. Declared above
  // the merge, so a day change clears before it merges.
  useEffect(() => {
    setRefused(NO_REFUSALS);
  }, [rhymeKey]);

  // Accumulated from each answer, because a later Submit replaces `result` and
  // would unmark what the previous one held back.
  useEffect(() => {
    if (rhymeKey === null) return;
    setRefused((held) => mergeRefusals(held, result?.outcome ?? null, rhymeKey));
  }, [rhymeKey, result]);

  // The last reply is handed over unconditionally: the join refuses one
  // gathered for another key or not covering the whole residue. Demotions and
  // Dismissals are one set, since the join asks only whether the game still
  // holds the word.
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
