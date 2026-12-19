/** A file's text, or `""` when there is none: a missing hand-written input is no entries, not an error. */

import { existsSync, readFileSync } from "node:fs";

export function readOptional(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}
