import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parsePrevalenceCsv } from "../../src/pipeline.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { localCalendarDate, type Schedule } from "../../src/schedule.ts";
import { layeredValue, layersFrom, standingLayers, type TierOverrideRow } from "../../src/tierOverride.ts";
import { readScheduledDay } from "../../scripts/editor/editorDay.ts";
import { EDITOR_TIER_PATH } from "../src/endpoints.ts";
import type { DayLists, TierPickerState, TierWriteResult } from "../src/editor/retier.ts";
import { builtIndex, builtKnownnessThreshold } from "./builtIndex.ts";
import { editorDayRequest } from "./editorDayRequest.ts";
import { reachOf, tierPickerState } from "./editorTierPayload.ts";
import { MAX_TIER_BODY_BYTES, tierWriteRequest } from "./editorTierRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

export interface EditorTierDeps {
  schedule: () => Schedule;
  openIndex: () => RhymeIndex;
  today: () => string;
  measured: () => ReadonlyMap<string, number>;
  overrides: () => string;
  moves?: () => string;
  append: (row: TierOverrideRow) => void;
  now: () => string;
  knownnessThreshold: () => number;
}

function stateFor(deps: EditorTierDeps, date: string): TierPickerState {
  let opened: RhymeIndex | undefined;
  const open = () => (opened ??= deps.openIndex());
  const readout = readScheduledDay(open, deps.schedule(), date);
  const lists: DayLists =
    readout.outcome === "day"
      ? { answers: readout.answers, bonusWords: readout.bonusWords }
      : { answers: [], bonusWords: [] };

  return tierPickerState({
    date,
    lemmaCandidates: (word) => open().derivation.lemmaCandidates(word),
    lists,
    measured: deps.measured(),
    overrides: deps.overrides(),
    moves: deps.moves?.() ?? "",
    knownnessThreshold: deps.knownnessThreshold(),
  });
}

export function editorTierHandler(deps: EditorTierDeps) {
  return (req: IncomingMessage, res: ServerResponse, body: string): void => {
    const asked = editorDayRequest(req.url ?? "/", deps.today());
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    try {
      if ((req.method ?? "GET") === "GET") return sendJson(res, 200, stateFor(deps, asked.date));

      const judgement = tierWriteRequest(body);
      if (!judgement.ok) return sendJson(res, 400, { error: judgement.error });

      // A verdict picked without naming the lock keeps the word's own; only Unlock clears it.
      const locked =
        judgement.locked ?? standingLayers(deps.overrides(), "")(judgement.word).locked === true;
      sendJson(res, 200, record(deps, judgement.word, judgement.verdict, locked, asked.date));
    } catch (error) {
      relayCause(res, "Could not record that judgement", error);
    }
  };
}

export function editorTierSpec(deps: EditorTierDeps): EditorRouteSpec {
  return {
    path: EDITOR_TIER_PATH,
    verbs: ["GET", "POST"],
    refusal: "Read the picker with GET, record a judgement with POST.",
    cap: MAX_TIER_BODY_BYTES,
    handle: editorTierHandler(deps),
  };
}

/**
 * `measured` is the word's own prevalence row, never its lemma's: the file reads an empty one as
 * "no row at all", which is not a disagreement with the data (ADR-0015).
 */
function record(
  deps: EditorTierDeps,
  word: string,
  verdict: TierOverrideRow["verdict"],
  locked: boolean,
  date: string,
): TierWriteResult {
  const appended: TierOverrideRow = {
    word,
    verdict,
    measured: deps.measured().get(word) ?? null,
    decided: deps.now(),
    note: "",
    ...(locked ? { locked: true as const } : {}),
  };
  deps.append(appended);

  const state = stateFor(deps, date);
  const layersOf = layersFrom(
    new Map(state.standing.map((row) => [row.word, row])),
    new Set(state.moved ?? []),
  );
  const measured = deps.measured();
  const valueOf = (candidate: string): number | undefined =>
    layeredValue(layersOf(candidate), measured.get(candidate));

  return { state, appended, reach: reachOf(word, deps.openIndex(), valueOf) };
}

let norms: Map<string, number> | undefined;
export function measuredPrevalence(): ReadonlyMap<string, number> {
  norms ??= parsePrevalenceCsv(readFileSync(resolve(repoRoot, "data/prevalence.csv"), "utf8"));
  return norms;
}

export function editorTierPlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorTierSpec({
      schedule: data.schedule.read,
      openIndex: builtIndex,
      today: () => localCalendarDate(),
      measured: measuredPrevalence,
      overrides: data.tierOverrides.text,
      moves: data.tierMoves.text,
      append: (row) => data.tierOverrides.append([row]),
      now: () => new Date().toISOString(),
      knownnessThreshold: builtKnownnessThreshold,
    }),
  );
}
