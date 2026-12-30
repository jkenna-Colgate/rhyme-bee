import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Derivation, IndexDataSource } from "../../src/derivation.ts";
import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import { respell } from "../../src/respelling.ts";
import type { PuzzleFacts, Schedule } from "../../src/schedule.ts";
import type { EvidenceContext, WordEvidence } from "../../src/supplementEvidence.ts";
import { makeTestIndex } from "../../src/__fixtures__/index.ts";
import type { ScheduledDayReadout } from "../editorDay.ts";
import {
  applyCorrection,
  correctionLines,
  daysOnKeys,
  movementOf,
  proposeCorrection,
  readingsToWrite,
  writeCorrection,
} from "../editorCorrection.ts";

function context(overrides: {
  pronunciations?: [string, Pronunciation[]][];
  words?: string[];
  names?: string[];
} = {}): EvidenceContext {
  const pronunciations = new Map(overrides.pronunciations ?? []);
  const words = new Set(overrides.words ?? []);
  const names = new Set(overrides.names ?? []);
  const derivation = new Derivation(new IndexDataSource({ words, pronunciations }));
  return { pronunciations, words, names, derivation };
}

const TARGET: RhymeKey = "EY T";

// `cat` is read, but not on the target: the correction case. `gate` already reaches it, and `gleeb` has
// no reading.
const ctx = context({
  pronunciations: [
    ["cat", [["K", "AE1", "T"]]],
    ["gate", [["G", "EY1", "T"]]],
  ],
  words: ["cat", "gate"],
});

const unreachable = vi.fn(async ({ word }: WordEvidence): Promise<Pronunciation | null> => {
  throw new Error(`agent should not have been asked about "${word}"`);
});

describe("proposeCorrection", () => {
  it("hands the agent the evidence record, existing readings included", async () => {
    const author = vi.fn(async () => ["K", "EY1", "T"] as Pronunciation);
    await proposeCorrection("cat", TARGET, ctx, author);
    expect(author).toHaveBeenCalledWith(
      expect.objectContaining({
        word: "cat",
        target: TARGET,
        direct: [{ phonemes: ["K", "AE1", "T"], key: "AE T" }],
      }),
    );
  });

  it("shows the proposal beside the engine's reading, with its key and respelling", async () => {
    const author = vi.fn(async () => ["K", "EY1", "T"] as Pronunciation);
    const outcome = await proposeCorrection("cat", TARGET, ctx, author);
    expect(outcome).toEqual({
      outcome: "proposed",
      word: "cat",
      target: TARGET,
      current: [{ phonemes: ["K", "AE1", "T"], key: "AE T" }],
      phonemes: ["K", "EY1", "T"],
      key: "EY T",
      respelling: respell(["K", "EY1", "T"]),
      reaches: true,
    });
  });

  it("reports a proposal that misses the target rather than refusing it", async () => {
    const author = vi.fn(async () => ["K", "AA1", "T"] as Pronunciation);
    const outcome = await proposeCorrection("cat", TARGET, ctx, author);
    expect(outcome).toMatchObject({
      outcome: "proposed",
      phonemes: ["K", "AA1", "T"],
      key: "AA T",
      reaches: false,
    });
  });

  it("reports an agent that did not answer, having written nothing", async () => {
    const outcome = await proposeCorrection("cat", TARGET, ctx, async () => null);
    expect(outcome).toEqual({
      outcome: "agent-unavailable",
      word: "cat",
      target: TARGET,
      current: [{ phonemes: ["K", "AE1", "T"], key: "AE T" }],
    });
  });

  it("never asks about a word that already reaches the target", async () => {
    const outcome = await proposeCorrection("gate", TARGET, ctx, unreachable);
    expect(outcome).toEqual({
      outcome: "nothing-to-correct",
      word: "gate",
      target: TARGET,
      current: [{ phonemes: ["G", "EY1", "T"], key: "EY T" }],
      rhymesDirectly: true,
    });
  });

  it("never asks about a word the engine has no reading for — that is an add", async () => {
    const outcome = await proposeCorrection("gleeb", TARGET, ctx, unreachable);
    expect(outcome).toEqual({
      outcome: "nothing-to-correct",
      word: "gleeb",
      target: TARGET,
      current: [],
      rhymesDirectly: false,
    });
  });
});

describe("what replace and join write", () => {
  const current: Pronunciation[] = [["G", "EY1", "T"]];
  const proposed: Pronunciation = ["G", "AE1", "T"];

  it("writes one reading for a replace, standing in place of the engine's", () => {
    expect(readingsToWrite(current, proposed, "replace")).toEqual([["G", "AE1", "T"]]);
  });

  it("writes both for a join, the engine's first", () => {
    expect(readingsToWrite(current, proposed, "join")).toEqual([
      ["G", "EY1", "T"],
      ["G", "AE1", "T"],
    ]);
  });

  it("writes a replace that keeps readings as those it keeps, then the proposal, each once (#292)", () => {
    expect(readingsToWrite(current, proposed, "replace", [["G", "EY1", "T"], ["G", "IH1", "T"]])).toEqual([
      ["G", "EY1", "T"],
      ["G", "IH1", "T"],
      ["G", "AE1", "T"],
    ]);
    expect(readingsToWrite(current, ["G", "EY1", "T"], "replace", [["G", "EY1", "T"]])).toEqual([["G", "EY1", "T"]]);
  });

  it("writes a join's reading once when the engine already holds it", () => {
    expect(readingsToWrite(current, ["G", "EY1", "T"], "join")).toEqual([["G", "EY1", "T"]]);
  });

  it("spells a join as alternate-pronunciation entries and nothing new", () => {
    const text = correctionLines({
      word: "gate",
      mode: "join",
      target: "AE T",
      readings: [
        ["G", "EY1", "T"],
        ["G", "AE1", "T"],
      ],
    });
    const entries = text.split("\n").filter((line) => !line.startsWith("#"));
    expect(entries).toEqual(["gate G EY1 T", "gate(2) G AE1 T"]);
  });

  it("spells a replace as the one entry the supplement has always written", () => {
    const text = correctionLines({
      word: "gate",
      mode: "replace",
      target: "AE T",
      readings: [["G", "AE1", "T"]],
    });
    expect(text.split("\n").filter((line) => !line.startsWith("#"))).toEqual(["gate G AE1 T"]);
  });
});

describe("a word corrected by join, through a real build", () => {
  const joined = makeTestIndex({
    supplement: correctionLines({
      word: "gate",
      mode: "join",
      target: "AE T",
      readings: [
        ["G", "EY1", "T"],
        ["G", "AE1", "T"],
      ],
    }),
  });

  const replaced = makeTestIndex({
    supplement: correctionLines({
      word: "gate",
      mode: "replace",
      target: "AE T",
      readings: [["G", "AE1", "T"]],
    }),
  });

  function membersOf(index: ReturnType<typeof makeTestIndex>, seed: string): string[] {
    const puzzle = index.buildPuzzle(index.pinSeed(seed));
    return [...puzzle.answers, ...puzzle.bonusWords].map((entry) => entry.word);
  }

  it("holds both Rhyme Keys for the word", () => {
    expect(joined.rhymeKeysOf("gate").sort()).toEqual(["AE T", "EY T"]);
  });

  it("is accepted on either pronunciation — it is in both Puzzles", () => {
    expect(membersOf(joined, "ate")).toContain("gate");
    expect(membersOf(joined, "hat")).toContain("gate");
  });

  it("a replace moves the word instead, which is what makes the choice matter", () => {
    expect(replaced.rhymeKeysOf("gate")).toEqual(["AE T"]);
    expect(membersOf(replaced, "hat")).toContain("gate");
    expect(membersOf(replaced, "ate")).not.toContain("gate");
  });
});

describe("a replace that keeps several readings, through a real build (#292)", () => {
  // As CMUdict gives them. The replace should drop the one said without its T.
  const upstream: Pronunciation[] = [
    ["IH0", "N", "V", "AY2", "R", "AH0", "N", "M", "EH1", "N", "T", "AH0", "L"],
    ["IH0", "N", "V", "AY2", "R", "AH0", "N", "M", "EH1", "N", "AH0", "L"],
  ];
  const kept = makeTestIndex({
    pronunciations: [["environmental", upstream]],
    supplement: correctionLines({
      word: "environmental",
      mode: "replace",
      target: "EH N AH L",
      readings: [
        ["IH0", "N", "V", "AY2", "R", "AH0", "N", "M", "EH1", "N", "T", "AH0", "L"],
        ["EH0", "N", "V", "AY2", "R", "AH0", "N", "M", "EH1", "N", "T", "AH0", "L"],
      ],
    }),
  });

  it("holds exactly the readings kept, and what Normalisation appends to them", () => {
    expect(kept.readingsOf("environmental").map((r) => `${r.pronunciation.join(" ")}${r.generated ? " (appended)" : ""}`)).toEqual([
      "IH0 N V AY2 R AH0 N M EH1 N T AH0 L",
      "EH0 N V AY2 R AH0 N M EH1 N T AH0 L",
      "IH0 N V AY2 R AH0 N M EH1 N T L (appended)",
      "EH0 N V AY2 R AH0 N M EH1 N T L (appended)",
    ]);
  });
});

describe("the days a correction is rechecked over", () => {
  const schedule = scheduleOf([
    { date: "2026-09-01", seed: "ate", rhymeKey: "EY T" },
    { date: "2026-09-02", seed: "hat", rhymeKey: "AE T" },
    { date: "2026-09-03", seed: "bed", rhymeKey: "EH D" },
  ]);

  it("takes the days on the union of the keys, and no others", () => {
    expect(daysOnKeys(schedule, ["EY T", "AE T"], "2026-08-31").map((day) => day.date)).toEqual([
      "2026-09-01",
      "2026-09-02",
    ]);
  });

  it("takes no day for a key the schedule never dealt", () => {
    expect(daysOnKeys(schedule, ["UW L"], "2026-08-31")).toEqual([]);
  });

  it("names each day by its next date on or after today, once the first lap has gone (#257)", () => {
    const week = scheduleOf(
      ["ate", "hat", "bed", "a", "b", "c", "d"].map((seed, i) => ({
        date: `2026-09-0${i + 1}`,
        seed,
        rhymeKey: ["EY T", "AE T", "EH D"][i] ?? `K${i}`,
      })),
    );
    const looping = { ...week, lapStart: "2026-09-01" };
    expect(daysOnKeys(looping, ["EY T", "AE T"], "2026-09-02").map((day) => day.date)).toEqual([
      "2026-09-08",
      "2026-09-02",
    ]);
    // This one does not loop, so a past day is never played again.
    expect(daysOnKeys(week, ["EY T", "AE T"], "2026-09-02").map((day) => day.date)).toEqual([
      "2026-09-02",
    ]);
  });
});

describe("what counts as a day having moved", () => {
  const day = { date: "2026-09-01", seed: "ate", rhymeKey: "EY T" };
  const facts: PuzzleFacts = { answerCount: 3, maxScore: 20, difficulty: 0.25 };

  it("is unmoved when the figures and the lists are the same", () => {
    const readout = dayReadout({ facts, answers: ["late"], bonusWords: [] });
    expect(movementOf("gate", day, readout, readout).moved).toBe(false);
  });

  it("moves when a figure moves", () => {
    const before = dayReadout({ facts, answers: ["late"], bonusWords: [] });
    const after = dayReadout({
      facts: { ...facts, answerCount: 4 },
      answers: ["late", "gate"],
      bonusWords: [],
    });
    expect(movementOf("gate", day, before, after)).toMatchObject({
      moved: true,
      heldBefore: false,
      heldAfter: true,
      before: facts,
      after: { answerCount: 4 },
    });
  });

  it("moves when the word arrives as a Bonus Word, which moves no figure at all", () => {
    const before = dayReadout({ facts, answers: ["late"], bonusWords: [] });
    const after = dayReadout({ facts, answers: ["late"], bonusWords: ["gate"] });
    expect(movementOf("gate", day, before, after)).toMatchObject({
      moved: true,
      heldBefore: false,
      heldAfter: true,
    });
  });

  it("names the day from the schedule even when neither side would read", () => {
    expect(movementOf("gate", day, null, null)).toEqual({
      date: "2026-09-01",
      seed: "ate",
      rhymeKey: "EY T",
      before: null,
      after: null,
      heldBefore: false,
      heldAfter: false,
      moved: false,
    });
  });
});

describe("applyCorrection", () => {
  let dir: string;
  let supplementPath: string;

  beforeEach(() => {
    // A correction given no `supplementPath` is written to the repository's own `data/supplement.dict`.
    dir = mkdtempSync(join(tmpdir(), "rhyme-bee-correction-"));
    supplementPath = join(dir, "supplement.dict");
    writeFileSync(supplementPath, "# a committed supplement\n");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const before = makeTestIndex();
  const ateKey = before.pinSeed("ate").rhymeKey;
  const hatKey = before.pinSeed("hat").rhymeKey;

  const schedule = scheduleOf([
    { date: "2026-09-01", seed: "ate", rhymeKey: ateKey },
    { date: "2026-09-02", seed: "hat", rhymeKey: hatKey },
    { date: "2026-09-03", seed: "bed", rhymeKey: before.pinSeed("bed").rhymeKey },
  ]);

  function deps(joinLines: string) {
    let rebuilt = false;
    const after = makeTestIndex({ supplement: joinLines });
    return {
      context: () => context({ pronunciations: [["gate", [["G", "EY1", "T"]]]], words: ["gate"] }),
      schedule: () => schedule,
      today: () => "2026-08-31",
      openIndex: () => (rebuilt ? after : before),
      rebuild: async () => {
        rebuilt = true;
        return { ok: true as const };
      },
      supplementPath,
    };
  }

  const joinAsk = {
    word: "gate",
    target: hatKey,
    phonemes: ["G", "AE1", "T"] as Pronunciation,
    mode: "join" as const,
  };

  it("writes the correction to the supplement, comment and alternates included", async () => {
    await applyCorrection(joinAsk, deps(correctionLines({
      word: "gate",
      mode: "join",
      target: hatKey,
      readings: [["G", "EY1", "T"], ["G", "AE1", "T"]],
    })));
    const written = readFileSync(supplementPath, "utf8");
    expect(written).toContain("gate G EY1 T");
    expect(written).toContain("gate(2) G AE1 T");
    expect(written).toContain("joins the engine's reading as an alternate");
  });

  it("rechecks the union of the word's keys before and after", async () => {
    const result = await applyCorrection(joinAsk, deps(correctionLines({
      word: "gate",
      mode: "join",
      target: hatKey,
      readings: [["G", "EY1", "T"], ["G", "AE1", "T"]],
    })));
    expect(result.keysBefore).toEqual([ateKey]);
    expect(result.keysAfter).toEqual([ateKey, hatKey]);
    expect(result.rechecked).toEqual([ateKey, hatKey]);
    // The third day is on neither key.
    expect(result.days.map((day) => day.date)).toEqual(["2026-09-01", "2026-09-02"]);
  });

  it("reports which day moved and which did not", async () => {
    const result = await applyCorrection(joinAsk, deps(correctionLines({
      word: "gate",
      mode: "join",
      target: hatKey,
      readings: [["G", "EY1", "T"], ["G", "AE1", "T"]],
    })));
    const moved = result.days.find((day) => day.date === "2026-09-02")!;
    const unmoved = result.days.find((day) => day.date === "2026-09-01")!;
    expect(moved).toMatchObject({ seed: "hat", heldBefore: false, heldAfter: true, moved: true });
    expect(unmoved).toMatchObject({ seed: "ate", heldBefore: true, heldAfter: true, moved: false });
  });

  it("writes one reading for a replace, and reports the key it moved to", async () => {
    const result = await applyCorrection(
      { ...joinAsk, mode: "replace" },
      deps(correctionLines({
        word: "gate",
        mode: "replace",
        target: hatKey,
        readings: [["G", "AE1", "T"]],
      })),
    );
    expect(result.written).toEqual([["G", "AE1", "T"]]);
    expect(result.keysBefore).toEqual([ateKey]);
    expect(result.keysAfter).toEqual([hatKey]);
    expect(readFileSync(supplementPath, "utf8")).not.toContain("gate(2)");
  });

  it("writes an honest reading for a word the engine reads not at all", async () => {
    let rebuilt = false;
    const result = await applyCorrection(
      { word: "gleeb", target: ateKey, phonemes: ["G", "L", "IY1", "B"], mode: "replace" },
      {
        context: () => context({}),
        schedule: () => schedule,
        today: () => "2026-08-31",
        openIndex: () => before,
        rebuild: async () => {
          rebuilt = true;
          return { ok: true as const };
        },
        supplementPath,
      },
    );
    expect(rebuilt).toBe(true);
    expect(result.written).toEqual([["G", "L", "IY1", "B"]]);
    expect(result.keysBefore).toEqual([]);
    expect(result.keysAfter).toEqual(["IY B"]);
    expect(readFileSync(supplementPath, "utf8")).toContain("gleeb G L IY1 B");
    // No scheduled day is on `IY B`.
    expect(result.days).toEqual([]);
  });

  it("runs the Seed Word test when it gives a scheduled Seed Word a reading", async () => {
    const lines = correctionLines({
      word: "gate",
      mode: "join",
      target: hatKey,
      readings: [["G", "EY1", "T"], ["G", "AE1", "T"]],
    });
    const gateDay = scheduleOf([{ date: "2026-09-04", seed: "gate", rhymeKey: ateKey }]);
    const result = await applyCorrection(joinAsk, { ...deps(lines), schedule: () => gateDay });
    // Joined, `gate` is heard two ways: on AE T it rhymes with `hat`, which EY T does not.
    expect(result.seedWords).toEqual([
      expect.objectContaining({ date: "2026-09-04", seed: "gate", passes: false }),
    ]);
  });

  it("runs no Seed Word test for a word no day holds as its Seed Word", async () => {
    const result = await applyCorrection(joinAsk, deps(""));
    expect(result.seedWords).toEqual([]);
  });

  it("says the test could not run when the rebuild failed, rather than testing the old index", async () => {
    const gateDay = scheduleOf([{ date: "2026-09-04", seed: "gate", rhymeKey: ateKey }]);
    const result = await applyCorrection(joinAsk, {
      ...deps(""),
      schedule: () => gateDay,
      rebuild: async () => ({ ok: false as const, error: "npm run build:index exited 1." }),
    });
    expect(result.seedWords).toBeNull();
  });

  it("names where the correction was approved in the supplement's comment", async () => {
    await applyCorrection({ ...joinAsk, mode: "replace" }, { ...deps(""), source: "batch" });
    const written = readFileSync(supplementPath, "utf8");
    expect(written).toContain("correction approved on a Batch's No False Accepts ruling list");
    expect(written).not.toContain("approved in the Editor's Pass");
  });

  it("names a rhyme the Judge left undecided, confirmed in a Batch's sitting, as its own approval", async () => {
    await applyCorrection(joinAsk, { ...deps(""), source: "batch-undecided" });
    const written = readFileSync(supplementPath, "utf8");
    expect(written).toContain("correction approved on a Batch's ruling list, confirming a rhyme the Judge left undecided (#293)");
    expect(written).not.toContain("No False Accepts");
  });

  it("repairs a supplement whose last newline was trimmed rather than fusing onto it", async () => {
    writeFileSync(supplementPath, "# a hand edit that lost its newline\nhat HH AE1 T");
    await applyCorrection(joinAsk, deps(""));
    const lines = readFileSync(supplementPath, "utf8").split("\n");
    expect(lines).toContain("hat HH AE1 T");
    expect(lines).toContain("gate G EY1 T");
  });
});

function scheduleOf(days: { date: string; seed: string; rhymeKey: RhymeKey }[]): Schedule {
  return {
    startDate: days[0]!.date,
    band: { min: 1, max: 500 },
    // Not the real figures: a day that has drifted is still read, and this suite asserts only on movement.
    days: days.map((day) => ({
      ...day,
      weekday: "Tue" as const,
      week: 1,
      answerCount: 1,
      difficulty: 0.1,
    })),
  };
}

function dayReadout({
  facts,
  answers,
  bonusWords,
}: {
  facts: PuzzleFacts;
  answers: string[];
  bonusWords: string[];
}): ScheduledDayReadout {
  const word = (w: string) => ({ word: w, length: w.length, knownness: 2 });
  return {
    outcome: "day",
    date: "2026-09-01",
    weekday: "Tue",
    week: 1,
    seed: "ate",
    seedRespelling: "ayt",
    rhymeKey: "EY T",
    facts,
    drift: {
      date: "2026-09-01",
      weekday: "Tue",
      seed: "ate",
      rhymeKey: "EY T",
      weekdayBand: null,
      sizeBand: { min: 1, max: 500 },
      recorded: { answerCount: facts.answerCount, difficulty: facts.difficulty },
      recomputed: facts,
      drifted: false,
      reasons: [],
    },
    answers: answers.map(word),
    bonusWords: bonusWords.map(word),
  };
}

describe("writeCorrection", () => {
  let dir: string;
  let supplementPath: string;

  beforeEach(() => {
    // A correction given no `supplementPath` is written to the repository's own `data/supplement.dict`.
    dir = mkdtempSync(join(tmpdir(), "rhyme-bee-correction-"));
    supplementPath = join(dir, "supplement.dict");
    writeFileSync(supplementPath, "# a committed supplement\n");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const deps = () => ({
    context: () => context({ pronunciations: [["gate", [["G", "EY1", "T"]]]], words: ["gate"] }),
    supplementPath,
    source: "batch" as const,
  });

  it("has the line in the supplement when it returns, and says what it wrote", () => {
    const result = writeCorrection({ word: "Gate", target: "AE T", phonemes: ["G", "AE1", "T"], mode: "join" }, deps());
    const written = readFileSync(supplementPath, "utf8");
    expect(written).toContain("gate G EY1 T\ngate(2) G AE1 T\n");
    expect(written).toContain("correction approved on a Batch's No False Accepts ruling list");
    expect(result).toEqual({
      word: "gate",
      mode: "join",
      written: [["G", "EY1", "T"], ["G", "AE1", "T"]],
      keysBefore: ["EY T"],
      keysAfter: ["EY T", "AE T"],
    });
  });

  it("writes a replace that keeps readings as those kept, then the proposal", () => {
    const result = writeCorrection(
      { word: "gate", target: "AE T", phonemes: ["G", "AE1", "T"], kept: [["G", "EH1", "T"]], mode: "replace" },
      deps(),
    );
    expect(result.written).toEqual([["G", "EH1", "T"], ["G", "AE1", "T"]]);
    expect(readFileSync(supplementPath, "utf8")).toContain("gate G EH1 T\ngate(2) G AE1 T\n");
  });
});
