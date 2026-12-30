import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BatchSeed } from "../../../src/batch.ts";
import { savedRunAt, type BatchAsked, type BatchSettings } from "../savedRun.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-saved-run-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const RANGE: BatchAsked = { from: "2027-03-03", to: "2027-04-01" };
const SETTINGS: BatchSettings = {
  gate: { k: 1, n: 3 },
  offKeyRatio: 5,
  player: { id: "claude-opus-5-6", effort: "high" },
  judge: { id: "claude-sonnet-5-5", effort: "high" },
};
const block: BatchSeed[] = [{ date: "2027-03-03", seedWord: "ate", rhymeKey: "EY T", played: false }];
const STARTED = { date: "2026-12-29", run: 2, settings: SETTINGS, block };

describe("a Batch's saved run", () => {
  it("is not there for a Batch that has not started, and one started is resumed as it was last saved", () => {
    expect(savedRunAt(dir, RANGE).resume(SETTINGS)).toBeNull();

    const started = savedRunAt(dir, RANGE).start(STARTED);
    expect(started.resumed).toBe(false);
    started.progress.looks.finished = 1;
    started.save();

    const resumed = savedRunAt(dir, RANGE).resume(SETTINGS)!;
    expect(resumed.resumed).toBe(true);
    expect(resumed.progress).toEqual(started.progress);
    expect(resumed.progress).toMatchObject({ ...STARTED, looks: { finished: 1 } });
  });

  it("is written over nothing until it is first saved, and is gone once finished", () => {
    const run = savedRunAt(dir, RANGE).start(STARTED);
    expect(readdirSync(dir)).toEqual([]);
    run.save();
    expect(readdirSync(dir)).toHaveLength(1);
    run.finish();
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each<[string, BatchSettings, string]>([
    ["k", { ...SETTINGS, gate: { k: 2, n: 3 } }, "--k 1, not 2"],
    ["n", { ...SETTINGS, gate: { k: 1, n: 4 } }, "--n 3, not 4"],
    ["off-key ratio", { ...SETTINGS, offKeyRatio: 4 }, "--off-key-ratio 5, not 4"],
    ["Synthetic Player's model", { ...SETTINGS, player: { id: "claude-sonnet-5-5", effort: "high" } }, "the Synthetic Player claude-opus-5-6 at high effort, not claude-sonnet-5-5 at high effort"],
    ["Synthetic Player's effort", { ...SETTINGS, player: { id: "claude-opus-5-6", effort: "max" } }, "the Synthetic Player claude-opus-5-6 at high effort, not claude-opus-5-6 at max effort"],
    ["Judge's model", { ...SETTINGS, judge: { id: "claude-sonnet-5-6", effort: "high" } }, "the Judge claude-sonnet-5-5 at high effort, not claude-sonnet-5-6 at high effort"],
    ["Judge's effort", { ...SETTINGS, judge: { id: "claude-sonnet-5-5", effort: "low" } }, "the Judge claude-sonnet-5-5 at high effort, not claude-sonnet-5-5 at low effort"],
  ])("is refused with another %s, naming the run, the setting and the file, and stays as it was", (_, changed, why) => {
    savedRunAt(dir, RANGE).start(STARTED).save();
    const { path } = savedRunAt(dir, RANGE);
    const before = readFileSync(path, "utf8");

    const resume = () => savedRunAt(dir, RANGE).resume(changed);

    expect(resume).toThrow(why);
    expect(resume).toThrow("run 2, started 2026-12-29");
    expect(resume).toThrow(path);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("is refused, and kept, when it does not read", () => {
    const { path } = savedRunAt(dir, RANGE);
    writeFileSync(path, "half a fi");
    expect(() => savedRunAt(dir, RANGE).resume(SETTINGS)).toThrow(path);
    expect(readFileSync(path, "utf8")).toBe("half a fi");
  });

  it("still reads as last saved when a stop lands in the middle of a save", () => {
    const run = savedRunAt(dir, RANGE).start(STARTED);
    run.save();
    writeFileSync(`${savedRunAt(dir, RANGE).path}.part`, "half a fi");
    expect(savedRunAt(dir, RANGE).resume(SETTINGS)!.progress).toEqual(run.progress);
  });
});

describe("which Batch a saved run belongs to", () => {
  const pathOf = (asked: BatchAsked) => savedRunAt(dir, asked).path;
  const long = ["match", "squeeze", "body", "chance", "productive", "breach", "jump", "blunt", "cape", "plank", "fetid"];

  it("is never another Batch's: other dates, dates within them, named Seed Words, or a list that differs in its last word or a Rhyme Key", () => {
    const batches: BatchAsked[] = [
      RANGE,
      { from: "2027-03-03", to: "2027-03-31" },
      { from: "2027-03-04", to: "2027-04-01" },
      { seeds: ["ate"] },
      { seeds: ["ate", "hat"] },
      { seeds: ["tear=IH R"] },
      { seeds: ["tear=EH R"] },
      { seeds: long },
      { seeds: [...long.slice(0, -1), "hat"] },
    ];
    expect(new Set(batches.map(pathOf)).size).toBe(batches.length);
  });

  it("is the same one however its Seed Words are typed", () => {
    expect(pathOf({ seeds: ["Hat", "tear= IH R", "hat"] })).toBe(pathOf({ seeds: ["tear=IH R", "hat"] }));
  });
});
