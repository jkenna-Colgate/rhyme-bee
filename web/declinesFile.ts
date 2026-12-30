/**
 * Reads `data/declines.txt` and appends one ruling to it; `src/declines.ts`
 * owns the format. The file is hand-edited between machine appends, and a lost
 * trailing newline fuses two rulings silently: `parseDeclines` reads them as one
 * ruling on a key nothing asks about. So the ending is repaired on write, and
 * the parser stays strict.
 */

import { appendFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { serialiseDecline, type Decline } from "../src/declines.ts";
import { readOptional } from "./readOptional.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";

/** Shared by the queue route and the decline route, so both name one location. */
export const DECLINES_PATH = resolve(repoRoot, "data/declines.txt");

/** A missing file is no rulings, not an error. */
export function readDeclineText(path: string): string {
  return readOptional(path);
}

/**
 * A newline goes first when the file does not end in one, which also stops a
 * trailing `#` gloss swallowing the ruling. Whitespace-only counts as empty.
 */
function appendPrefix(existing: string): string {
  if (existing.trim() === "") return "";
  return existing.endsWith("\n") ? "" : "\n";
}

/**
 * Appends rather than rewrites, so the hand-written glosses survive. The prefix
 * goes in the same `appendFileSync` call as the ruling, and an empty or
 * whitespace-only file is written fresh.
 */
export function appendDecline(path: string, decline: Decline): void {
  const existing = readDeclineText(path);
  const line = appendPrefix(existing) + serialiseDecline(decline);
  if (existing.trim() === "") writeFileSync(path, line);
  else appendFileSync(path, line);
}
