/**
 * Serves the Candidate Queue readout to the Editor's Pass, with every
 * Candidate's state already resolved in `scripts/editorCandidates.ts`. It writes
 * nothing, and resolution is derived on every read, so a Candidate fixed
 * elsewhere in the build clears itself.
 */

import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parseDeclines, type Decline } from "../src/declines.ts";
import { localCalendarDate, type Schedule } from "../src/schedule.ts";
import { parseCandidates, type SupplementCandidate } from "../src/supplementCandidate.ts";
import { standingTierOf } from "../src/tierOverride.ts";
import { parseDemotions } from "../src/demotions.ts";
import { parseRulingRecords } from "../src/judgeLanding.ts";
import { readCandidateQueue, type CandidateQueueContext, type JudgeLeftovers } from "../scripts/editorCandidates.ts";
import { pinnedEvidenceContext } from "../scripts/editorAdd.ts";
import { builtIndex, builtKnownnessThreshold } from "./builtIndex.ts";
import { measuredPrevalence, movesPath, overridePath } from "./editorTierPlugin.ts";
import { readTierOverrideText } from "./tierOverrideFile.ts";
import { DECLINES_PATH, readDeclineText } from "./declinesFile.ts";
import { readDeferredReadings } from "./deferredFile.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { readSchedule } from "./editorSchedule.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import { readOptional } from "./readOptional.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";
import { EDITOR_CANDIDATES_PATH } from "./src/endpoints.ts";

/** A queue read carries no body; this only bounds one that arrives anyway. */
const MAX_QUEUE_BODY_BYTES = 512;

const QUEUE_PATH = resolve(repoRoot, "data/supplement-candidates.jsonl");

/**
 * What the handler needs from the world, so a test can drive it with no dev
 * server, queue or pinned sources. `context` is called per request, not cached,
 * so a fix landing in `data/` retires its Candidate without a server restart.
 */
export interface EditorCandidatesDeps {
  queue: () => SupplementCandidate[];
  schedule: () => Schedule;
  declines: () => Decline[];
  /** The evidence context, with each word's Tier under the standing verdicts. */
  context: () => CandidateQueueContext;
  /** The queue's second section; `data/deferred-readings.jsonl` when unsaid. */
  deferredPath?: string;
  /** The Judge's leftovers: rulings, Unconfirmed Rhymes and overruling demotions. */
  judge?: () => JudgeLeftovers;
}

/** A missing or empty queue or deferred file is an empty section, not a failure. */
export function editorCandidatesHandler(deps: EditorCandidatesDeps) {
  return (_req: IncomingMessage, res: ServerResponse): void => {
    try {
      sendJson(
        res,
        200,
        readCandidateQueue(
          deps.queue(),
          deps.schedule(),
          deps.declines(),
          deps.context(),
          readDeferredReadings(deps.deferredPath),
          deps.judge?.(),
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

export function editorCandidatesPlugin(): Plugin {
  return editorRoute(
    editorCandidatesSpec({
      queue: () => parseCandidates(readOptional(QUEUE_PATH)),
      schedule: readSchedule,
      declines: () => parseDeclines(readDeclineText(DECLINES_PATH)),
      context: queueContext,
      judge: () => ({
        rulings: parseRulingRecords(readOptional(resolve(repoRoot, "data/judge-rulings.jsonl"))).records,
        unconfirmed: readOptional(resolve(repoRoot, "data/unconfirmed-rhymes.txt")),
        demotedWords: new Set(parseDemotions(readOptional(resolve(repoRoot, "data/demotions.txt"))).map((d) => d.word)),
      }),
    }),
  );
}

/**
 * The Tier is the next build's, with the committed Tier overrides and moves
 * applied, so a verdict written in the Editor's Pass resolves an Appeal at once.
 */
function queueContext(): CandidateQueueContext {
  const index = builtIndex();
  const tierOf = standingTierOf({
    lemmaCandidates: (word) => index.derivation.lemmaCandidates(word),
    measured: measuredPrevalence(),
    overrides: readTierOverrideText(overridePath),
    moves: readOptional(movesPath),
    knownnessThreshold: builtKnownnessThreshold(),
  });
  return {
    ...pinnedEvidenceContext(),
    isAnswer: (word) => tierOf(word) === "answer",
    today: localCalendarDate(),
  };
}
