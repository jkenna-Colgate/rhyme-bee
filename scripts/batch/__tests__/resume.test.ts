import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { undecidedRhymes, untieredWrittenIn, writtenInAnswers } from "../../../src/batch.ts";
import { parseDeclines } from "../../../src/declines.ts";
import { classifyRuling, type Confidence, type RhymeRuling, type WordhoodRuling } from "../../../src/judge.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import type { RhymeIndex } from "../../../src/rhymeIndex.ts";
import type { RulingItem } from "../../../src/rulingList.ts";
import type { ScheduleDay } from "../../../src/schedule.ts";
import { DEFAULT_SCORING_CONFIG } from "../../../src/scoring.ts";
import { parseSupplement, supplementReadings } from "../../../src/supplement.ts";
import { makeTestIndex, supplementOf } from "../../../src/__fixtures__/index.ts";
import { NoTerminalError, settleRulingList, type Settled } from "../batchHunt.ts";
import { noCalls, readRulings, type JudgeItem, type JudgeLeg } from "../../judge/judgeRun.ts";
import { openDataFiles, type DataFiles } from "../../shared/dataFiles.ts";
import { playLooks, type LookDeps } from "../looks.ts";
import { savedRunAt, type BatchProgress, type BatchRun, type BatchSettings } from "../savedRun.ts";

const ASKED = { from: "2027-03-03", to: "2027-03-04" };
const SETTINGS: BatchSettings = {
  gate: { k: 1, n: 3 },
  offKeyRatio: 5,
  player: { id: "claude-opus-5-6", effort: "high" },
  judge: { id: "claude-sonnet-5-5", effort: "high" },
};
const DATE = "2026-12-29";
const SCHEDULED: ScheduleDay = { date: "2026-08-03", weekday: "Mon", week: 1, seed: "ate", rhymeKey: "EY T", answerCount: 30, difficulty: 0.1 };

/** Words the game knows and has no reading for, with a knownness where the norms have one. */
const UNREAD: Record<string, number | null> = {
  skate: 2.5, plate: 2.5, hate: 2.5, crate: 2.4, grate: 2.2, berate: 1.5, fete: 1.2, freight: null, cat: 2.5,
};

/** What the Synthetic Player types for each Seed Word, a look at a time. */
const TYPED: Record<string, string[][]> = {
  ate: [["late", "skate", "freight", "plate", "hate"], ["skate", "crate", "berate", "grate"], ["skate", "crate", "fete"]],
  hat: [["cat"], ["cat"]],
};

/** What the Judge hears, each a Rhyme: at medium confidence an Unconfirmed Rhyme, at low nothing lands. */
const HEARD: Record<string, [reading: string, confidence: Confidence]> = {
  skate: ["S K EY1 T", "high"], freight: ["F R EY1 T", "high"], plate: ["P L EY1 T", "medium"], hate: ["HH EY1 T", "low"],
  crate: ["K R EY1 T", "high"], berate: ["B ER0 EY1 T", "high"], grate: ["G R EY1 T", "high"], fete: ["F EY1 T", "high"],
  cat: ["K AE1 T", "high"],
};

class Stop extends Error {}

/**
 * A machine a Batch runs on: its data/ and cache folders, the index last built,
 * and the calls the model has answered. Each `session` is one run of the command,
 * which a stop ends at a chosen moment, and the next sees only what is here.
 */
function machine(dir: string) {
  const data = openDataFiles(dir);
  const prevalence = Object.entries(UNREAD).filter((e): e is [string, number] => e[1] !== null);
  writeFileSync(join(dir, "cmudict.dict"), "hat HH AE1 T\n");
  writeFileSync(join(dir, "words.txt"), `hat\n${Object.keys(UNREAD).join("\n")}\n`);
  writeFileSync(join(dir, "names.txt"), "");
  writeFileSync(join(dir, "prevalence.csv"), `Word,Prevalence\n${prevalence.map((row) => row.join(",")).join("\n")}\n`);
  writeFileSync(data.supplement.path, supplementOf({ hat: "HH AE1 T" }));
  data.schedule.deal({ startDate: "2026-08-03", scoring: DEFAULT_SCORING_CONFIG, days: [SCHEDULED] });

  const build = () => makeTestIndex({
    words: Object.keys(UNREAD), prevalence, supplement: data.supplement.text(), demotions: data.demotions.text(),
    tierOverrides: data.tierOverrides.text(), unconfirmedRhymes: data.unconfirmedRhymes.text(),
  });
  let built: RhymeIndex = build();
  const answered = new Set<string>();
  const paid: string[] = [];
  const asked: number[] = [];

  function session(reached: (moment: string) => void = () => {}) {
    const run = openRun(dir, reached);
    const files: DataFiles = {
      ...data,
      writeHeld(lines) {
        for (const file of new Set(lines.map((l) => l.file))) {
          data.writeHeld(lines.filter((l) => l.file === file));
          reached(`${file} written`);
        }
      },
    };
    /** As `callModel` does: a call is answered once and read back from then on, and a stop lands before or after it. */
    const callOnce = (call: string) => {
      const cached = answered.has(call);
      const named = call.replace(`.${run.progress.id}`, "");
      if (!cached) paid.push(named);
      answered.add(call);
      reached(`call answered: ${named}`);
      return cached;
    };
    let index = built;
    const rebuild = () => {
      reached("the rebuild failed");
      built = build();
      reached("the index was rebuilt");
    };
    const deps: Omit<LookDeps, "maxJudgeCalls"> = {
      data: files,
      scoring: DEFAULT_SCORING_CONFIG,
      index: { now: () => index, rebuild: () => { rebuild(); index = built; } },
      async play(prompt, label) {
        const seedWord = /"(\w+)" \(pronounced/.exec(prompt)![1]!;
        const cached = callOnce(`${label} ${seedWord}`);
        return { text: TYPED[seedWord]![Number(/^look-(\d)/.exec(label)![1]) - 1]!.join("\n"), answeredBy: ["claude-opus-5-6"], costUsd: null, cached };
      },
      async judge(items, label) {
        callOnce(`${label} judge ${items.map((i) => i.word).join(" ")}`);
        return judgeLeg(items);
      },
    };
    return {
      run,
      looks: (maxJudgeCalls = 6) => playLooks(run, { ...deps, maxJudgeCalls }),
      /** With no `answers` there is no terminal to ask on. */
      settle: (items: RulingItem[], answers: readonly string[] | null) => settleRulingList(items, {
        index, extract: new Map(), today: DATE, data: files, save: run.save,
        rulings: (run.progress.sitting ??= { hunt: null, items, rulings: [] }).rulings,
        rebuild: () => { rebuild(); return { ok: true }; },
        loadIndex: () => built,
        ask: answers && (async () => {
          const place = lastPlaceShown();
          reached("the maintainer was asked");
          asked.push(place);
          return answers[place - 1]!;
        }),
      }),
    };
  }

  const contents = () => Object.fromEntries(
    readdirSync(dir).filter((f) => !f.startsWith("batch-progress")).map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  return { data, session, contents, paid, asked, index: () => built };
}

function openRun(dir: string, reached: (moment: string) => void): BatchRun {
  const saved = savedRunAt(dir, ASKED);
  const run = saved.resume(SETTINGS) ?? saved.start({
    date: DATE, run: 1, settings: SETTINGS,
    block: [
      { date: ASKED.from, seedWord: "ate", rhymeKey: "EY T", played: false },
      { date: ASKED.to, seedWord: "hat", rhymeKey: "AE T", played: false },
    ],
  });
  if (!run.resumed) run.save();
  return {
    ...run,
    save() {
      reached("about to save");
      run.save();
      reached("saved");
    },
  };
}

function judgeLeg(items: readonly JudgeItem[]): JudgeLeg {
  return {
    calls: { ...noCalls(), rhyme: 1 },
    answeredBy: ["claude-sonnet-5-5"],
    items: items.map((item) => {
      const heard = HEARD[item.word];
      if (!heard || !("ask" in item.question)) throw new Error(`the Judge was sent ${item.word}`);
      const ruling: RhymeRuling = { verdict: "rhyme", reading: heard[0], confidence: heard[1], why: "stubbed" };
      const wordhood: WordhoodRuling = { word: item.word, verdict: "word", confidence: "high", why: "stubbed" };
      return { ...item, ruling, wordhood, classification: classifyRuling(item.question.ask, ruling, item.rhymeKey, wordhood) };
    }),
  };
}

/** The place on the list of the word on the maintainer's screen. */
const lastPlaceShown = (): number =>
  Number(vi.mocked(console.error).mock.calls.flatMap(([line]) => /^\n\[(\d+)\/\d+\]/.exec(String(line))?.[1] ?? []).at(-1));

let dirs: string[];
const newMachine = () => {
  const dir = mkdtempSync(join(tmpdir(), "rhyme-bee-resume-"));
  dirs.push(dir);
  return machine(dir);
};

beforeEach(() => {
  dirs = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T10:00:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

type Machine = ReturnType<typeof newMachine>;
type Session = ReturnType<Machine["session"]>;

/** Runs `work` in one session that stops at the `nth` moment, or to its end when there is no such moment. */
async function stopAt<T>(on: Machine, nth: number, work: (session: Session) => Promise<T>): Promise<{ stoppedAt: string } | { done: T; moments: number }> {
  let moments = 0;
  let stoppedAt = "";
  try {
    const done = await work(on.session((moment) => {
      if (++moments !== nth) return;
      stoppedAt = moment;
      throw new Stop(moment);
    }));
    return { done, moments };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    return { stoppedAt };
  }
}

/** Everything a run found and will report but `fromCache`, which counts the replayed calls. */
const found = ({ looks }: BatchProgress) => JSON.parse(JSON.stringify({ ...looks, calls: { ...looks.calls, fromCache: 0 } }));

const playToEnd = async (session: Session) => {
  await session.looks();
  return session.run.progress;
};

const stopWhen = (on: Machine, moment: string) => async () => {
  const reached = (at: string) => {
    if (at === moment) throw new Stop(moment);
  };
  await expect(playToEnd(on.session(reached))).rejects.toThrow(Stop);
};

describe("the looks of a Batch that never stops", () => {
  it("find, land and count this, which the runs that stop below are held to", async () => {
    const on = newMachine();
    const { looks } = await playToEnd(on.session());

    expect(looks.days.map((d) => [d.seed.seedWord, d.failuresPerLook, d.result])).toEqual([["ate", [3, 3, 1], "pass"], ["hat", [1, 0], "pass"]]);
    expect(looks.days[0]!.looks.map((l) => l.trustFailures)).toEqual([["skate", "freight", "hate"], ["crate", "berate", "grate"], ["fete"]]);
    expect(looks.writes.readings.map((r) => r.word)).toEqual(["skate", "freight", "cat", "crate", "berate", "grate", "fete"]);
    expect(looks.writes.unconfirmedRhymes.map((r) => r.word)).toEqual(["plate"]);
    expect(wordsToRuleOn(looks, on)).toEqual({
      undecided: ["hate"], untiered: ["freight"], writtenIn: ["skate", "crate", "berate", "grate", "fete", "cat"],
    });
    expect(parseSupplement(on.data.supplement.text()).map((r) => r.word)).toEqual(["hat", "skate", "freight", "cat", "crate", "berate", "grate", "fete"]);
  });
});

function wordsToRuleOn(looks: BatchProgress["looks"], on: Machine) {
  const knownness = (word: string) => on.index().tierOf(word).knownness;
  return {
    undecided: undecidedRhymes(looks.rulingsMet, parseDeclines(on.data.declines.text())).map((r) => r.word),
    untiered: untieredWrittenIn(looks.rulingsMade, knownness).map((r) => r.word),
    writtenIn: writtenInAnswers(looks.rulingsMade, knownness, on.index().knownnessThreshold).map((r) => r.word),
  };
}

describe("the looks of a Batch that stops and is resumed", () => {
  it("end as if it had never stopped, wherever the stop lands", async () => {
    const whole = newMachine();
    const end = await playToEnd(whole.session());

    const moments: string[] = [];
    for (let nth = 1; ; nth++) {
      const on = newMachine();
      const first = await stopAt(on, nth, playToEnd);
      if ("done" in first) break;
      moments.push(first.stoppedAt);
      const resumed = await playToEnd(on.session());

      expect(found(resumed), first.stoppedAt).toEqual(found(end));
      expect(on.contents(), first.stoppedAt).toEqual(whole.contents());
      expect(on.paid, first.stoppedAt).toEqual(whole.paid);
      expect(wordsToRuleOn(resumed.looks, on), first.stoppedAt).toEqual(wordsToRuleOn(end.looks, whole));
    }
    // Every kind of moment a stop can land at was one of them, so the loop above cannot have passed by reaching none.
    expect([...new Set(moments.map((m) => m.replace(/: .*/, "")))].sort()).toEqual([
      "about to save", "call answered", "judge-rulings.jsonl written", "saved", "supplement.csv written",
      "the index was rebuilt", "the rebuild failed", "unconfirmed-rhymes.txt written",
    ]);
  });

  it("end the same when every resumed run stops too, each a moment further on", async () => {
    const whole = newMachine();
    const end = await playToEnd(whole.session());

    const on = newMachine();
    let stops = 0;
    for (;;) {
      const got = await stopAt(on, stops + 1, playToEnd);
      if ("done" in got) {
        expect(found(got.done)).toEqual(found(end));
        break;
      }
      stops++;
    }
    expect(stops).toBeGreaterThan(5);
    expect(on.contents()).toEqual(whole.contents());
    expect(on.paid).toEqual(whole.paid);
  });

  it("build on what the maintainer wrote in data/ before the resume, and do not write over it", async () => {
    const on = newMachine();
    await stopWhen(on, "the rebuild failed")();
    // `skate` as landed is corrected, and the row that wrote `cat` in is taken out.
    const supplement = on.data.supplement.text().split("\n").filter((line) => !line.startsWith("cat,")).join("\n");
    writeFileSync(on.data.supplement.path, `${supplement}skate,S K AE1 T,2026-12-30,maintainer,by hand\n`);

    const { looks } = await playToEnd(on.session());

    const readings = supplementReadings(on.data.supplement.text());
    expect(readings.get("skate")!.map((r) => r.join(" "))).toEqual(["S K AE1 T"]);
    expect(readings.has("cat")).toBe(false);
    const seed = on.index().pinSeed("ate");
    expect(on.index().adjudicate(seed, "skate").outcome).toBe("rejected");
    expect(looks.writes.readings.map((r) => r.word)).toContain("skate");
  });

  it("keep a finished look as it was counted, whatever is changed by hand after it", async () => {
    const on = newMachine();
    await stopWhen(on, "call answered: look-2.try-1 ate")();
    const decided = "2026-12-30T10:00:00.000Z";
    on.data.tierOverrides.append([{ word: "freight", verdict: "bonus", measured: null, decided, note: "by hand" }]);

    const { looks } = await playToEnd(on.session());

    expect(looks.days[0]!.looks[0]!.trustFailures).toEqual(["skate", "freight", "hate"]);
    expect(looks.days[0]!.failuresPerLook).toEqual([3, 3, 1]);
  });

  it("stay stopped at the call cap once the run has gone on to the ruling list", async () => {
    const on = newMachine();
    const { run, looks } = on.session();
    await looks(0);
    expect(run.progress.looks.stopped).toMatch(/^look 1: the Judge's rhyme leg would take 1 calls/);
    run.save();
    const paid = on.paid.length;

    const resumed = await playToEnd(on.session());

    expect(on.paid).toHaveLength(paid);
    expect(found(resumed)).toEqual(found(run.progress));
    expect(resumed.looks.days.map((d) => d.notChecked)).toEqual(Array(2).fill("the Batch stopped before judging look 1"));
  });

  it("keep a reading the maintainer gave a word whose own was judged and not yet written", async () => {
    const on = newMachine();
    await stopWhen(on, "saved")();
    expect(on.data.supplement.text()).not.toContain("skate");
    writeFileSync(on.data.supplement.path, `${on.data.supplement.text()}skate,S K AE1 T,2026-12-30,maintainer,by hand\n`);

    await playToEnd(on.session());

    expect(supplementReadings(on.data.supplement.text()).get("skate")!.map((r) => r.join(" "))).toEqual(["S K AE1 T", "S K EY1 T"]);
  });

  it("date every ruling by the day the run started, so its report still names them", async () => {
    const on = newMachine();
    await stopWhen(on, "the rebuild failed")();
    vi.setSystemTime(new Date("2027-01-02T10:00:00.000Z"));
    await playToEnd(on.session());
    expect(new Set(readRulings(on.data).map((r) => r.date))).toEqual(new Set([DATE]));
  });
});

const ateKey: RhymeKey = "EY T";
const undecided = (word: string, reading: string): RulingItem => ({
  kind: "undecided",
  rhyme: { word, seedWord: "ate", rhymeKey: ateKey, knew: "missing-reading", confidence: "low", why: "", heard: reading, reading: reading.split(" ") },
});
const hunted = (word: string): RulingItem => ({
  kind: "hunted",
  listed: {
    seedWord: "ate", rhymeKey: ateKey, doubts: ["no-rhyme"], answer: { word, reasons: ["another-key"], wiktionaryKeys: [] },
    rhyme: { verdict: "no-rhyme", reading: null, confidence: "high", why: "" },
  },
});

/** A list with a ruling for each file one is written to, two for one word, and two that write nothing. */
const RULED: [item: RulingItem, typed: string, wrote: string | null][] = [
  [hunted("gruel"), "k 1", "data/normalisation-exceptions.txt: gruel G R UW1 L"],
  [hunted("late"), "d", "data/demotions.txt: late proper-noun"],
  [undecided("hate", "HH EY1 T"), "y", "data/supplement.csv: hate HH EY1 T"],
  [undecided("crate", "K R EY1 T"), "n", "data/declines.txt: crate EY T"],
  [undecided("berate", "B ER0 EY1 T"), "s", null],
  [{ kind: "tier", untiered: { word: "freight", seedWord: "ate", rhymeKey: ateKey } }, "a", "data/tier-overrides.csv: freight answer-common"],
  [{ kind: "written-in-answer", written: { word: "skate", seedWord: "ate", rhymeKey: ateKey, knownness: 2.5 } }, "", null],
  [undecided("hate", "HH EY1 T"), "y HH AH0 T EY1 T", "data/supplement.csv: hate HH EY1 T; hate HH AH0 T EY1 T"],
];
const ITEMS = RULED.map(([item]) => item);
const ANSWERS = RULED.map(([, typed]) => typed);
const settleToEnd = (session: Session) => session.settle(ITEMS, ANSWERS);
const outcome = (settled: readonly Settled[]) => JSON.parse(JSON.stringify(settled.map(({ decision, wrote }) => ({ decision, wrote }))));

describe("a Batch whose saved run is deleted to start fresh", () => {
  it("makes every call again, where a resume makes none of them again", async () => {
    const on = newMachine();
    await stopWhen(on, "call answered: look-2.try-1 ate")();
    const paid = [...on.paid];
    rmSync(on.session().run.path);
    // The first look's Candidates are ruled on already, so only its plays are asked for.
    await stopWhen(on, "call answered: look-1.try-1 hat")();
    expect(on.paid.slice(paid.length)).toEqual(["look-1.try-1 ate", "look-1.try-1 hat"]);
  });
});

describe("the ruling list of a Batch that stops and is resumed", () => {
  it("writes each ruling to its file, in a sitting that never stops", async () => {
    const on = newMachine();
    const settled = await settleToEnd(on.session());
    expect(settled.map((s) => s.wrote)).toEqual(RULED.map(([, , wrote]) => wrote));
    expect(on.asked).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("goes on at the first word with no ruling and writes nothing twice, wherever the stop lands", async () => {
    const whole = newMachine();
    const end = await settleToEnd(whole.session());

    const moments = new Set<string>();
    for (let nth = 1; ; nth++) {
      const on = newMachine();
      const first = await stopAt(on, nth, settleToEnd);
      if ("done" in first) break;
      moments.add(first.stoppedAt);
      const saved = on.session().run.progress.sitting?.rulings.length ?? 0;
      const askedBefore = on.asked.length;

      const settled = await settleToEnd(on.session());

      expect(outcome(settled), first.stoppedAt).toEqual(outcome(end));
      expect(on.contents(), first.stoppedAt).toEqual(whole.contents());
      expect(on.asked.slice(askedBefore), first.stoppedAt).toEqual(whole.asked.slice(saved));
      // Only a ruling typed and not yet saved is asked for again.
      expect(askedBefore - saved, first.stoppedAt).toBeLessThanOrEqual(first.stoppedAt === "about to save" ? 1 : 0);
    }
    expect([...moments].sort()).toEqual([
      "about to save", "declines.txt written", "demotions.txt written", "normalisation-exceptions.txt written", "saved",
      "supplement.csv written", "the index was rebuilt", "the maintainer was asked", "the rebuild failed", "tier-overrides.csv written",
    ]);
  });

  it("does not write again a line the maintainer took out before the resume", async () => {
    const on = newMachine();
    let asked = 0;
    const third = (moment: string) => {
      if (moment === "the maintainer was asked" && ++asked === 3) throw new Stop(moment);
    };
    await expect(settleToEnd(on.session(third))).rejects.toThrow(Stop);
    expect(on.data.demotions.text()).toBe("late proper-noun\n");
    writeFileSync(on.data.demotions.path, "");

    await settleToEnd(on.session());

    expect(on.data.demotions.text()).toBe("");
  });

  it("waits with every word left when there is no terminal, writing and saving nothing, and a resume at one asks", async () => {
    const on = newMachine();
    const before = on.contents();
    await expect(on.session().settle(ITEMS, null)).rejects.toThrow(NoTerminalError);
    await expect(on.session().settle(ITEMS, null)).rejects.toThrow("8 words wait for your ruling");
    expect(on.contents()).toEqual(before);

    await settleToEnd(on.session());
    expect(on.asked).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("waits with the words left, once the ruling the stop caught is written", async () => {
    const on = newMachine();
    await expect(settleToEnd(on.session((moment) => {
      if (moment === "supplement.csv written") throw new Stop(moment);
    }))).rejects.toThrow(Stop);

    await expect(on.session().settle(ITEMS, null)).rejects.toThrow("5 words wait for your ruling");

    const whole = newMachine();
    await settleToEnd(whole.session());
    await settleToEnd(on.session());
    expect(on.contents()).toEqual(whole.contents());
    expect(on.asked).toEqual(whole.asked);
  });

  it("asks again when a ruling would write a reading the supplement refuses, and writes none of it", async () => {
    const on = newMachine();
    const typed = ["c L T", "k 1 L T", "l"];
    const session = on.session();
    const before = on.contents();
    const settled = await settleRulingList([hunted("late")], {
      index: on.index(), extract: new Map(), today: DATE, data: on.data, save: session.run.save, rulings: [],
      rebuild: () => ({ ok: true }), loadIndex: on.index, ask: async () => typed.shift()!,
    });
    expect(outcome(settled)).toEqual([{ decision: { kind: "leave" }, wrote: null }]);
    expect(typed).toEqual([]);
    expect(on.contents()).toEqual(before);
    expect(vi.mocked(console.error).mock.calls.map(([line]) => String(line)).filter((line) => line.includes("has no vowel"))).toHaveLength(2);
  });

  it("restates an unstressed reading a word has, for a keep and for a confirmed rhyme", async () => {
    const on = newMachine();
    writeFileSync(join(on.data.folder, "cmudict.dict"), "them DH EH1 M\nthem(2) DH AH0 M\n");
    const index = makeTestIndex({ words: ["them"], pronunciations: [["them", [["DH", "EH1", "M"], ["DH", "AH0", "M"]]]] });
    const rule = (item: RulingItem, typed: string) => settleRulingList([item], {
      index, extract: new Map(), today: DATE, data: on.data, save: () => {}, rulings: [],
      rebuild: () => ({ ok: true }), loadIndex: () => index, ask: vi.fn().mockRejectedValue(new Error("asked again")).mockResolvedValueOnce(typed),
    });
    const readings = () => supplementReadings(on.data.supplement.text()).get("them")!.map((r) => r.join(" "));

    await rule(hunted("them"), "k 1 2");
    expect(readings()).toEqual(["DH EH1 M", "DH AH0 M"]);
    await rule(undecided("them", "DH EY1 T"), "y");
    expect(readings()).toEqual(["DH EH1 M", "DH AH0 M", "DH EY1 T"]);
  });

  it("needs no terminal once every word is ruled on", async () => {
    const on = newMachine();
    const end = await settleToEnd(on.session());
    expect(outcome(await on.session().settle(ITEMS, null))).toEqual(outcome(end));
    expect(await newMachine().session().settle([], null)).toEqual([]);
  });
});
