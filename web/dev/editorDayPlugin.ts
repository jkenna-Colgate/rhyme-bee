import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { localCalendarDate, type Schedule } from "../../src/schedule.ts";
import { readScheduledDay } from "../../scripts/editor/editorDay.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { builtIndex } from "./builtIndex.ts";
import { EDITOR_DAY_PATH } from "../src/endpoints.ts";
import { MAX_REQUEST_BODY_BYTES, editorDayRequest } from "./editorDayRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";

/** `openIndex` is passed through unopened, so a date outside the run costs no index read. */
export interface EditorDayDeps {
  schedule: () => Schedule;
  openIndex: () => RhymeIndex;
  today: () => string;
}

/** A date outside the run and an unpinnable Seed are 200s: the editor needs both rendered. */
export function editorDayHandler(deps: EditorDayDeps) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const asked = editorDayRequest(req.url ?? "/", deps.today());
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    try {
      sendJson(res, 200, readScheduledDay(deps.openIndex, deps.schedule(), asked.date));
    } catch (error) {
      relayCause(res, `Could not read ${asked.date}`, error);
    }
  };
}

export function editorDaySpec(deps: EditorDayDeps): EditorRouteSpec {
  return {
    path: EDITOR_DAY_PATH,
    verbs: ["GET"],
    refusal: "Read a day with GET.",
    cap: MAX_REQUEST_BODY_BYTES,
    handle: editorDayHandler(deps),
  };
}

export function editorDayPlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorDaySpec({
      schedule: data.schedule.read,
      openIndex: builtIndex,
      today: () => localCalendarDate(),
    }),
  );
}
