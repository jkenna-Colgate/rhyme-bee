import { relative } from "node:path";
import type { IndexStaleness } from "../../scripts/shared/indexArtifact.ts";
import {
  WRITTEN_FILES,
  type IndexStatus,
  type WrittenFileState,
  type WrittenFileStatus,
} from "../src/editor/status.ts";

/**
 * The raw path carries the developer's username, which has no business in a response body. A path
 * outside the root is dropped rather than relayed as a run of `../`.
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
 * There is no unquoting: the pathspec is fixed ASCII paths, which git never C-quotes, so pointing
 * this at other paths needs a real unescaper.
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
