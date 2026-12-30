/**
 * Declines a Candidate: appends one ruling to `data/declines.txt` (ADR-0017) and
 * takes the pair off the Unconfirmed Rhyme list. A Decline is a second route
 * rather than a demotion reason because the two files have opposite reach: a
 * demotion changes adjudication, a Decline changes nothing but the queue.
 *
 * Append only, with no un-decline; the reversal is deleting a line. A pair
 * already held is refused rather than written twice, so the file never shows
 * two rulings where one was made.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { declineKey, declinedPairs, parseDeclines, type Decline } from "../../src/declines.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { MAX_DECLINE_BODY_BYTES, declineWriteRequest } from "./editorDeclineRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DeclineWriteResult } from "../src/editor/decline.ts";
import { EDITOR_DECLINE_PATH } from "../src/endpoints.ts";

/** Nothing touches the file until the verb, size, ruling and duplicate checks have all passed. */
export function editorDeclineHandler(data: DataFiles) {
  return (_req: IncomingMessage, res: ServerResponse, body: string): void => {
    try {
      const asked = declineWriteRequest(body);
      if (!asked.ok) return sendJson(res, 400, { error: asked.error });

      const wanted = declineKey(asked.word, asked.rhymeKey);
      if (declinedPairs(parseDeclines(data.declines.text())).has(wanted)) {
        // 409: the ruling may predate the screen in front of the editor.
        return sendJson(res, 409, {
          error:
            `${asked.word} is already declined against ${asked.rhymeKey}. ` +
            "Reversing a Decline is a hand edit of data/declines.txt.",
        });
      }

      const appended: Decline = { word: asked.word, rhymeKey: asked.rhymeKey };
      data.declines.append([appended]);
      // Takes the pair off the Unconfirmed Rhyme list (ADR-0017). Written after the
      // Decline, so a failure here still leaves the ruling made and the Judge
      // does not send the pair again.
      const unlisted = data.unconfirmedRhymes.remove(asked.word, asked.rhymeKey);
      const result: DeclineWriteResult = { appended, unlisted };
      sendJson(res, 200, result);
    } catch (error) {
      relayCause(res, "Could not record that Decline", error);
    }
  };
}

/** The route, as everything the shared skeleton needs to mount and guard it. */
export function editorDeclineSpec(data: DataFiles): EditorRouteSpec {
  return {
    path: EDITOR_DECLINE_PATH,
    verbs: ["POST"],
    refusal:
      "Record a Decline with POST. What is already declined is on the Candidate Queue readout.",
    cap: MAX_DECLINE_BODY_BYTES,
    handle: editorDeclineHandler(data),
  };
}

export function editorDeclinePlugin(data: DataFiles): Plugin {
  return editorRoute(editorDeclineSpec(data));
}
