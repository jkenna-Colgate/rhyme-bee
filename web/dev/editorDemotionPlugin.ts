/**
 * Append only, with no un-demote: a button putting wordhood back is a click away from serving a
 * name as an Answer again. A word already named is refused, because a second line does nothing and
 * reads to the next maintainer as a correction that never happened.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parseDemotions, type Demotion } from "../../src/demotions.ts";
import { EDITOR_DEMOTION_PATH } from "../src/endpoints.ts";
import type { DemotionState, DemotionWriteResult } from "../src/editor/demote.ts";
import { MAX_DEMOTION_BODY_BYTES, demotionWriteRequest } from "./editorDemotionRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";

export interface EditorDemotionDeps {
  demotions: () => string;
  append: (demotion: Demotion) => void;
}

function stateOf(deps: EditorDemotionDeps): DemotionState {
  return { standing: parseDemotions(deps.demotions()) };
}

export function editorDemotionHandler(deps: EditorDemotionDeps) {
  return (req: IncomingMessage, res: ServerResponse, body: string): void => {
    try {
      if ((req.method ?? "GET") === "GET") return sendJson(res, 200, stateOf(deps));

      const asked = demotionWriteRequest(body);
      if (!asked.ok) return sendJson(res, 400, { error: asked.error });

      const standing = stateOf(deps).standing.find((entry) => entry.word === asked.word);
      if (standing !== undefined) {
        return sendJson(res, 409, {
          error:
            `${asked.word} is already demoted, as ${standing.reason}. ` +
            "Reversing a demotion is a hand edit of data/demotions.txt.",
        });
      }

      const appended: Demotion = { word: asked.word, reason: asked.reason };
      deps.append(appended);
      const result: DemotionWriteResult = { state: stateOf(deps), appended };
      sendJson(res, 200, result);
    } catch (error) {
      relayCause(res, "Could not record that demotion", error);
    }
  };
}

export function editorDemotionSpec(deps: EditorDemotionDeps): EditorRouteSpec {
  return {
    path: EDITOR_DEMOTION_PATH,
    verbs: ["GET", "POST"],
    refusal: "Read the demotion list with GET, record a demotion with POST.",
    cap: MAX_DEMOTION_BODY_BYTES,
    handle: editorDemotionHandler(deps),
  };
}

export function editorDemotionPlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorDemotionSpec({
      demotions: data.demotions.text,
      append: (demotion) => data.demotions.append([demotion]),
    }),
  );
}
