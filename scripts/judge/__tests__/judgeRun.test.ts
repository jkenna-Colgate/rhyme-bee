import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supplementOf } from "../../../src/__fixtures__/index.ts";
import { classifyRuling, type RhymeRuling, type WordhoodRuling } from "../../../src/judge.ts";
import type { ScheduleDay } from "../../../src/schedule.ts";
import { DEFAULT_SCORING_CONFIG } from "../../../src/scoring.ts";
import { parseSupplement } from "../../../src/supplement.ts";
import { parseUnconfirmedRhymes } from "../../../src/unconfirmedRhymes.ts";
import { judgeReportStem, landJudgeLeg, noCalls, readRulings, scheduledKey, type JudgedItem, type JudgeLeg } from "../judgeRun.ts";
import { nextRun } from "../modelCall.ts";
import { openDataFiles, type DataFiles } from "../../shared/dataFiles.ts";

const SCHEDULED: ScheduleDay = { date: "2026-08-03", weekday: "Mon", week: 1, seed: "zeep", rhymeKey: "IY P", answerCount: 30, difficulty: 0.1 };

let dir: string;
let data: DataFiles;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-judge-"));
  data = openDataFiles(dir);
  writeFileSync(data.supplement.path, supplementOf({ hat: "HH AE1 T" }));
  data.schedule.deal({ startDate: "2026-08-03", scoring: DEFAULT_SCORING_CONFIG, days: [SCHEDULED] });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function judged(word: string, ask: "missing-reading" | "overrule", reading: string | null, verdict: WordhoodRuling["verdict"] = "word"): JudgedItem {
  const ruling: RhymeRuling = { verdict: reading ? "rhyme" : "no-rhyme", reading, confidence: "high", why: "stubbed" };
  const wordhood: WordhoodRuling = { word, verdict, confidence: "high", why: "stubbed" };
  return {
    word, seedWord: "ate", rhymeKey: "EY T", question: { ask }, ruling, wordhood,
    classification: classifyRuling(ask, ruling, "EY T", wordhood),
  };
}

const leg = (...items: JudgedItem[]): JudgeLeg => ({ items, calls: noCalls(), answeredBy: [] });
const RUN = { model: "claude-sonnet-5-5", date: "2026-12-29" };

describe("naming a Judge run report", () => {
  const SONNET = { id: "claude-sonnet-5-5", effort: "high" } as const;

  it("names it after the file of Candidates and the model id, without the effort", () => {
    expect(judgeReportStem("C:\\lists\\words.json", SONNET)).toBe("judge.words.claude-sonnet-5-5");
    expect(judgeReportStem("lists/words.json", SONNET)).toBe("judge.words.claude-sonnet-5-5");
  });

  it("counts the reports already committed for that file", () => {
    expect(nextRun(judgeReportStem("session-records-2026-12.json", SONNET))).toBeGreaterThan(1);
  });
});

describe("landing the Judge's rulings in a data folder", () => {
  it("writes each ruling to the file it earns, and records them all", () => {
    landJudgeLeg(leg(
      judged("gleeb", "missing-reading", "G L EY1 T"),
      judged("zorp", "overrule", "Z EY1 T"),
      judged("kate", "missing-reading", "K EY1 T", "name"),
      judged("blurn", "overrule", null),
    ), { ...RUN, data });

    expect(parseSupplement(data.supplement.text()).map((r) => [r.word, r.by, r.date])).toEqual([
      ["hat", expect.any(String), expect.any(String)],
      ["gleeb", "judge", "2026-12-29"],
    ]);
    expect(parseUnconfirmedRhymes(data.unconfirmedRhymes.text()).entries).toMatchObject([{ word: "zorp", rhymeKey: "EY T" }]);
    expect(readRulings(data).map((r) => [r.word, r.landed])).toEqual([
      ["gleeb", "reading"],
      ["zorp", "unconfirmed-rhyme"],
      ["kate", "suggested-demotion"],
      ["blurn", "nothing"],
    ]);
    expect(data.demotions.text()).toBe("");
  });

  it("records a ruling on a Seed Word the folder's Schedule holds, and does not list it", () => {
    landJudgeLeg(leg(judged("zeep", "overrule", "Z EY1 T"), judged("zorp", "overrule", "Z EY1 T")), { ...RUN, data });

    expect(parseUnconfirmedRhymes(data.unconfirmedRhymes.text()).entries.map((e) => e.word)).toEqual(["zorp"]);
    expect(readRulings(data).map((r) => [r.word, r.heldBack])).toEqual([["zeep", "scheduled-seed-word"], ["zorp", undefined]]);
  });

  it("writes nothing when the folder has no Schedule to check against", () => {
    rmSync(data.schedule.path);

    expect(() => landJudgeLeg(leg(judged("zorp", "overrule", "Z EY1 T")), { ...RUN, data })).toThrow("schedule.json");
    expect([data.unconfirmedRhymes.text(), data.judgeRulings.text()]).toEqual(["", ""]);
  });

  it("writes nothing for a leg with no rulings", () => {
    const before = data.supplement.text();
    landJudgeLeg(leg(), { ...RUN, data });

    expect(data.supplement.text()).toBe(before);
    expect([data.unconfirmedRhymes.text(), data.judgeRulings.text()]).toEqual(["", ""]);
  });
});

describe("a Seed Word's scheduled Rhyme Key", () => {
  it("is the one its day holds in the folder's Schedule, and none without a day", () => {
    expect([scheduledKey("zeep", data), scheduledKey("ate", data)]).toEqual(["IY P", undefined]);
  });
});

describe("reading the Judge's rulings back", () => {
  it("names a line that does not read, and keeps the rest", () => {
    landJudgeLeg(leg(judged("blurn", "overrule", null)), { ...RUN, data });
    writeFileSync(data.judgeRulings.path, `${data.judgeRulings.text()}not json\n`);
    const said = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(readRulings(data).map((r) => r.word)).toEqual(["blurn"]);
    expect(said).toHaveBeenCalledWith(expect.stringContaining("not json"));
    said.mockRestore();
  });
});
