/**
 * Serves one day's Editor's Pass readout, built by `scripts/editorDay.ts`, the
 * same function the terminal renderer calls, so the two cannot disagree about a
 * day. It writes nothing.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { RhymeIndex } from "../src/rhymeIndex.ts";
import { localCalendarDate, type Schedule } from "../src/schedule.ts";
import { readScheduledDay } from "../scripts/editorDay.ts";
import { builtIndex } from "./builtIndex.ts";
import { EDITOR_DAY_PATH } from "./src/endpoints.ts";
import { MAX_REQUEST_BODY_BYTES, editorDayRequest } from "./editorDayRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { readSchedule } from "./editorSchedule.ts";
import { relayCause, sendJson } from "./editorTransport.ts";

/**
 * `openIndex` is passed through unopened, so a date outside the run is answered
 * without reading the index off disk.
 */
export interface EditorDayDeps {
  schedule: () => Schedule;
  openIndex: () => RhymeIndex;
  today: () => string;
}

/**
 * An unparseable date is a 400. A date outside the run and an unpinnable Seed
 * are 200s carrying the case, because the editor needs both rendered.
 */
export function editorDayHandler(deps: EditorDayDeps) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const asked = editorDayRequest(req.url ?? "/", deps.today());
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    try {
      sendJson(res, 200, readScheduledDay(deps.openIndex, deps.schedule(), asked.date));
    } catch (error) {
      // What throws here is a missing or unreadable artifact, never the day.
      relayCause(res, `Could not read ${asked.date}`, error);
    }
  };
}

/** The route, as everything the shared skeleton needs to mount and guard it. */
export function editorDaySpec(deps: EditorDayDeps): EditorRouteSpec {
  return {
    path: EDITOR_DAY_PATH,
    verbs: ["GET"],
    refusal: "Read a day with GET.",
    cap: MAX_REQUEST_BODY_BYTES,
    handle: editorDayHandler(deps),
  };
}

export function editorDayPlugin(): Plugin {
  return editorRoute(
    editorDaySpec({
      schedule: readSchedule,
      openIndex: builtIndex,
      today: () => localCalendarDate(),
    }),
  );
}
