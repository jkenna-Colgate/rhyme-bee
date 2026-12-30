/** Parsers for the pinned raw inputs, apart from file IO so they test without the large uncommitted data files. */

import { normaliseWord } from "./cmudict.ts";

/** One token per line, `#` comments and blanks ignored, lower-cased. */
export function parseWordList(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    out.add(normaliseWord(line));
  }
  return out;
}

/** Column headers in the Brysbaert prevalence CSV. */
const WORD_COLUMN = "Word";
const PREVALENCE_COLUMN = "Prevalence";

/**
 * Lemma to score. A row with an unparseable score is skipped, never defaulted, so
 * a bad row cannot pass as data. `column` reads another numeric column instead,
 * as the Tier sitting reads `FreqZipfUS`.
 */
export function parsePrevalenceCsv(text: string, column: string = PREVALENCE_COLUMN): Map<string, number> {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const out = new Map<string, number>();
  if (lines.length === 0) return out;

  const header = splitCsvRow(lines[0]!);
  const wordCol = header.indexOf(WORD_COLUMN);
  const prevCol = header.indexOf(column);
  if (wordCol === -1 || prevCol === -1) {
    throw new Error(
      `Prevalence CSV missing columns "${WORD_COLUMN}"/"${column}". Found: ${header.join(", ")}`,
    );
  }

  for (let i = 1; i < lines.length; i++) {
    const row = splitCsvRow(lines[i]!);
    const word = row[wordCol]?.trim();
    const score = Number(row[prevCol]);
    if (!word || Number.isNaN(score)) continue;
    out.set(normaliseWord(word), score);
  }
  return out;
}

/** Handles double-quoted fields with commas. The supplement and the Tier overrides are read by this and written by `csvField`. */
export function splitCsvRow(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      fields.push(field);
      field = "";
    } else field += ch;
  }
  fields.push(field);
  return fields;
}

/** Quote a field only when it needs it, so the file stays readable in a diff. */
export function csvField(value: string): string {
  if (!/[",\r\n]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}
