/**
 * Corrects a reading from the Editor's Pass. A body with no reading asks an
 * agent to propose one and writes nothing; a body naming a reading and a mode
 * approves it, writes the supplement, rebuilds and rechecks the days its
 * keys reach. The proposal is not held between the two requests: an approval
 * names its phonemes and they are validated as though nothing had proposed them.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { localCalendarDate, type Schedule } from "../../src/schedule.ts";
import { SupplementRowError } from "../../src/supplement.ts";
import type { EvidenceContext } from "../../src/supplementEvidence.ts";
import { pinnedEvidenceContext, type AgentAuthor } from "../../scripts/editor/editorAdd.ts";
import { applyCorrection, proposeCorrection } from "../../scripts/editor/editorCorrection.ts";
import { builtIndex } from "./builtIndex.ts";
import { MAX_CORRECTION_BODY_BYTES, correctionRequest } from "./editorCorrectionRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import { rebuildIndex } from "./indexRebuild.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";
import type { RebuildResult } from "../../scripts/editor/rebuildResult.ts";
import { EDITOR_CORRECTION_PATH } from "../src/endpoints.ts";

/**
 * What the handler needs from the world, so a test can drive it with no dev
 * server, pinned sources, artifact or subprocess. `context` is called per
 * request so a correction approved earlier is in it.
 */
export interface EditorCorrectionDeps {
  /** Where an approved reading lands. */
  data: DataFiles;
  context: () => EvidenceContext;
  schedule: () => Schedule;
  /** The editor's calendar date, from which a recheck names each day's next date. Today when unsaid. */
  today?: () => string;
  openIndex: () => RhymeIndex;
  rebuild: () => Promise<RebuildResult>;
  author?: AgentAuthor;
}

/**
 * Two `try` scopes, because the asks fail differently: a failed proposal changed
 * nothing, while a failed approval may have written the reading, and its remedy
 * is `npm run build:index`.
 */
export function editorCorrectionHandler(deps: EditorCorrectionDeps) {
  return async (_req: IncomingMessage, res: ServerResponse, body: string): Promise<void> => {
    const asked = correctionRequest(body);
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    if (asked.ask === "propose") {
      try {
        const proposal = await proposeCorrection(
          asked.word,
          asked.rhymeKey,
          deps.context(),
          deps.author,
        );
        return sendJson(res, 200, proposal);
      } catch (error) {
        // Nothing was written: this branch has no write in it.
        return relayCause(res, "Could not ask for a correction", error);
      }
    }

    try {
      const result = await applyCorrection(
        {
          word: asked.word,
          phonemes: asked.phonemes,
          mode: asked.mode,
        },
        {
          data: deps.data,
          context: deps.context,
          schedule: deps.schedule,
          today: deps.today ?? (() => localCalendarDate()),
          openIndex: deps.openIndex,
          rebuild: deps.rebuild,
        },
      );
      sendJson(res, 200, result);
    } catch (error) {
      if (error instanceof SupplementRowError) return sendJson(res, 400, { error: `Nothing was written. ${error.message}` });
      // A rebuild that merely failed comes back on `rebuilt` instead, beside the
      // written reading, so the editor does not approve the same correction twice.
      relayCause(res, "Could not approve that correction", error);
    }
  };
}

export function editorCorrectionSpec(deps: EditorCorrectionDeps): EditorRouteSpec {
  return {
    path: EDITOR_CORRECTION_PATH,
    verbs: ["POST"],
    refusal:
      "Propose or approve a correction with POST. Asking for one writes nothing; only an " +
      "approval naming a reading does.",
    cap: MAX_CORRECTION_BODY_BYTES,
    handle: editorCorrectionHandler(deps),
  };
}

export function editorCorrectionPlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorCorrectionSpec({
      data,
      context: () => pinnedEvidenceContext(data),
      schedule: data.schedule.read,
      openIndex: builtIndex,
      rebuild: () => rebuildIndex(repoRoot),
    }),
  );
}
