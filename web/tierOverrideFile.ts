/**
 * Reads `data/tier-overrides.csv` and appends one judgement to it;
 * `src/tierOverride.ts` owns the format. The file can never be regenerated
 * (ADR-0015).
 */

import { existsSync, readFileSync } from "node:fs";
import { appendCsvRows } from "../scripts/shared/csvFile.ts";
import {
  TIER_OVERRIDE_HEADER,
  serialiseTierOverride,
  type TierOverrideRow,
} from "../src/tierOverride.ts";

/** A missing file is no overrides, not an error. */
export function readTierOverrideText(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** Appends rather than rewrites (ADR-0015). */
export function appendTierOverride(path: string, row: TierOverrideRow): void {
  appendCsvRows(path, TIER_OVERRIDE_HEADER, serialiseTierOverride(row));
}
