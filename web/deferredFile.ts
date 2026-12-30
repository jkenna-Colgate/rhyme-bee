/**
 * Reads `data/deferred-readings.jsonl`; `scripts/editorDeferred.ts` owns the
 * format and stays free of `node:` imports for the browser. The one writer is
 * `appendToDeferredQueue` in `scripts/editorAdd.ts`.
 */

import { resolve } from "node:path";
import { parseDeferredReadings, type DeferredRecord } from "../scripts/editorDeferred.ts";
import { readOptional } from "./readOptional.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";

export const DEFERRED_READINGS_PATH = resolve(repoRoot, "data/deferred-readings.jsonl");

/** A missing or empty file is no deferrals, not an error. */
export function readDeferredReadings(path: string = DEFERRED_READINGS_PATH): DeferredRecord[] {
  return parseDeferredReadings(readOptional(path));
}
