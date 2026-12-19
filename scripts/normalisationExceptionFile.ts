/**
 * Appends to `data/normalisation-exceptions.txt` and never rewrites it: the file
 * is committed and hand-edited, and a rewrite from parsed lines would drop its
 * comments. Taking an exception back is a hand edit.
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { serialiseNormalisationException, type NormalisationException } from "../src/normalisationExceptions.ts";

/**
 * Append one exception. A file whose last line has no newline gets one first,
 * in the same write, so the new line is not swallowed into a hand-written
 * comment or fused onto the line before it.
 */
export function appendNormalisationException(path: string, exception: NormalisationException): void {
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const prefix = existing === "" || existing.endsWith("\n") ? "" : "\n";
  appendFileSync(path, prefix + serialiseNormalisationException(exception));
}
