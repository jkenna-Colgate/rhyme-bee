import { describe, expect, it } from "vitest";
import { supplementHandler } from "../supplementPlugin.ts";
import { callRoute as call } from "./routeCall.ts";

function endpoint(options: { append?: (line: string) => Promise<void> } = {}) {
  const queued: string[] = [];
  const handler = supplementHandler({
    append:
      options.append ??
      (async (line) => {
        queued.push(line);
      }),
  });
  return { handler, queued };
}

const REPORT = {
  word: "bluebeard",
  seedWord: "beard",
  seedRhymeKey: "IH R D",
  reason: "does-not-rhyme",
  engineRespelling: "BLOO-berd",
};

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

describe("the verbs it answers", () => {
  it("falls through on GET rather than answering, and writes nothing", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, { method: "GET" });

    expect(answered.nexted).toBe(true);
    expect(answered.status).toBe(0);
    expect(queued).toEqual([]);
  });

  it("falls through on DELETE too", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, { method: "DELETE", body: JSON.stringify(REPORT) });

    expect(answered.nexted).toBe(true);
    expect(queued).toEqual([]);
  });
});

describe("a report the endpoint accepts", () => {
  it("appends exactly one line and echoes the word back", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, post(REPORT));

    expect(answered.status).toBe(201);
    expect(JSON.parse(answered.body)).toEqual({ word: REPORT.word });
    expect(queued).toHaveLength(1);
  });

  it("queues one JSON Lines record, ending in a newline", async () => {
    const { handler, queued } = endpoint();
    await call(handler, post(REPORT));

    expect(queued[0]!.endsWith("\n")).toBe(true);
    expect(queued[0]!.trimEnd()).not.toContain("\n");
    expect(JSON.parse(queued[0]!)).toMatchObject(REPORT);
  });

  it("stamps the record with an instant the sender did not choose", async () => {
    const { handler, queued } = endpoint();
    const before = Date.now();
    await call(handler, post(REPORT));

    const stamped = JSON.parse(queued[0]!) as { timestamp: string };
    expect(Date.parse(stamped.timestamp)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(stamped.timestamp)).toBeLessThanOrEqual(Date.now());
  });
});

describe("what it refuses, and writes nothing for", () => {
  it("refuses a body that is not JSON at all", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, { method: "POST", body: "not json" });

    expect(answered.status).toBe(500);
    expect(queued).toEqual([]);
  });

  it("refuses a report missing a field the record needs", async () => {
    const { handler, queued } = endpoint();
    const { seedWord: _dropped, ...short } = REPORT;
    const answered = await call(handler, post(short));

    expect(answered.status).toBe(400);
    expect(JSON.parse(answered.body).error).toEqual(expect.any(String));
    expect(queued).toEqual([]);
  });

  it("refuses a report carrying a sixth field rather than trimming it", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, post({ ...REPORT, timestamp: "2026-08-09T00:00:00.000Z" }));

    expect(answered.status).toBe(400);
    expect(queued).toEqual([]);
  });

  it("refuses a word the validator does not take", async () => {
    const { handler, queued } = endpoint();
    const answered = await call(handler, post({ ...REPORT, word: "blue beard" }));

    expect(answered.status).toBe(400);
    expect(queued).toEqual([]);
  });

  it("answers 500 when the append fails, and does not claim the word landed", async () => {
    const { handler } = endpoint({
      append: () => Promise.reject(new Error("EACCES: data/supplement-candidates.jsonl")),
    });
    const answered = await call(handler, post(REPORT));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toContain("EACCES");
  });
});
