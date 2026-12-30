/**
 * The rebuild runs even when the batch wrote nothing: Tier verdicts and demotions made earlier in
 * the sitting are already on disk, and the day would otherwise be re-read stale.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import type { Schedule } from "../../src/schedule.ts";
import { seedWordChecksAfterWrite } from "../../src/seedWord.ts";
import { readScheduledDay } from "../../scripts/editor/editorDay.ts";
import { add, targetIn } from "../../scripts/editor/editorAdd.ts";
import { indexStaleness, type IndexStaleness } from "../../scripts/shared/indexArtifact.ts";
import { builtIndex } from "./builtIndex.ts";
import { rebuildIndex } from "./indexRebuild.ts";
import { EDITOR_ADD_PATH } from "../src/endpoints.ts";
import type { AddSubmitResult } from "../src/editor/add.ts";
import type { AddOutcome, AddTarget } from "../../scripts/editor/addOutcome.ts";
import type { RebuildResult } from "../../scripts/editor/rebuildResult.ts";
import { MAX_ADD_BODY_BYTES, addWriteRequest } from "./editorAddRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

export interface EditorAddDeps {
  schedule: () => Schedule;
  runAdds: (words: string[], aim: AddTarget, appealed: string[]) => Promise<AddOutcome>;
  rebuild: () => Promise<RebuildResult>;
  openIndex: () => RhymeIndex;
  staleness: () => IndexStaleness;
}

/**
 * A failed rebuild is reported with the add outcome rather than instead of it: the readings are on
 * disk by then, and an editor told only that the build failed would retype the batch.
 */
export function editorAddHandler(deps: EditorAddDeps) {
  return async (_req: IncomingMessage, res: ServerResponse, body: string): Promise<void> => {
    const asked = addWriteRequest(body);
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    let outcome: AddOutcome | null = null;
    if (asked.words.length === 0) {
      let stale: boolean;
      try {
        stale = deps.staleness().stale;
      } catch {
        // No cause relayed: it would quote absolute paths under `dist-data/`.
        return sendJson(res, 500, {
          error: "Could not tell whether the Rhyme Index is stale, so nothing was rebuilt.",
        });
      }
      if (!stale) {
        return sendJson(res, 400, {
          error:
            "Nothing is pending: no words are queued and the Rhyme Index already holds " +
            "everything written to data/. Submit rebuilds the index, which is not worth paying for nothing.",
        });
      }
    } else {
      let aim: AddTarget | null;
      if (asked.rhymeKey !== undefined) {
        // Most Candidates belong to no scheduled day, so this aim has no `seed`.
        aim = { target: asked.rhymeKey, provenance: `${asked.rhymeKey}, from the Candidate Queue` };
      } else {
        try {
          // The parser refuses a null date unless a Rhyme Key was named.
          aim = targetIn(deps.schedule(), asked.date!);
        } catch (error) {
          return relayCause(res, "Could not read the schedule", error);
        }
      }
      if (aim === null) {
        return sendJson(res, 400, {
          error: `No Daily Puzzle is scheduled for ${asked.date}, so there is no Rhyme Key to aim these words at.`,
        });
      }

      try {
        outcome = await deps.runAdds(asked.words, aim, asked.appealed);
      } catch (error) {
        return relayCause(res, "Could not add those words", error);
      }
    }

    const rebuilt = await deps.rebuild();
    const result: AddSubmitResult = {
      outcome,
      rebuilt,
      readout: rebuilt.ok && asked.date !== null ? readDay(deps, asked.date) : null,
      seedWords: testSeedWords(deps, outcome, rebuilt.ok),
    };
    sendJson(res, 200, result);
  };
}

/** Null when the test could not run: the readings are on disk whatever happens here. */
function testSeedWords(
  deps: EditorAddDeps,
  outcome: AddOutcome | null,
  rebuilt: boolean,
): AddSubmitResult["seedWords"] {
  const written = (outcome?.words ?? []).filter((w) => w.outcome === "written").map((w) => w.word);
  if (written.length === 0) return [];
  try {
    return seedWordChecksAfterWrite(deps.schedule().days, written, rebuilt, deps.openIndex);
  } catch {
    return null;
  }
}

export function editorAddSpec(deps: EditorAddDeps): EditorRouteSpec {
  return {
    path: EDITOR_ADD_PATH,
    verbs: ["POST"],
    refusal: "Submit queued adds with POST. The queue itself lives in the browser.",
    cap: MAX_ADD_BODY_BYTES,
    handle: editorAddHandler(deps),
  };
}

/**
 * `null` when the day will not read, so the screen keeps the day it had; the Submit itself
 * succeeded.
 */
function readDay(deps: EditorAddDeps, date: string): AddSubmitResult["readout"] {
  try {
    return readScheduledDay(deps.openIndex, deps.schedule(), date);
  } catch {
    return null;
  }
}

export function editorAddPlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorAddSpec({
      schedule: data.schedule.read,
      runAdds: (words, aim, appealed) => add(words, aim, { data, appealed }),
      rebuild: () => rebuildIndex(repoRoot),
      openIndex: builtIndex,
      staleness: () => indexStaleness(repoRoot),
    }),
  );
}
