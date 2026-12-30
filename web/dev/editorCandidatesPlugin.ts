/**
 * Serves the Candidate Queue readout to the Editor's Pass, with every
 * Candidate's state already resolved in `scripts/editor/editorCandidates.ts`. It writes
 * nothing, and resolution is derived on every read, so a Candidate fixed
 * elsewhere in the build clears itself.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parseDeclines } from "../../src/declines.ts";
import { localCalendarDate, type Schedule } from "../../src/schedule.ts";
import { parseCandidates } from "../../src/supplementCandidate.ts";
import { standingTierOf } from "../../src/tierOverride.ts";
import { parseDemotions } from "../../src/demotions.ts";
import { parseRulingRecords } from "../../src/judgeLanding.ts";
import { readCandidateQueue, type CandidateQueueContext, type JudgeLeftovers } from "../../scripts/editor/editorCandidates.ts";
import { parseDeferredReadings } from "../../scripts/editor/editorDeferred.ts";
import { pinnedEvidenceContext } from "../../scripts/editor/editorAdd.ts";
import { builtIndex, builtKnownnessThreshold } from "./builtIndex.ts";
import { measuredPrevalence } from "./editorTierPlugin.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { EDITOR_CANDIDATES_PATH } from "../src/endpoints.ts";

/** A queue read carries no body; this only bounds one that arrives anyway. */
const MAX_QUEUE_BODY_BYTES = 512;

/**
 * What the handler needs from the world, so a test can drive it with no dev
 * server or pinned sources. `context` is called per request, not cached, so a
 * fix landing in `data/` retires its Candidate without a server restart.
 */
export interface EditorCandidatesDeps {
  /** The Appeal queue, the Declines, the deferred readings and what the Judge left. */
  data: DataFiles;
  schedule: () => Schedule;
  /** The evidence context, with each word's Tier under the standing verdicts. */
  context: () => CandidateQueueContext;
}

/** The Judge's leftovers: rulings, Unconfirmed Rhymes and overruling demotions. */
function judgeLeftovers(data: DataFiles): JudgeLeftovers {
  return {
    rulings: parseRulingRecords(data.judgeRulings.text()).records,
    unconfirmed: data.unconfirmedRhymes.text(),
    demotedWords: new Set(parseDemotions(data.demotions.text()).map((d) => d.word)),
  };
}

export function editorCandidatesHandler({ data, schedule, context }: EditorCandidatesDeps) {
  return (_req: IncomingMessage, res: ServerResponse): void => {
    try {
      sendJson(
        res,
        200,
        readCandidateQueue(
          parseCandidates(data.appeals.text()),
          schedule(),
          parseDeclines(data.declines.text()),
          context(),
          parseDeferredReadings(data.deferredReadings.text()),
          judgeLeftovers(data),
        ),
      );
    } catch (error) {
      relayCause(res, "Could not read the Candidate Queue", error);
    }
  };
}

export function editorCandidatesSpec(deps: EditorCandidatesDeps): EditorRouteSpec {
  return {
    path: EDITOR_CANDIDATES_PATH,
    verbs: ["GET"],
    refusal: "Read the Candidate Queue with GET. Nothing on it is written from here.",
    cap: MAX_QUEUE_BODY_BYTES,
    handle: editorCandidatesHandler(deps),
  };
}

export function editorCandidatesPlugin(data: DataFiles): Plugin {
  return editorRoute(editorCandidatesSpec({ data, schedule: data.schedule.read, context: () => queueContext(data) }));
}

/**
 * The Tier is the next build's, with the committed Tier overrides and moves
 * applied, so a verdict written in the Editor's Pass resolves an Appeal at once.
 */
function queueContext(data: DataFiles): CandidateQueueContext {
  const index = builtIndex();
  const tierOf = standingTierOf({
    lemmaCandidates: (word) => index.derivation.lemmaCandidates(word),
    measured: measuredPrevalence(),
    overrides: data.tierOverrides.text(),
    moves: data.tierMoves.text(),
    knownnessThreshold: builtKnownnessThreshold(),
  });
  return {
    ...pinnedEvidenceContext(data),
    isAnswer: (word) => tierOf(word) === "answer",
    today: localCalendarDate(),
  };
}
