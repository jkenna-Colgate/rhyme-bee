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

import { writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { declineKey, declinedPairs, parseDeclines, type Decline } from "../src/declines.ts";
import { withoutUnconfirmed } from "../src/unconfirmedRhymes.ts";
import { appendDecline, readDeclineText, DECLINES_PATH } from "./declinesFile.ts";
import { MAX_DECLINE_BODY_BYTES, declineWriteRequest } from "./editorDeclineRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import { readOptional } from "./readOptional.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";
import type { DeclineWriteResult } from "./src/editor/decline.ts";
import { EDITOR_DECLINE_PATH } from "./src/endpoints.ts";

/**
 * A path rather than injected IO, so the tests exercise the one adapter that can
 * lose a ruling (a fused line on a file whose last newline was trimmed).
 */
export interface EditorDeclineDeps {
  /** `data/declines.txt` when unsaid. */
  declinesPath?: string;
  /** `data/unconfirmed-rhymes.txt` when unsaid. */
  unconfirmedPath?: string;
}

const UNCONFIRMED_PATH = resolve(repoRoot, "data/unconfirmed-rhymes.txt");

/** Nothing touches the file until the verb, size, ruling and duplicate checks have all passed. */
export function editorDeclineHandler(deps: EditorDeclineDeps) {
  const path = deps.declinesPath ?? DECLINES_PATH;
  const unconfirmedPath = deps.unconfirmedPath ?? UNCONFIRMED_PATH;

  return (_req: IncomingMessage, res: ServerResponse, body: string): void => {
    try {
      const asked = declineWriteRequest(body);
      if (!asked.ok) return sendJson(res, 400, { error: asked.error });

      const wanted = declineKey(asked.word, asked.rhymeKey);
      if (declinedPairs(parseDeclines(readDeclineText(path))).has(wanted)) {
        // 409: the ruling may predate the screen in front of the editor.
        return sendJson(res, 409, {
          error:
            `${asked.word} is already declined against ${asked.rhymeKey}. ` +
            "Reversing a Decline is a hand edit of data/declines.txt.",
        });
      }

      const appended: Decline = { word: asked.word, rhymeKey: asked.rhymeKey };
      appendDecline(path, appended);
      // Takes the pair off the Unconfirmed Rhyme list (ADR-0017). Written after the
      // Decline, so a failure here still leaves the ruling made and the Judge
      // does not send the pair again.
      const listed = withoutUnconfirmed(readOptional(unconfirmedPath), asked.word, asked.rhymeKey);
      if (listed.removed > 0) writeFileSync(unconfirmedPath, listed.text);
      const result: DeclineWriteResult = { appended, unlisted: listed.removed > 0 };
      sendJson(res, 200, result);
    } catch (error) {
      relayCause(res, "Could not record that Decline", error);
    }
  };
}

/** The route, as everything the shared skeleton needs to mount and guard it. */
export function editorDeclineSpec(deps: EditorDeclineDeps = {}): EditorRouteSpec {
  return {
    path: EDITOR_DECLINE_PATH,
    verbs: ["POST"],
    refusal:
      "Record a Decline with POST. What is already declined is on the Candidate Queue readout.",
    cap: MAX_DECLINE_BODY_BYTES,
    handle: editorDeclineHandler(deps),
  };
}

export function editorDeclinePlugin(): Plugin {
  return editorRoute(editorDeclineSpec());
}
