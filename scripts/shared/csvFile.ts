import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

/**
 * Appends newline-terminated rows to a CSV in `data/`. An empty or absent file
 * gets the header first. A lost trailing newline is repaired in the same write:
 * two fused rows make a strict parser refuse the whole file.
 */
export function appendCsvRows(path: string, header: string, rows: string): void {
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (existing.trim() === "") writeFileSync(path, `${header}\n${rows}`);
  else appendFileSync(path, (existing.endsWith("\n") ? "" : "\n") + rows);
}
