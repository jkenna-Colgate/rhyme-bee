import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RhymeKey } from "../../../src/phonology.ts";
import type { Schedule } from "../../../src/schedule.ts";
import { makeTestIndex, supplementOf } from "../../../src/__fixtures__/index.ts";
import type { RebuildResult } from "../../editor/rebuildResult.ts";
import { parseSupplement } from "../../../src/supplement.ts";
import { parseTierOverrides } from "../../../src/tierOverride.ts";
import { keepWrites, rebuildAfterSitting, sittingIndex, writeRuling, writtenInAnswerEntry, type Settled } from "../batchHunt.ts";
import { openDataFiles, type DataFiles } from "../../shared/dataFiles.ts";

const before = makeTestIndex();
const after = makeTestIndex({ supplement: supplementOf({ gate: "G EY1 T | G AE1 T" }) });
const ateKey = before.pinSeed("ate").rhymeKey;
const hatKey = before.pinSeed("hat").rhymeKey;

function builds(result: RebuildResult = { ok: true }) {
  let runs = 0;
  let built = false;
  return {
    runs: () => runs,
    rebuild: () => {
      runs++;
      if (result.ok) built = true;
      return result;
    },
    loadIndex: () => (built ? after : before),
  };
}

describe("what a keep that excepts a reading writes (#323)", () => {
  const p = (s: string) => s.split(" ");
  const held = (...readings: [string, string | null][]) => readings.map(([s, from]) => ({ pronunciation: p(s), madeFrom: from ? p(from) : null }));

  it("writes only the exception when the keep leaves the word's own readings as they are", () => {
    // acquittal's variant keeps its t, and the reading it was made from is held tapped: written back to the
    // supplement, that reading would make the variant again with a d, and the exception would name no reading.
    const acquittal = held(["AH0 K W IH1 D AH0 L", null], ["AH0 K W IH1 T L", "AH0 K W IH1 D AH0 L"]);
    expect(keepWrites(acquittal, { kind: "keep", readings: [p("AH0 K W IH1 D AH0 L")], excepted: [p("AH0 K W IH1 T L")] }))
      .toEqual({ rewrite: false, excepted: [p("AH0 K W IH1 T L")], notRemade: [] });
  });

  it("rewrites the readings and writes the exception when the keep changes them and the variant is made again as spelt", () => {
    const flower = held(["F L AW1 ER0", null], ["F L AW1 R", "F L AW1 ER0"]);
    expect(keepWrites(flower, { kind: "keep", readings: [p("F L AW1 ER0"), p("F L AA1 ER0")], excepted: [p("F L AW1 R")] }))
      .toEqual({ rewrite: true, excepted: [p("F L AW1 R")], notRemade: [] });
  });

  it("writes no exception the rewritten readings would leave naming nothing, and says which", () => {
    const acquittal = held(["AH0 K W IH1 D AH0 L", null], ["AH0 K W IH1 T L", "AH0 K W IH1 D AH0 L"]);
    expect(keepWrites(acquittal, { kind: "keep", readings: [p("AH0 K W IH1 D AH0 L"), p("AE1 K W IH0 T")], excepted: [p("AH0 K W IH1 T L")] }))
      .toEqual({ rewrite: true, excepted: [], notRemade: [p("AH0 K W IH1 T L")] });
  });

  it("excepts a given reading the keep leaves out when the readings kept would make it again", () => {
    const fire = held(["F AY1 ER0", null], ["F AY1 R", null]);
    expect(keepWrites(fire, { kind: "keep", readings: [p("F AY1 ER0")] })).toEqual({ rewrite: true, excepted: [p("F AY1 R")], notRemade: [] });
  });

  it("excepts an appended reading left out with the one it was made from, when another reading kept would make it", () => {
    // Glide-r makes the second reading from the first, and the syllabic consonant then makes the fourth from it.
    const fireman = held(
      ["F AY1 ER0 M AH0 N", null],
      ["F AY1 R M AH0 N", null],
      ["F AY1 ER0 M N", "F AY1 ER0 M AH0 N"],
      ["F AY1 R M N", "F AY1 R M AH0 N"],
    );
    const decision = { kind: "keep" as const, readings: [p("F AY1 ER0 M AH0 N")] };
    expect(keepWrites(fireman, { ...decision, excepted: [p("F AY1 ER0 M N")] }))
      .toEqual({ rewrite: true, excepted: [p("F AY1 R M AH0 N"), p("F AY1 ER0 M N"), p("F AY1 R M N")], notRemade: [] });
    expect(keepWrites(fireman, decision)).toEqual({ rewrite: true, excepted: [p("F AY1 R M AH0 N"), p("F AY1 R M N")], notRemade: [] });
  });

  it("writes no exception when every reading is kept, one appended to an appended reading included", () => {
    const fireman = held(
      ["F AY1 R M AH0 N", null],
      ["F AY1 R M N", "F AY1 R M AH0 N"],
      ["F AY1 ER0 M AH0 N", "F AY1 R M AH0 N"],
      ["F AY1 ER0 M N", "F AY1 R M N"],
    );
    expect(keepWrites(fireman, { kind: "keep", readings: [p("F AY1 R M AH0 N")] })).toEqual({ rewrite: true, excepted: [], notRemade: [] });
  });

  it("writes no exception for a given reading left out that a reading typed in its place normalises to", () => {
    // The build taps the typed t, so what it makes is a given reading, which an exception cannot take off.
    const data = held(["D EY1 D AH0", null], ["D AE1 D AH0", null]);
    expect(keepWrites(data, { kind: "keep", readings: [p("D EY1 D AH0"), p("D AE1 T AH0")] })).toEqual({ rewrite: true, excepted: [], notRemade: [] });
  });

  it("writes no exception for a given reading left out that nothing kept would make", () => {
    const tear = held(["T IH1 R", null], ["T EH1 R", null]);
    expect(keepWrites(tear, { kind: "keep", readings: [p("T IH1 R")] })).toEqual({ rewrite: true, excepted: [], notRemade: [] });
  });

  it("rewrites the readings as before when nothing is excepted", () => {
    const flower = held(["F L AW1 ER0", null], ["F L AW1 R", "F L AW1 ER0"]);
    expect(keepWrites(flower, { kind: "keep", readings: [p("F L AW1 ER0")] })).toEqual({ rewrite: true, excepted: [], notRemade: [] });
  });
});

describe("the index a ruling list item is shown on", () => {
  it("is the one the sitting started with, with no rebuild, for a word no reading was written for", () => {
    const build = builds();
    const index = sittingIndex(before, build, () => {});
    index.wroteReading("gate");
    expect(index.showing("hat")).toBe(before);
    expect(build.runs()).toBe(0);
  });

  it("is rebuilt once when a word comes up again after a reading was written for it", () => {
    const build = builds();
    const index = sittingIndex(before, build, () => {});
    index.wroteReading("gate");
    const shown = index.showing("gate");
    expect(shown.readingsOf("gate").map((r) => r.pronunciation.join(" "))).toContain("G AE1 T");
    expect(build.runs()).toBe(1);
    expect(index.showing("gate")).toBe(shown);
    expect(index.showing("hat")).toBe(shown);
    expect(build.runs()).toBe(1);
  });

  it("shows the word on the index it has when the rebuild fails, and says so", () => {
    const build = builds({ ok: false, error: "the Continuity check failed" });
    const said: string[] = [];
    const index = sittingIndex(before, build, (line) => said.push(line));
    index.wroteReading("gate");
    expect(index.showing("gate")).toBe(before);
    expect(said.join("\n")).toContain("the Continuity check failed");
    expect(said.join("\n")).toContain("data/supplement.csv");
  });

  it("does not try a failed rebuild again", () => {
    const build = builds({ ok: false, error: "the Continuity check failed" });
    const index = sittingIndex(before, build, () => {});
    index.wroteReading("gate");
    index.showing("gate");
    index.showing("gate");
    expect(build.runs()).toBe(1);
  });
});

function scheduleOf(days: { date: string; seed: string; rhymeKey: RhymeKey }[]): Schedule {
  return {
    startDate: days[0]!.date,
    band: { min: 1, max: 500 },
    days: days.map((day) => ({ ...day, weekday: "Tue" as const, week: 1, answerCount: 1, difficulty: 0.1 })),
  };
}

const undecided = (word: string): Settled["item"] => ({
  kind: "undecided",
  rhyme: { word, seedWord: "hat", rhymeKey: hatKey, knew: "overrule", confidence: "high", why: "", heard: null, reading: null },
});

const confirmedGate: Settled = {
  item: undecided("gate"),
  decision: { kind: "confirm", reading: ["G", "AE1", "T"] },
  wrote: "data/supplement.csv: gate G EY1 T; gate G AE1 T",
};
const declined: Settled = { item: undecided("cat"), decision: { kind: "decline" }, wrote: "data/declines.txt: cat AE T" };
const demoted: Settled = { item: undecided("cat"), decision: { kind: "demotion", reason: "proper-noun" }, wrote: "data/demotions.txt: cat proper-noun" };
const tiered: Settled = {
  item: { kind: "tier", untiered: { word: "cat", seedWord: "hat", rhymeKey: hatKey } },
  decision: { kind: "tier", tier: "bonus" },
  wrote: "data/tier-overrides.csv: cat bonus",
};
const unruled: Settled = { item: undecided("gate"), decision: { kind: "unruled" }, wrote: null };

const noSeed = scheduleOf([{ date: "2026-09-01", seed: "ate", rhymeKey: ateKey }]);
const gateDay = scheduleOf([{ date: "2026-09-04", seed: "gate", rhymeKey: ateKey }]);

describe("the rebuild at the end of the sitting", () => {
  it("runs once for a sitting that wrote readings, and the index then holds them", () => {
    const build = builds();
    const end = rebuildAfterSitting([confirmedGate, declined, unruled], { ...build, schedule: noSeed }, () => {});
    expect(build.runs()).toBe(1);
    expect(end.rebuilt).toEqual({ ok: true });
    expect(build.loadIndex().readingsOf("gate").map((r) => r.pronunciation.join(" "))).toContain("G AE1 T");
    expect(end.seedWordLines).toEqual([]);
  });

  it.each([["a Demotion", demoted], ["a Tier verdict", tiered]])("runs for %s, as it did before", (_, ruling) => {
    const build = builds();
    rebuildAfterSitting([ruling], { ...build, schedule: noSeed }, () => {});
    expect(build.runs()).toBe(1);
  });

  it("does not run for a sitting that wrote nothing the index is built from", () => {
    const build = builds();
    const said: string[] = [];
    const end = rebuildAfterSitting([declined, unruled], { ...build, schedule: gateDay }, (line) => said.push(line));
    expect(build.runs()).toBe(0);
    expect(end).toEqual({ rebuilt: null, seedWordLines: [] });
    expect(said).toEqual([]);
  });

  it("runs the Seed Word test on the rebuilt index for a reading written to a scheduled Seed Word", () => {
    const end = rebuildAfterSitting([confirmedGate], { ...builds(), schedule: gateDay }, () => {});
    // With the reading added, `gate` is heard two ways: on AE T it rhymes with `hat`, and on EY T it does not.
    expect(end.seedWordLines).toHaveLength(1);
    expect(end.seedWordLines[0]).toContain("2026-09-04, Seed Word gate");
    expect(end.seedWordLines[0]).toContain("seeds:test");
  });

  it("reports a failed rebuild, and that the Seed Word test could not run", () => {
    const build = builds({ ok: false, error: "the Continuity check failed" });
    const end = rebuildAfterSitting([confirmedGate], { ...build, schedule: gateDay }, () => {});
    expect(end.rebuilt).toEqual({ ok: false, error: "the Continuity check failed" });
    expect(end.seedWordLines).toEqual([expect.stringContaining("could not run")]);
  });
});

describe("writing a ruling to a data folder", () => {
  let dir: string;
  let data: DataFiles;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rhyme-bee-batch-"));
    data = openDataFiles(dir);
    const sources = { "cmudict.dict": "gate G EY1 T\n", "words.txt": "gate\ncat\n", "names.txt": "", "prevalence.csv": "Word,Prevalence\ncat,2.5\n" };
    for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, name), text);
    writeFileSync(data.supplement.path, supplementOf({ hat: "HH AE1 T" }));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const p = (s: string) => s.split(" ");
  const write = (item: Settled["item"], decision: Settled["decision"], held: Parameters<typeof keepWrites>[0] = []) =>
    writeRuling(item, decision, held, { data, today: "2026-12-29" });
  const newestRow = () => parseSupplement(data.supplement.text()).at(-1);

  it("joins a confirmed rhyme to the readings the word has on disk, twice in one sitting too", () => {
    expect(write(undecided("gate"), { kind: "confirm", reading: p("G AE1 T") })).toEqual({
      wrote: "data/supplement.csv: gate G EY1 T; gate G AE1 T",
      changedReadings: true,
      notRemade: [],
    });
    write(undecided("gate"), { kind: "confirm", reading: p("G IY1 T") });

    expect(newestRow()).toMatchObject({
      word: "gate",
      readings: [p("G EY1 T"), p("G AE1 T"), p("G IY1 T")],
      note: "Batch ruling, a rhyme the Judge left undecided (#293)",
    });
  });

  it("replaces every reading for a correction", () => {
    write(undecided("gate"), { kind: "correction", reading: p("G AE1 T") });

    expect(newestRow()).toMatchObject({ word: "gate", readings: [p("G AE1 T")] });
  });

  it("writes only the exception for a keep that leaves the given readings alone", () => {
    const before = data.supplement.text();
    const held = [{ pronunciation: p("F L AW1 ER0"), madeFrom: null }, { pronunciation: p("F L AW1 R"), madeFrom: p("F L AW1 ER0") }];
    const { wrote } = write(undecided("flower"), { kind: "keep", readings: [p("F L AW1 ER0")], excepted: [p("F L AW1 R")] }, held);

    expect(wrote).toBe("data/normalisation-exceptions.txt: flower F L AW1 R");
    expect(data.normalisationExceptions.text()).toBe("flower F L AW1 R\n");
    expect(data.supplement.text()).toBe(before);
  });

  it("writes a Demotion and a Decline each to its own file", () => {
    expect(write(undecided("cat"), { kind: "demotion", reason: "proper-noun" }).wrote).toBe("data/demotions.txt: cat proper-noun");
    expect(write(undecided("cat"), { kind: "decline" }).wrote).toBe(`data/declines.txt: cat ${hatKey}`);

    expect(data.demotions.text()).toBe("cat proper-noun\n");
    expect(data.declines.text()).toBe(`cat ${hatKey}\n`);
  });

  it("writes an unlocked Tier verdict, and never the word's prevalence", () => {
    write({ kind: "written-in-answer", written: { word: "cat", seedWord: "hat", rhymeKey: hatKey, knownness: 2.5 } }, { kind: "tier", tier: "bonus" });
    write({ kind: "tier", untiered: { word: "gate", seedWord: "hat", rhymeKey: hatKey } }, { kind: "tier", tier: "answer" });

    const note = `Batch 2026-12-29: written in on /${hatKey}/ for hat`;
    expect(parseTierOverrides(data.tierOverrides.text())).toEqual([
      { word: "cat", verdict: "bonus", decided: expect.any(String), note },
      { word: "gate", verdict: "answer-common", decided: expect.any(String), note },
    ]);
  });

  it("writes nothing for a word left unruled", () => {
    expect(write(undecided("cat"), { kind: "unruled" })).toEqual({ wrote: null, changedReadings: false, notRemade: [] });
    expect([data.demotions.text(), data.declines.text(), data.tierOverrides.text()]).toEqual(["", "", ""]);
  });
});

describe("a written-in word that scored, as the Batch report gives it", () => {
  const entry = (knownness: number) =>
    writtenInAnswerEntry({
      written: { word: "cat", seedWord: "hat", rhymeKey: hatKey, knownness },
      decision: { kind: "leave" },
      wrote: null,
    }, 1);

  it("says which side of the Answer line the word fell on, and not its prevalence", () => {
    expect(entry(2.5)).toEqual({
      word: "cat", seedWord: "hat", rhymeKey: hatKey, knownness: "at-or-above-answer-line", decision: { kind: "leave" }, wrote: null,
    });
    expect(entry(0.5).knownness).toBe("below-answer-line");
  });

  it("puts a word on the line with the Answers", () => {
    expect(entry(1).knownness).toBe("at-or-above-answer-line");
  });
});
