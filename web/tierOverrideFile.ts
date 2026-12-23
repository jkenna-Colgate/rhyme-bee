/**
 * Reads `data/tier-overrides.csv` and appends one judgement to it;
 * `src/tierOverride.ts` owns the format. A lost trailing newline fuses two rows
 * into one `parseTierOverrides` throws over, leaving every judgement in a file
 * that can never be regenerated unreadable (ADR-0015). So the ending is repaired
 * on write, and the parser stays strict.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  TIER_OVERRIDE_HEADER,
  serialiseTierOverride,
  type TierOverrideRow,
} from "../src/tierOverride.ts";

/** A missing file is no overrides, not an error. */
export function readTierOverrideText(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** The header first for an empty or whitespace-only file, a newline first for an unterminated one. */
function appendPrefix(existing: string): string {
  if (existing.trim() === "") return `${TIER_OVERRIDE_HEADER}\n`;
  return existing.endsWith("\n") ? "" : "\n";
}

/**
 * Appends rather than rewrites (ADR-0015), with the prefix in the same
 * `appendFileSync` call as the row. An empty or whitespace-only file is written fresh.
 */
export function appendTierOverride(path: string, row: TierOverrideRow): void {
  const existing = readTierOverrideText(path);
  const line = appendPrefix(existing) + serialiseTierOverride(row);
  if (existing.trim() === "") writeFileSync(path, line);
  else appendFileSync(path, line);
}
