/** Load the built Rhyme Index once, as `loading`, `error` (never a dead page) or `ready`. */

import { useEffect, useState } from "react";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { loadRhymeIndex } from "./loadIndex.ts";

export type IndexLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; index: RhymeIndex };

/**
 * The filename is content-addressed and baked in at build time, so the index
 * caches immutably and a redeploy still reaches the browser, with no manifest
 * fetch blocking this request (ADR-0013).
 */
const INDEX_URL = `${import.meta.env.BASE_URL}${__INDEX_ARTIFACT__}`;

let settleIndexLoad!: () => void;

/** Settles once the index load has finished either way, so the Session Records' load sends can wait for it. */
export const indexLoadSettled = new Promise<void>((resolve) => (settleIndexLoad = resolve));

export function useRhymeIndex(): IndexLoad {
  const [load, setLoad] = useState<IndexLoad>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    loadRhymeIndex(INDEX_URL)
      .then((index) => {
        if (!cancelled) setLoad({ status: "ready", index });
      })
      .catch((error: unknown) => {
        // The built game does not show a player the error, so this is the one place to read it.
        console.error("[rhyme-bee] the Rhyme Index did not load", error);
        if (!cancelled) {
          setLoad({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      })
      .finally(() => settleIndexLoad());
    return () => {
      cancelled = true;
    };
  }, []);

  return load;
}
