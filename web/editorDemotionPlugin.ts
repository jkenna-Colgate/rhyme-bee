/**
 * Demotes a word from the Editor's Pass: `GET` returns every entry in
 * `data/demotions.txt`, `POST` appends one and returns the file's refreshed
 * state. A demotion removes wordhood, which no Tier verdict can express: a name
 * moved to Bonus would still be congratulated as a word.
 *
 * Append only; reversing one is a hand edit, because an un-demote button is a
 * click away from serving a name as an Answer again. A word already named is
 * refused: a second line is inert in `applyDemotions`, but reads to the next
 * maintainer as a correction that never happened.
 */

import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parseDemotions, type Demotion } from "../src/demotions.ts";
import { EDITOR_DEMOTION_PATH } from "./src/endpoints.ts";
import type { DemotionState, DemotionWriteResult } from "./src/editor/demote.ts";
import { appendDemotion, readDemotionText } from "./demotionFile.ts";
import { MAX_DEMOTION_BODY_BYTES, demotionWriteRequest } from "./editorDemotionRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";

/** Every unit test of this route appends to an array, never to `data/`. */
export interface EditorDemotionDeps {
  /** `data/demotions.txt` as text; empty when there is no file. */
  demotions: () => string;
  append: (demotion: Demotion) => void;
}

/** The file's entries, read fresh: the screen's model of what is demoted is the file's. */
function stateOf(deps: EditorDemotionDeps): DemotionState {
  return { standing: parseDemotions(deps.demotions()) };
}

/**
 * Dispatches on the verb itself, since which verb was used is the work. Nothing
 * touches the file until the verb, size, demotion and duplicate checks have passed.
 */
export function editorDemotionHandler(deps: EditorDemotionDeps) {
  return (req: IncomingMessage, res: ServerResponse, body: string): void => {
    try {
      if ((req.method ?? "GET") === "GET") return sendJson(res, 200, stateOf(deps));

      const asked = demotionWriteRequest(body);
      if (!asked.ok) return sendJson(res, 400, { error: asked.error });

      const standing = stateOf(deps).standing.find((entry) => entry.word === asked.word);
      if (standing !== undefined) {
        // 409: the word may have been demoted on an earlier visit.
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

/** The route, as everything the shared skeleton needs to mount and guard it. */
export function editorDemotionSpec(deps: EditorDemotionDeps): EditorRouteSpec {
  return {
    path: EDITOR_DEMOTION_PATH,
    verbs: ["GET", "POST"],
    refusal: "Read the demotion list with GET, record a demotion with POST.",
    cap: MAX_DEMOTION_BODY_BYTES,
    handle: editorDemotionHandler(deps),
  };
}

const demotionPath = resolve(repoRoot, "data/demotions.txt");

export function editorDemotionPlugin(): Plugin {
  return editorRoute(
    editorDemotionSpec({
      demotions: () => readDemotionText(demotionPath),
      append: (demotion) => appendDemotion(demotionPath, demotion),
    }),
  );
}
