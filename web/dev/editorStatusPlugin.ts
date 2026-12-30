/**
 * Reports the Editor's Pass's own state: whether the built Rhyme Index is stale,
 * and whether each file the tool writes has uncommitted changes. It reads git
 * and never runs it (`web/dev/workingTree.ts`), and staleness is the build's own
 * `indexStaleness`, so the screen and the build cannot disagree.
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { indexStaleness, type IndexStaleness } from "../../scripts/shared/indexArtifact.ts";
import { indexStatus, porcelainCodes, writtenStatus } from "./editorStatusReport.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { sendJson } from "./editorTransport.ts";
import { EDITOR_STATUS_PATH } from "../src/endpoints.ts";
import { WRITTEN_FILES, type EditorStatus } from "../src/editor/status.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";
import { uncommittedPorcelain } from "./workingTree.ts";

/** A status read carries no body; this only bounds one that arrives anyway. */
const MAX_STATUS_BODY_BYTES = 512;

/** `porcelain` resolving to `null` is git declining to answer, a case the screen renders. */
export interface EditorStatusDeps {
  staleness: () => IndexStaleness;
  porcelain: () => Promise<string | null>;
  present: () => ReadonlySet<string>;
}

/**
 * The `try` covers the staleness read only, so a `null` from git stays a
 * rendered case. No cause reaches the response, as on the add route's staleness
 * read: git's failures and `indexStaleness` both quote absolute paths.
 */
export function editorStatusHandler(deps: EditorStatusDeps) {
  return async (_req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let index: EditorStatus["index"];
    try {
      index = indexStatus(deps.staleness(), repoRoot);
    } catch (error) {
      console.error("[rhyme-bee] the editor status could not read the index:", error);
      return sendJson(res, 500, {
        error:
          "The status could not be read. The dev server's console has the reason; " +
          "the day on screen is unaffected.",
      });
    }

    const porcelain = await deps.porcelain();
    const status: EditorStatus = {
      index,
      written: writtenStatus(porcelain === null ? null : porcelainCodes(porcelain), deps.present()),
    };
    sendJson(res, 200, status);
  };
}

export function editorStatusSpec(deps: EditorStatusDeps): EditorRouteSpec {
  return {
    path: EDITOR_STATUS_PATH,
    verbs: ["GET"],
    refusal: "Read the status with GET. It changes nothing.",
    cap: MAX_STATUS_BODY_BYTES,
    handle: editorStatusHandler(deps),
  };
}

export function editorStatusPlugin(): Plugin {
  return editorRoute(
    editorStatusSpec({
      staleness: () => indexStaleness(repoRoot),
      porcelain: () => uncommittedPorcelain(repoRoot, WRITTEN_FILES),
      present: () => new Set(WRITTEN_FILES.filter((path) => existsSync(resolve(repoRoot, path)))),
    }),
  );
}
