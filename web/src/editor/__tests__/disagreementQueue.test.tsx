// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { makeTestData } from "../../../../src/__fixtures__/index.ts";
import type { Schedule } from "../../../../src/schedule.ts";
import { candidateFromReport, type SupplementCandidate } from "../../../../src/supplementCandidate.ts";
import { evidenceContextFrom } from "../../../../src/supplementEvidence.ts";
import { readCandidateQueue } from "../../../../scripts/editor/editorCandidates.ts";
import { readScheduledDay } from "../../../../scripts/editor/editorDay.ts";
import {
  APPEAL_PATH,
  EDITOR_ADD_PATH,
  EDITOR_CANDIDATES_PATH,
  EDITOR_DAY_PATH,
  EDITOR_DEMOTION_PATH,
  EDITOR_STATUS_PATH,
  EDITOR_TIER_PATH,
} from "../../endpoints.ts";
import type { AddSubmitResult } from "../add.ts";
import { EditorApp } from "../EditorApp.tsx";
import { ATE, DATE, buildAteDayIndex, listsOf, stateFor } from "./ateDay.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = buildAteDayIndex();
const schedule: Schedule = {
  startDate: DATE,
  band: { min: 1, max: 500 },
  days: [
    {
      date: DATE,
      weekday: "Sun",
      week: 1,
      seed: ATE.seed,
      rhymeKey: ATE.key,
      answerCount: 2,
      difficulty: 0.5,
    },
  ],
};
const day = readScheduledDay(() => index, schedule, DATE);

const bedReadsElsewhere: AddSubmitResult = {
  outcome: {
    target: ATE.key,
    provenance: "test",
    seed: ATE.seed,
    words: [
      {
        outcome: "reads-on-another-key",
        word: "bed",
        readings: [{ phonemes: ["B", "EH1", "D"], key: "EH D" }],
      },
    ],
  },
  rebuilt: { ok: true },
  readout: day,
  seedWords: [],
};

let queued: SupplementCandidate[];

const candidateQueue = () =>
  readCandidateQueue(
    queued,
    schedule,
    [],
    { ...evidenceContextFrom(makeTestData()), isAnswer: () => true, today: DATE },
    [],
    { rulings: [], unconfirmed: "", demotedWords: new Set() },
  );

function record(body: BodyInit | null | undefined): Response {
  const report = candidateFromReport(JSON.parse(String(body)), `${DATE}T12:00:00.000Z`);
  if (!report.ok) return Response.json({ error: report.error }, { status: 400 });
  queued.push(report.candidate);
  return Response.json({ word: report.candidate.word }, { status: 201 });
}

const devServer = async (input: string, init?: RequestInit): Promise<Response> => {
  const path = input.split("?")[0];
  switch (path) {
    case EDITOR_DAY_PATH:
      return Response.json(day);
    case EDITOR_TIER_PATH:
      return Response.json(stateFor(index, listsOf(index, ATE), ""));
    case EDITOR_DEMOTION_PATH:
      return Response.json({ standing: [] });
    case EDITOR_STATUS_PATH:
      return Response.json({ index: { stale: false, reason: null, input: null }, written: [] });
    case EDITOR_CANDIDATES_PATH:
      return Response.json(candidateQueue());
    case EDITOR_ADD_PATH:
      return Response.json(bedReadsElsewhere);
    case APPEAL_PATH:
      return record(init?.body);
    default:
      throw new Error(`the test serves no ${path}`);
  }
};

let root: Root;

const press = (label: string) =>
  act(async () =>
    [...document.querySelectorAll("button")].find((button) => button.textContent === label)!.click(),
  );

const typeMissingWord = (word: string) =>
  act(async () => {
    const field = document.querySelector<HTMLInputElement>(".editor-add-field input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, word);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(async () => {
  queued = [];
  vi.stubGlobal("fetch", devServer);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<EditorApp />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it("puts a recorded disagreement on the Candidate Queue without a reload", async () => {
  await typeMissingWord("bed");
  await press("Queue");
  await press("Submit 1 word");
  await press("It does rhyme with ate — record that");
  await press("Candidate Queue");

  expect(document.querySelector(".editor-queue")!.textContent).toContain(
    "Ask an agent to correct bed",
  );
});
