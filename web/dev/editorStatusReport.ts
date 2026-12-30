/** What the status endpoint answers, decided apart from git and the disk so its translations can be tested. */

import { relative } from "node:path";
import type { IndexStaleness } from "../../scripts/shared/indexArtifact.ts";
import {
  WRITTEN_FILES,
  type IndexStatus,
  type WrittenFileState,
  type WrittenFileStatus,
} from "../src/editor/status.ts";

/**
 * The repo root is stripped because the raw Windows path carries the
 * developer's username, and has no business in a response body. A path outside
 * the root is dropped rather than relayed as a run of `../`.
 */
export function indexStatus(staleness: IndexStaleness, root: string): IndexStatus {
  return {
    stale: staleness.stale,
    reason: staleness.reason,
    input: staleness.input === undefined ? null : withinRoot(staleness.input, root),
  };
}

function withinRoot(path: string, root: string): string | null {
  const inside = relative(root, path).replaceAll("\\", "/");
  return inside === "" || inside.startsWith("../") ? null : inside;
}

/**
 * Keeps the raw two-letter code, since `!!` (ignored) is the distinction that
 * matters. A rename yields its new path. There is no unquoting: the pathspec is
 * four fixed ASCII paths git never C-quotes, so pointing this at other paths
 * needs a real unescaper.
 */
export function porcelainCodes(output: string): Map<string, string> {
  const codes = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    if (line.length < 4) continue;
    const code = line.slice(0, 2);
    const named = line.slice(3);
    const path = named.includes(" -> ") ? named.slice(named.indexOf(" -> ") + 4) : named;
    if (WRITTEN_FILES.includes(path)) codes.set(path, code);
  }
  return codes;
}

/**
 * `codes` is `null` when git could not be asked, and every file is then
 * `unknown`: reading silence as clean would report unsaved verdicts as
 * committed. A file with no line and no file on disk is `absent`, a legitimate
 * resting state (ADR-0015).
 */
export function writtenStatus(
  codes: Map<string, string> | null,
  present: ReadonlySet<string>,
): WrittenFileStatus[] {
  return WRITTEN_FILES.map((path) => ({ path, state: stateOf(path, codes, present) }));
}

function stateOf(
  path: string,
  codes: Map<string, string> | null,
  present: ReadonlySet<string>,
): WrittenFileState {
  if (codes === null) return "unknown";
  const code = codes.get(path);
  if (code === "!!") return "ignored";
  if (code !== undefined) return "uncommitted";
  return present.has(path) ? "clean" : "absent";
}
