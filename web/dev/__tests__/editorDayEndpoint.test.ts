import { describe, expect, it } from "vitest";
import type { RhymeIndex } from "../../../src/rhymeIndex.ts";
import type { Schedule } from "../../../src/schedule.ts";
import { editorDayRequest } from "../editorDayRequest.ts";
import { editorDaySpec } from "../editorDayPlugin.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call } from "./routeCall.ts";

const SCHEDULE: Schedule = {
  startDate: "2026-08-03",
  band: { min: 20, max: 120 },
  days: [
    {
      date: "2026-08-03",
      weekday: "Mon",
      week: 1,
      seed: "ate",
      rhymeKey: "EY T",
      answerCount: 2,
      difficulty: 0.5,
    },
    {
      date: "2026-08-04",
      weekday: "Tue",
      week: 1,
      seed: "unpinnable",
      rhymeKey: "AH B AH L",
      answerCount: 2,
      difficulty: 0.5,
    },
  ],
};

function stubIndex(): RhymeIndex {
  return {
    pinSeed(word: string, rhymeKey?: string) {
      if (word === "unpinnable") throw new Error(`No reading of "unpinnable" is ${rhymeKey}.`);
      return { word, rhymeKey: rhymeKey ?? "EY T" };
    },
    buildPuzzle() {
      return {
        seedRespelling: "AYT",
        answers: [
          { word: "eight", length: 5, knownness: 0.9 },
          { word: "sedate", length: 6, knownness: 0.2 },
        ],
        bonusWords: [{ word: "objurgate", length: 9, knownness: 0.01 }],
      };
    },
    rhymeKeysOf: (word: string) => (word === "unpinnable" ? ["AH N P IH N"] : []),
  } as unknown as RhymeIndex;
}

function endpoint(overrides: Partial<Parameters<typeof editorDaySpec>[0]> = {}) {
  const opened: string[] = [];
  const handler = editorMiddleware(
    editorDaySpec({
      schedule: () => SCHEDULE,
      openIndex: () => {
        opened.push("opened");
        return stubIndex();
      },
      today: () => "2026-08-02",
      ...overrides,
    }),
  );
  return { handler, opened };
}

describe("the dev-only day endpoint", () => {
  it("answers a read with the day the schedule holds", async () => {
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/?date=2026-08-03" });

    expect(answered.status).toBe(200);
    expect(answered.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(answered.body)).toMatchObject({
      outcome: "day",
      date: "2026-08-03",
      seed: "ate",
      seedRespelling: "AYT",
      rhymeKey: "EY T",
      answers: [
        { word: "eight", length: 5, knownness: 0.9 },
        { word: "sedate", length: 6, knownness: 0.2 },
      ],
      bonusWords: [{ word: "objurgate", length: 9, knownness: 0.01 }],
    });
  });

  it("opens on tomorrow when no date is named", async () => {
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/" });

    expect(JSON.parse(answered.body)).toMatchObject({ outcome: "day", date: "2026-08-03" });
  });

  it("names where the Schedule begins for a date outside it, without opening the index", async () => {
    const { handler, opened } = endpoint();
    const answered = await call(handler, { url: "/?date=2027-01-01" });

    expect(answered.status).toBe(200);
    expect(JSON.parse(answered.body)).toEqual({
      outcome: "not-scheduled",
      date: "2027-01-01",
      firstDate: "2026-08-03",
    });
    expect(opened).toEqual([]);
  });

  it("renders the schedule/index disagreement rather than failing the request", async () => {
    const { handler } = endpoint();
    const answered = await call(handler, { url: "/?date=2026-08-04" });

    expect(answered.status).toBe(200);
    expect(JSON.parse(answered.body)).toMatchObject({
      outcome: "unpinnable",
      seed: "unpinnable",
      scheduledRhymeKey: "AH B AH L",
      indexRhymeKeys: ["AH N P IH N"],
    });
  });

  it("answers anything but GET with this route's own refusal, reading nothing", async () => {
    const { handler, opened } = endpoint();
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const answered = await call(handler, { method, url: "/?date=2026-08-03" });

      expect(answered.status).toBe(405);
      expect(answered.headers["Allow"]).toBe("GET");
      expect(JSON.parse(answered.body)).toEqual({ error: "Read a day with GET." });
      expect(answered.nexted).toBe(false);
    }
    expect(opened).toEqual([]);
  });

  it("names a malformed date rather than reading a day for it", async () => {
    const { handler, opened } = endpoint();
    for (const date of ["tomorrow", "2026-8-3", "2026/08/03", "03-08-2026"]) {
      const answered = await call(handler, { url: `/?date=${encodeURIComponent(date)}` });

      expect(answered.status).toBe(400);
      expect(JSON.parse(answered.body).error).toMatch(/YYYY-MM-DD/);
    }
    expect(opened).toEqual([]);
  });

  it("relays a missing built index, remedy and all", async () => {
    const { handler } = endpoint({
      openIndex: () => {
        throw new Error(
          "No built Rhyme Index in /repo/dist-data. Run `npm run build:index` from the repo root.",
        );
      },
    });
    const answered = await call(handler, { url: "/?date=2026-08-03" });

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toBe(
      "Could not read 2026-08-03: No built Rhyme Index in /repo/dist-data. " +
        "Run `npm run build:index` from the repo root.",
    );
  });

  it("relays an unreadable schedule artifact", async () => {
    const { handler } = endpoint({
      schedule: () => {
        throw new Error("/repo/data/schedule.json is not a readable schedule artifact.");
      },
    });
    const answered = await call(handler, { url: "/?date=2026-08-03" });

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toBe(
      "Could not read 2026-08-03: /repo/data/schedule.json is not a readable schedule artifact.",
    );
  });
});

describe("which day a request asks for", () => {
  it("defaults to tomorrow, which is the day most likely to need reviewing", () => {
    expect(editorDayRequest("/", "2026-08-02")).toEqual({ ok: true, date: "2026-08-03" });
    expect(editorDayRequest("/", "2026-08-31")).toEqual({ ok: true, date: "2026-09-01" });
    expect(editorDayRequest("/", "2026-12-31")).toEqual({ ok: true, date: "2027-01-01" });
    expect(editorDayRequest("/", "2028-02-28")).toEqual({ ok: true, date: "2028-02-29" });
  });

  it("takes the named date, however the mount rewrote the URL", () => {
    for (const url of ["/?date=2026-08-20", "/api/editor/day?date=2026-08-20"]) {
      expect(editorDayRequest(url, "2026-08-02")).toEqual({ ok: true, date: "2026-08-20" });
    }
  });

  it("treats an empty date as none named, which is what a cleared field sends", () => {
    expect(editorDayRequest("/?date=", "2026-08-02")).toEqual({ ok: true, date: "2026-08-03" });
  });

  it("refuses anything that is not an ISO date", () => {
    for (const date of ["tomorrow", "2026-8-3", "2026/08/03", "2026-08-03T00:00:00Z"]) {
      const request = editorDayRequest(`/?date=${encodeURIComponent(date)}`, "2026-08-02");
      expect(request.ok).toBe(false);
    }
  });
});
