/**
 * Sets a word's Tier from the Editor's Pass: `GET` returns the standing verdicts
 * and the lemma walk behind each day word, `POST` appends one judgement and
 * returns the file's refreshed state. The file is append-only (ADR-0015), so a
 * verdict is on disk before it is on screen, and the screen's model is always
 * the file's.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parsePrevalenceCsv } from "../src/pipeline.ts";
import type { RhymeIndex } from "../src/rhymeIndex.ts";
import { localCalendarDate, type Schedule } from "../src/schedule.ts";
import { layeredValue, layersFrom, standingLayers, type TierOverrideRow } from "../src/tierOverride.ts";
import { readScheduledDay } from "../scripts/editorDay.ts";
import { EDITOR_TIER_PATH } from "./src/endpoints.ts";
import type { DayLists, TierPickerState, TierWriteResult } from "./src/editor/retier.ts";
import { builtIndex, builtKnownnessThreshold } from "./builtIndex.ts";
import { editorDayRequest } from "./editorDayRequest.ts";
import { readSchedule } from "./editorSchedule.ts";
import { reachOf, tierPickerState } from "./editorTierPayload.ts";
import { MAX_TIER_BODY_BYTES, tierWriteRequest } from "./editorTierRequest.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import { readOptional } from "./readOptional.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";
import { appendTierOverride, readTierOverrideText } from "./tierOverrideFile.ts";

/** Every unit test of this route appends to an array, never to `data/`. */
export interface EditorTierDeps {
  schedule: () => Schedule;
  /** Passed on unopened: a date outside the run costs no index read. */
  openIndex: () => RhymeIndex;
  /** The editor's own calendar date, from which "tomorrow" is taken. */
  today: () => string;
  /** The pinned prevalence norms, parsed and unpatched by any override. */
  measured: () => ReadonlyMap<string, number>;
  /** `data/tier-overrides.csv` as text; empty when no pass has ever written it. */
  overrides: () => string;
  /** `data/tier-moves.csv` as text, never written here; absent reads as nothing moved. */
  moves?: () => string;
  append: (row: TierOverrideRow) => void;
  /** When the judgement was made, as the file records it. */
  now: () => string;
  knownnessThreshold: () => number;
}

/** A date outside the run still gets the standing verdicts, with an empty lemma walk. */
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

/** Nothing touches the file until the verb, size, day and judgement checks have all passed. */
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
 * `measured` is the word's own prevalence row, never its lemma's: ADR-0015 reads
 * an empty `measured` as "no row at all", a population the file keeps apart from
 * a genuine disagreement with the data.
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

export const overridePath = resolve(repoRoot, "data/tier-overrides.csv");

/** Written only by `npm run tier:moves`. */
export const movesPath = resolve(repoRoot, "data/tier-moves.csv");

/** Parsed once: a pinned third-party source nothing here writes. */
let norms: Map<string, number> | undefined;
export function measuredPrevalence(): ReadonlyMap<string, number> {
  norms ??= parsePrevalenceCsv(readFileSync(resolve(repoRoot, "data/prevalence.csv"), "utf8"));
  return norms;
}

export function editorTierPlugin(): Plugin {
  return editorRoute(
    editorTierSpec({
      schedule: readSchedule,
      openIndex: builtIndex,
      today: () => localCalendarDate(),
      measured: measuredPrevalence,
      overrides: () => readTierOverrideText(overridePath),
      moves: () => readOptional(movesPath),
      append: (row) => appendTierOverride(overridePath, row),
      now: () => new Date().toISOString(),
      knownnessThreshold: builtKnownnessThreshold,
    }),
  );
}
