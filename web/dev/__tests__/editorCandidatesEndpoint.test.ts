import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTestData } from "../../../src/__fixtures__/index.ts";
import type { Schedule } from "../../../src/schedule.ts";
import type { SupplementCandidate } from "../../../src/supplementCandidate.ts";
import { evidenceContextFrom } from "../../../src/supplementEvidence.ts";
import type { CandidateQueueContext } from "../../../scripts/editor/editorCandidates.ts";
import { openDataFiles, type DataFiles } from "../../../scripts/shared/dataFiles.ts";
import { editorCandidatesSpec } from "../editorCandidatesPlugin.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call } from "./routeCall.ts";

const DOCKED = "AA K T";

const SCHEDULE: Schedule = {
  startDate: "2026-09-01",
  band: { min: 1, max: 500 },
  days: [
    {
      date: "2026-09-02",
      weekday: "Wed",
      week: 1,
      seed: "shellshocked",
      rhymeKey: DOCKED,
      answerCount: 9,
      difficulty: 0.4,
    },
  ],
};

function jot(word: string, seedWord: string, timestamp: string): SupplementCandidate {
  return {
    word,
    seedWord,
    seedRhymeKey: DOCKED,
    reason: "does-not-rhyme",
    engineRespelling: null,
    timestamp,
  };
}

const QUEUE: SupplementCandidate[] = [
  jot("talked", "docked", "2026-08-01T12:00:00.000Z"),
  jot("undocked", "shellshocked", "2026-08-07T18:30:00.000Z"),
];

function context(): CandidateQueueContext {
  const raw = makeTestData();
  return {
    ...evidenceContextFrom({
      pronunciations: raw.pronunciations,
      words: raw.words,
      names: raw.names,
    }),
    isAnswer: () => true,
    today: "2026-08-01",
  };
}

let dir: string;
let data: DataFiles;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-queue-"));
  data = openDataFiles(dir);
  data.appeals.append(QUEUE);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function endpoint(overrides: Partial<Parameters<typeof editorCandidatesSpec>[0]> = {}) {
  const read: string[] = [];
  const handler = editorMiddleware(
    editorCandidatesSpec({
      data,
      schedule: () => {
        read.push("schedule");
        return SCHEDULE;
      },
      context: () => {
        read.push("context");
        return context();
      },
      ...overrides,
    }),
  );
  return { handler, read };
}

describe("the dev-only Candidate Queue endpoint", () => {
  it("answers a read with the whole readout, states already resolved", async () => {
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    expect(answered.status).toBe(200);
    expect(answered.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(answered.body)).toMatchObject({
      total: 2,
      outstanding: 1,
      newest: "2026-08-07T18:30:00.000Z",
      groups: [
        {
          rhymeKey: DOCKED,
          day: { date: "2026-09-02", weekday: "Wed", week: 1, seed: "shellshocked" },
          seedWords: ["docked", "shellshocked"],
          outstanding: 1,
          candidates: [
            { word: "talked", state: "resolved" },
            { word: "undocked", state: "addable" },
          ],
        },
      ],
    });
  });

  it("answers an empty queue rather than treating it as a failure", async () => {
    rmSync(data.appeals.path);
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    expect(answered.status).toBe(200);
    expect(JSON.parse(answered.body)).toEqual({
      groups: [],
      total: 0,
      outstanding: 0,
      newest: null,
      deferred: { entries: [], outstanding: 0 },
      unconfirmedRhymes: [],
    });
  });

  it("answers with the deferred readings beside the Candidates", async () => {
    data.deferredReadings.append([{
      word: "zorp",
      rhymeKey: DOCKED,
      reason: "agent-reading-failed-verification",
      proposed: ["Z", "AO1", "R", "P"],
      timestamp: "2026-08-12T21:00:00.000Z",
    }]);
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    expect(answered.status).toBe(200);
    expect(JSON.parse(answered.body)).toMatchObject({
      total: 2,
      deferred: {
        outstanding: 1,
        entries: [{ word: "zorp", rhymeKey: DOCKED, state: "proposed", proposed: ["Z", "AO1", "R", "P"] }],
      },
    });
  });

  it("carries a standing Decline through without deciding anything about it", async () => {
    data.declines.append([{ word: "undocked", rhymeKey: DOCKED }]);
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    const body = JSON.parse(answered.body) as { outstanding: number; groups: { candidates: { word: string; state: string }[] }[] };
    expect(body.groups[0]!.candidates.map((c) => [c.word, c.state])).toEqual([
      ["talked", "resolved"],
      ["undocked", "declined"],
    ]);
    expect(body.outstanding).toBe(0);
  });

  it("answers with the Judge's ruling, and with its Unconfirmed Rhymes less the demoted words", async () => {
    const listed = (word: string) =>
      ({ word, rhymeKey: "EY T", writer: "judge:claude-sonnet-5-5", ruling: "overrule", confidence: "high" }) as const;
    data.unconfirmedRhymes.append([listed("hat"), listed("bed")]);
    data.demotions.append([{ word: "bed", reason: "not-a-known-word" }]);
    data.judgeRulings.append([{
      date: "2026-08-08", word: "hat", rhymeKey: "EY T", seedWord: "ate", model: "claude-sonnet-5-5", knew: "overrule",
      verdict: "rhyme", reading: "HH EY1 T", confidence: "high", why: "stubbed", landed: "unconfirmed-rhyme",
    }]);
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    expect(JSON.parse(answered.body).unconfirmedRhymes).toMatchObject([
      { line: { word: "hat" }, judged: { reading: "HH EY1 T" } },
    ]);
  });

  it("answers anything but GET with this route's own refusal, reading nothing", async () => {
    const { handler, read } = endpoint();
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const answered = await call(handler, { method, url: "/" });

      expect(answered.status).toBe(405);
      expect(answered.headers["Allow"]).toBe("GET");
      expect(JSON.parse(answered.body)).toEqual({
        error: "Read the Candidate Queue with GET. Nothing on it is written from here.",
      });
      expect(answered.nexted).toBe(false);
    }
    expect(read).toEqual([]);
  });

  it("refuses a body over the cap without reading the queue", async () => {
    const { handler, read } = endpoint();
    const answered = await call(handler, {
      url: "/",
      body: "x".repeat(1024),
      headers: { "content-length": "1024" },
    });

    expect(answered.status).toBe(413);
    expect(answered.nexted).toBe(false);
    expect(read).toEqual([]);
  });

  it("relays a missing pinned source, remedy and all", async () => {
    const { handler } = endpoint({
      context: () => {
        throw new Error("ENOENT: no such file or directory, open '/repo/data/cmudict.dict'");
      },
    });
    const answered = await call(handler, { url: "/" });

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toBe(
      "Could not read the Candidate Queue: ENOENT: no such file or directory, " +
        "open '/repo/data/cmudict.dict'",
    );
  });

  it("relays an unreadable schedule artifact", async () => {
    const { handler } = endpoint({
      schedule: () => {
        throw new Error("/repo/data/schedule.json is not a readable schedule artifact.");
      },
    });
    const answered = await call(handler, { url: "/" });

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toBe(
      "Could not read the Candidate Queue: /repo/data/schedule.json is not a readable schedule artifact.",
    );
  });
});
