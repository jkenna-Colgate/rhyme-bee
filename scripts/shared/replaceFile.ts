import { renameSync, writeFileSync } from "node:fs";

/** Writes a file whole, under another name first, so a stop part way leaves the old file and never half of the new one. */
export function replaceFile(path: string, text: string): void {
  const part = `${path}.part`;
  writeFileSync(part, text);
  renameSync(part, path);
}
