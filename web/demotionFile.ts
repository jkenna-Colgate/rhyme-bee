/**
 * Reads `data/demotions.txt` and appends one entry to it; `src/demotions.ts`
 * owns the format. The file is hand-edited between machine appends, and a lost
 * trailing newline fuses two entries into a line `parseDemotions` throws over,
 * stopping the whole index build. So the ending is repaired on write, and the
 * parser stays strict.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { serialiseDemotion, type Demotion } from "../src/demotions.ts";

/** A missing file is no demotions, not an error. */
export function readDemotionText(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/**
 * A newline goes first when the file does not end in one, which also stops a
 * trailing `#` gloss swallowing the entry. Whitespace-only counts as empty.
 */
function appendPrefix(existing: string): string {
  if (existing.trim() === "") return "";
  return existing.endsWith("\n") ? "" : "\n";
}

/**
 * Appends rather than rewrites, so the hand-written glosses survive. The prefix
 * goes in the same `appendFileSync` call as the entry, and an empty or
 * whitespace-only file is written fresh.
 */
export function appendDemotion(path: string, demotion: Demotion): void {
  const existing = readDemotionText(path);
  const line = appendPrefix(existing) + serialiseDemotion(demotion);
  if (existing.trim() === "") writeFileSync(path, line);
  else appendFileSync(path, line);
}
