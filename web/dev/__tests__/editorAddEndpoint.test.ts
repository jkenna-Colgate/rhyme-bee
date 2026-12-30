import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RhymeIndex } from "../../../src/rhymeIndex.ts";
import type { Schedule } from "../../../src/schedule.ts";
import { add } from "../../../scripts/editor/editorAdd.ts";
import type { IndexStaleness } from "../../../scripts/shared/indexArtifact.ts";
import { openDataFiles, type DataFiles } from "../../../scripts/shared/dataFiles.ts";
import { repoRoot } from "../../../scripts/shared/repoRoot.ts";
import { evidenceContextFrom } from "../../../src/supplementEvidence.ts";
import type { AddSubmitRequest, AddSubmitResult } from "../../src/editor/add.ts";
import type { AddOutcome, AddTarget } from "../../../scripts/editor/addOutcome.ts";
import type { RebuildResult } from "../../../scripts/editor/rebuildResult.ts";
import { MAX_ADD_BODY_BYTES, addWriteRequest } from "../editorAddRequest.ts";
import { MAX_SUBMITTED_WORDS } from "../../src/editor/add.ts";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { editorAddSpec } from "../editorAddPlugin.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call, type Answered } from "./routeCall.ts";

function distinctWords(n: number): string[] {
  return Array.from({ length: n }, (_, at) =>
    "w" +
    at
      .toString(26)
      .split("")
      .map((digit) => String.fromCharCode(97 + parseInt(digit, 26)))
      .join(""),
  );
}

/** The words pasted for the `idiotic` day, as measured (#190). */
const MEASURED_PASTE_PILE = 197;

const SCHEDULE: Schedule = {
  startDate: "2026-08-10",
  days: [
    {
      date: "2026-08-10",
      weekday: "Mon",
      week: 1,
      seed: "bust",
      rhymeKey: "AH S T",
      answerCount: 20,
      difficulty: 0.3,
    },
  ],
};

function outcomeFor(words: string[], aim: AddTarget): AddOutcome {
  return {
    target: aim.target,
    provenance: aim.provenance,
    words: words.map((word) => ({ outcome: "already-reads", word, readings: [] })),
  };
}

function stubIndex(answers: string[]): RhymeIndex {
  return {
    pinSeed: (word: string, rhymeKey?: string) => ({ word, rhymeKey }),
    buildPuzzle: () => ({
      seedRespelling: "BUST",
      answers: answers.map((word) => ({ word, length: word.length, knownness: 0.5 })),
      bonusWords: [],
    }),
    rhymeKeysOf: () => [],
  } as unknown as RhymeIndex;
}

function endpoint(
  options: {
    schedule?: () => Schedule;
    runAdds?: (words: string[], aim: AddTarget, appealed: string[]) => Promise<AddOutcome>;
    rebuild?: () => Promise<RebuildResult>;
    openIndex?: () => RhymeIndex;
    staleness?: () => IndexStaleness;
  } = {},
) {
  const acts: string[] = [];
  const added: { words: string[]; aim: AddTarget; appealed: string[] }[] = [];
  const handler = editorMiddleware(
    editorAddSpec({
      schedule: options.schedule ?? (() => SCHEDULE),
      runAdds:
        options.runAdds ??
        ((words, aim, appealed) => {
          acts.push("add");
          added.push({ words, aim, appealed });
          return Promise.resolve(outcomeFor(words, aim));
        }),
      rebuild:
        options.rebuild ??
        (() => {
          acts.push("rebuild");
          return Promise.resolve({ ok: true });
        }),
      openIndex:
        options.openIndex ??
        (() => {
          acts.push("open-index");
          return stubIndex(acts.includes("rebuild") ? ["bust", "adjust"] : ["bust"]);
        }),
      staleness:
        options.staleness ??
        (() => {
          acts.push("staleness");
          return { stale: false, reason: null };
        }),
    }),
  );
  return { handler, acts, added };
}

const submit = (payload: unknown) => ({ method: "POST", body: JSON.stringify(payload) });
const batch: AddSubmitRequest = { date: "2026-08-10", words: ["candleholder"], appealed: [] };

describe("submitting a queue", () => {
  it("aims the words at the day's own Rhyme Key, taken from the schedule", async () => {
    const { handler, added } = endpoint();
    const answered = await call(handler, submit(batch));

    expect(answered.status).toBe(200);
    expect(added).toEqual([
      {
        words: ["candleholder"],
        aim: { target: "AH S T", provenance: "2026-08-10, the bust Puzzle", seed: "bust" },
        appealed: [],
      },
    ]);
  });

  it("carries the words a player Appealed through to the add, unchanged", async () => {
    const { handler, added } = endpoint();
    const answered = await call(
      handler,
      submit({ date: "2026-08-10", words: ["candleholder"], appealed: ["candleholder"] }),
    );

    expect(answered.status).toBe(200);
    expect(added[0]!.words).toEqual(["candleholder"]);
    expect(added[0]!.appealed).toEqual(["candleholder"]);
  });

  it("aims a batch at a Rhyme Key no scheduled day holds, when a Candidate names one", async () => {
    const { handler, added } = endpoint();
    const answered = await call(
      handler,
      submit({
        date: "2026-08-10",
        rhymeKey: "AA K T",
        words: ["frocked"],
        appealed: ["frocked"],
      }),
    );

    expect(answered.status).toBe(200);
    expect(added).toEqual([
      {
        words: ["frocked"],
        aim: { target: "AA K T", provenance: "AA K T, from the Candidate Queue" },
        appealed: ["frocked"],
      },
    ]);
  });

  it("reads no schedule for a batch that names its own Rhyme Key", async () => {
    const { handler, added } = endpoint({
      schedule: () => {
        throw new Error("data/schedule.json is not a readable schedule artifact.");
      },
    });
    const answered = await call(
      handler,
      submit({ date: "2026-08-10", rhymeKey: "AA K T", words: ["frocked"] }),
    );

    expect(answered.status).toBe(200);
    expect(added[0]!.aim.target).toBe("AA K T");
  });

  it("re-reads no day for a key-aimed batch that names no date", async () => {
    const { handler, acts } = endpoint();
    const answered = await call(
      handler,
      submit({ date: null, rhymeKey: "AA K T", words: ["frocked"] }),
    );

    expect(answered.status).toBe(200);
    expect((JSON.parse(answered.body) as AddSubmitResult).readout).toBeNull();
    expect(acts).toEqual(["add", "rebuild"]);
  });

  it("treats a Submit that names no Candidates as the ordinary editor's batch", async () => {
    const { handler, added } = endpoint();
    await call(handler, submit({ date: "2026-08-10", words: ["candleholder"] }));

    expect(added[0]!.appealed).toEqual([]);
  });

  it("refuses a Candidate named that is not in the batch, and writes nothing", async () => {
    const { handler, acts } = endpoint();
    const answered = await call(
      handler,
      submit({ date: "2026-08-10", words: ["candleholder"], appealed: ["frocked"] }),
    );

    expect(answered.status).toBe(400);
    expect(JSON.parse(answered.body).error).toContain("not in the batch");
    expect(acts).toEqual([]);
  });

  it("writes, then rebuilds, then re-reads the day", async () => {
    const { handler, acts } = endpoint();
    await call(handler, submit(batch));

    expect(acts).toEqual(["add", "rebuild", "open-index"]);
  });

  it("answers with what became of each word", async () => {
    const { handler } = endpoint();
    const answered = await call(handler, submit({ date: "2026-08-10", words: ["one", "two"] }));
    const result = JSON.parse(answered.body) as AddSubmitResult;

    expect(result.rebuilt).toEqual({ ok: true });
    expect(result.outcome!.target).toBe("AH S T");
    expect(result.outcome!.words.map((word) => word.word)).toEqual(["one", "two"]);
  });

  it("re-reads the day from the index as it stands after the rebuild", async () => {
    const { handler } = endpoint();
    const result = JSON.parse((await call(handler, submit(batch))).body) as AddSubmitResult;

    expect(result.readout).not.toBeNull();
    expect(result.readout!.outcome).toBe("day");
    const day = result.readout as Extract<typeof result.readout, { outcome: "day" }>;
    expect(day.answers.map((answer) => answer.word)).toEqual(["bust", "adjust"]);
    expect(day.facts.answerCount).toBe(2);
  });

  it("normalises the words before they are judged", async () => {
    const { handler, added } = endpoint();
    await call(handler, submit({ date: "2026-08-10", words: ["  CandleHolder "] }));

    expect(added[0]!.words).toEqual(["candleholder"]);
  });

  it("withholds the re-read when the rebuild failed, and still reports the writes", async () => {
    const { handler, acts } = endpoint({
      rebuild: () => {
        acts.push("rebuild");
        return Promise.resolve({ ok: false, error: "npm run build:index exited 1." });
      },
    });
    const answered = await call(handler, submit(batch));
    const result = JSON.parse(answered.body) as AddSubmitResult;

    expect(answered.status).toBe(200);
    expect(result.rebuilt).toEqual({ ok: false, error: "npm run build:index exited 1." });
    expect(result.readout).toBeNull();
    expect(result.outcome!.words).toHaveLength(1);
    expect(acts).toEqual(["add", "rebuild"]);
  });

  it("keeps the outcome when the day itself will not read back", async () => {
    const { handler } = endpoint({
      openIndex: () => {
        throw new Error("No built Rhyme Index in /repo/dist-data.");
      },
    });
    const answered = await call(handler, submit(batch));
    const result = JSON.parse(answered.body) as AddSubmitResult;

    expect(answered.status).toBe(200);
    expect(result.readout).toBeNull();
    expect(result.rebuilt).toEqual({ ok: true });
    expect(result.outcome!.words).toHaveLength(1);
  });
});

describe("a reading written to a scheduled Seed Word", () => {
  const tearDay: Schedule = {
    startDate: "2026-08-10",
    days: [{ ...SCHEDULE.days[0]!, date: "2026-09-07", seed: "tear", rhymeKey: "IH R" }],
  };
  const writtenTear = (_words: string[], aim: AddTarget): Promise<AddOutcome> =>
    Promise.resolve({
      target: aim.target,
      provenance: aim.provenance,
      words: [{ outcome: "written", word: "tear", phonemes: ["T", "EH1", "R"], composed: null }],
    });

  it("runs the Seed Word test on the rebuilt index and answers with its verdict", async () => {
    const acts: string[] = [];
    const handler = editorMiddleware(
      editorAddSpec({
        schedule: () => tearDay,
        runAdds: writtenTear,
        rebuild: () => {
          acts.push("rebuild");
          return Promise.resolve({ ok: true });
        },
        openIndex: () => {
          acts.push("open-index");
          return makeTestIndex();
        },
        staleness: () => ({ stale: false, reason: null }),
      }),
    );
    const result = JSON.parse(
      (await call(handler, submit({ date: "2026-09-07", words: ["tear"], appealed: [] }))).body,
    ) as AddSubmitResult;

    expect(acts[0]).toBe("rebuild");
    expect(result.seedWords).toEqual([
      expect.objectContaining({ date: "2026-09-07", seed: "tear", passes: false, next: "beer" }),
    ]);
  });

  it("runs nothing for a submission that wrote no Seed Word", async () => {
    const { handler, acts } = endpoint();
    const result = JSON.parse((await call(handler, submit(batch))).body) as AddSubmitResult;

    expect(result.seedWords).toEqual([]);
    expect(acts).toEqual(["add", "rebuild", "open-index"]);
  });

  it("says the test could not run when the rebuild failed, rather than testing the old index", async () => {
    const { handler } = endpoint({
      schedule: () => tearDay,
      runAdds: writtenTear,
      rebuild: () => Promise.resolve({ ok: false, error: "npm run build:index exited 1." }),
    });
    const result = JSON.parse(
      (await call(handler, submit({ date: "2026-09-07", words: ["tear"], appealed: [] }))).body,
    ) as AddSubmitResult;

    expect(result.seedWords).toBeNull();
  });
});

describe("submitting with nothing queued", () => {
  const stale: IndexStaleness = {
    stale: true,
    reason: "input-newer",
    input: resolve(repoRoot, "data/tier-overrides.csv"),
  };

  it("rebuilds and re-reads when rows have been written since the last build", async () => {
    const { handler, acts } = endpoint({ staleness: () => stale });
    const answered = await call(handler, submit({ date: "2026-08-10", words: [] }));
    const result = JSON.parse(answered.body) as AddSubmitResult;

    expect(answered.status).toBe(200);
    expect(acts).toEqual(["rebuild", "open-index"]);
    expect(result.rebuilt).toEqual({ ok: true });
    expect(result.readout).not.toBeNull();
  });

  it("answers with no outcome at all, rather than an empty one", async () => {
    const { handler } = endpoint({ staleness: () => stale });
    const result = JSON.parse(
      (await call(handler, submit({ date: "2026-08-10", words: [] }))).body,
    ) as AddSubmitResult;

    expect(result.outcome).toBeNull();
  });

  it("never runs an add, which is the one call here that writes", async () => {
    const { handler, acts, added } = endpoint({ staleness: () => stale });
    const answered = await call(handler, submit({ date: "2026-08-10", words: [] }));

    expect(answered.status).toBe(200);
    expect(acts).toEqual(["rebuild", "open-index"]);
    expect(added).toEqual([]);
  });

  it("does not consult the schedule, having nothing to aim", async () => {
    const { handler } = endpoint({
      staleness: () => stale,
      schedule: () => {
        throw new Error("data/schedule.json is not a readable schedule artifact.");
      },
    });
    // The re-read still asks for the schedule and fails, which nulls the readout
    // and not the Submit.
    const answered = await call(handler, submit({ date: "2026-08-10", words: [] }));

    expect(answered.status).toBe(200);
    const result = JSON.parse(answered.body) as AddSubmitResult;
    expect(result.rebuilt).toEqual({ ok: true });
    expect(result.readout).toBeNull();
  });
});

describe("what a Submit writes", () => {
  let dir: string;
  let data: DataFiles;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rhyme-bee-add-route-"));
    data = openDataFiles(dir);
    data.supplement.append([{ word: "hat", readings: [["HH", "AE1", "T"]], date: "2026-08-01", by: "maintainer", note: "" }]);
    data.tierOverrides.append([{ word: "hat", verdict: "bonus", measured: 1, decided: "2026-08-01T00:00:00.000Z", note: "" }]);
    data.demotions.append([{ word: "kate", reason: "proper-noun" }]);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("adds the readings and the misses, and leaves the Tier verdicts and Demotions as they were", async () => {
    // A Tier verdict can never be regenerated (ADR-0015).
    const verdicts = [data.tierOverrides.text(), data.demotions.text()];
    const { handler } = endpoint({
      runAdds: (words, aim, appealed) => add(words, aim, {
        data,
        appealed,
        author: async ({ word }) => (word === "gleeb" ? ["G", "L", "AH1", "S", "T"] : null),
        context: evidenceContextFrom({ pronunciations: new Map(), words: new Set(), names: new Set() }),
      }),
    });
    const answered = await call(handler, submit({ date: "2026-08-10", words: ["gleeb", "zorp"] }));

    expect(answered.status).toBe(200);
    expect(data.supplement.text()).toContain("gleeb,G L AH1 S T,");
    expect(data.deferredReadings.text()).toContain('"word":"zorp"');
    expect([data.tierOverrides.text(), data.demotions.text()]).toEqual(verdicts);
  });
});

describe("what the endpoint refuses, and writes nothing for", () => {
  it("answers anything but POST with this route's own refusal", async () => {
    const { handler, acts } = endpoint();
    for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
      const answered = await call(handler, { ...submit(batch), method });

      expect(answered.status).toBe(405);
      expect(answered.headers["Allow"]).toBe("POST");
      expect(JSON.parse(answered.body)).toEqual({
        error: "Submit queued adds with POST. The queue itself lives in the browser.",
      });
      expect(answered.nexted).toBe(false);
    }
    expect(acts).toEqual([]);
  });

  it("writes nothing and rebuilds nothing for a body the cap refused", async () => {
    const { handler, acts } = endpoint();
    const answered = await call(handler, {
      method: "POST",
      body: "x".repeat(MAX_ADD_BODY_BYTES + 1),
    });

    expect(answered.status).toBe(413);
    expect(acts).toEqual([]);
  });

  it("keeps a different sentence for each of its three error scopes", async () => {
    const thrower = (message: string) => () => {
      throw new Error(message);
    };
    const errorOf = async (answered: Answered) =>
      (JSON.parse(answered.body) as { error: string }).error;

    const staleness = await errorOf(
      await call(endpoint({ staleness: thrower("stat failed") }).handler, {
        ...submit({ date: "2026-08-10", words: [] }),
      }),
    );
    const schedule = await errorOf(
      await call(endpoint({ schedule: thrower("unreadable") }).handler, submit(batch)),
    );
    const adding = await errorOf(
      await call(
        endpoint({ runAdds: () => Promise.reject(new Error("no supplement")) }).handler,
        submit(batch),
      ),
    );

    expect(staleness).toBe(
      "Could not tell whether the Rhyme Index is stale, so nothing was rebuilt.",
    );
    expect(schedule).toBe("Could not read the schedule: unreadable");
    expect(adding).toBe("Could not add those words: no supplement");
    expect(new Set([staleness, schedule, adding]).size).toBe(3);
  });

  it("refuses a body that is not a batch of adds, and names what was wrong", async () => {
    const { handler, acts } = endpoint();
    const bodies: [string, RegExp][] = [
      ["not json at all", /batch of adds/i],
      [JSON.stringify({ words: ["bust"] }), /date/i],
      [JSON.stringify({ date: "10-08-2026", words: ["bust"] }), /date/i],
      [JSON.stringify({ date: "2026-08-10" }), /words/i],
      [JSON.stringify({ date: "2026-08-10", words: "bust" }), /words/i],
      [JSON.stringify({ date: "2026-08-10", words: ["bust", 7] }), /words/i],
      [JSON.stringify({ date: "2026-08-10", words: ["counter-thrust"] }), /not a word/i],
      [JSON.stringify({ date: "2026-08-10", words: ["bust", "BUST"] }), /same word twice/i],
      [JSON.stringify({ date: "2026-08-10", rhymeKey: "aa k t", words: ["bust"] }), /Rhyme Key/],
      [JSON.stringify({ date: "2026-08-10", rhymeKey: 42, words: ["bust"] }), /Rhyme Key/],
      [JSON.stringify({ date: null, words: ["bust"] }), /names a day or a Rhyme Key/],
    ];
    for (const [body, expected] of bodies) {
      const answered = await call(handler, { method: "POST", body });

      expect(answered.status).toBe(400);
      expect(JSON.parse(answered.body).error).toMatch(expected);
    }
    expect(acts).toEqual([]);
  });

  it("refuses an empty batch when the index already holds everything on disk", async () => {
    const { handler, acts } = endpoint();
    const answered = await call(handler, submit({ date: "2026-08-10", words: [] }));

    expect(answered.status).toBe(400);
    expect(JSON.parse(answered.body).error).toMatch(/Nothing is pending/);
    expect(acts).toEqual(["staleness"]);
  });

  it("refuses an empty batch it could not decide about, naming no path", async () => {
    const { handler, acts } = endpoint({
      staleness: () => {
        acts.push("staleness");
        throw new Error("EPERM: operation not permitted, stat 'C:\\\\Users\\\\someone\\\\dist-data'");
      },
    });
    const answered = await call(handler, submit({ date: "2026-08-10", words: [] }));

    expect(answered.status).toBe(500);
    const { error } = JSON.parse(answered.body) as { error: string };
    expect(error).toMatch(/nothing was rebuilt/i);
    expect(error).not.toMatch(/EPERM|Users|dist-data\b.*stat/);
    expect(acts).toEqual(["staleness"]);
  });

  it("refuses a date the run does not cover, since there is no key to aim at", async () => {
    const { handler, acts } = endpoint();
    const answered = await call(handler, submit({ date: "2030-01-01", words: ["bust"] }));

    expect(answered.status).toBe(400);
    expect(JSON.parse(answered.body).error).toMatch(/No Daily Puzzle is scheduled for 2030-01-01/);
    expect(acts).toEqual([]);
  });

  it("relays a schedule it could not read, rather than adding against nothing", async () => {
    const { handler, acts } = endpoint({
      schedule: () => {
        throw new Error("data/schedule.json is not a readable schedule artifact.");
      },
    });
    const answered = await call(handler, submit(batch));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toMatch(/schedule.json/);
    expect(acts).toEqual([]);
  });

  it("relays a failed add, and does not rebuild over it", async () => {
    const { handler, acts } = endpoint({
      runAdds: () => {
        acts.push("add");
        return Promise.reject(new Error("EACCES: permission denied, open '/repo/data/supplement.csv'"));
      },
    });
    const answered = await call(handler, submit(batch));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toContain("EACCES");
    expect(acts).toEqual(["add"]);
  });
});

describe("what counts as a Submit", () => {
  it("takes a day and a list of words, normalised", () => {
    expect(addWriteRequest(JSON.stringify({ date: "2026-08-10", words: [" Bust "] }))).toEqual({
      ok: true,
      date: "2026-08-10",
      words: ["bust"],
      appealed: [],
    });
  });

  it("takes the Candidates a batch was raised from, normalised the same way", () => {
    expect(
      addWriteRequest(
        JSON.stringify({ date: "2026-08-10", words: [" Bust ", "adjust"], appealed: ["BUST"] }),
      ),
    ).toEqual({
      ok: true,
      date: "2026-08-10",
      words: ["bust", "adjust"],
      appealed: ["bust"],
    });
  });

  it("takes a Rhyme Key named outright, trimmed, as the aim a Candidate supplied", () => {
    expect(
      addWriteRequest(JSON.stringify({ date: null, rhymeKey: " AA K T ", words: ["frocked"] })),
    ).toEqual({
      ok: true,
      date: null,
      rhymeKey: "AA K T",
      words: ["frocked"],
      appealed: [],
    });
  });

  it("refuses a Candidate list that is not a list of words", () => {
    const asked = addWriteRequest(
      JSON.stringify({ date: "2026-08-10", words: ["bust"], appealed: "bust" }),
    );

    expect(asked.ok).toBe(false);
    expect(asked.ok === false && asked.error).toContain("a list of words, or not at all");
  });

  it("refuses the same Candidate named twice", () => {
    const asked = addWriteRequest(
      JSON.stringify({ date: "2026-08-10", words: ["bust"], appealed: ["bust", "bust"] }),
    );

    expect(asked.ok).toBe(false);
    expect(asked.ok === false && asked.error).toContain("the same Candidate twice");
  });

  it("takes an empty list, leaving whether it means anything to the endpoint", () => {
    expect(addWriteRequest(JSON.stringify({ date: "2026-08-10", words: [] }))).toEqual({
      ok: true,
      date: "2026-08-10",
      words: [],
      appealed: [],
    });
  });

  it("refuses more words than one Submit carries", () => {
    const asked = addWriteRequest(
      JSON.stringify({ date: "2026-08-10", words: distinctWords(MAX_SUBMITTED_WORDS + 1) }),
    );

    expect(asked.ok).toBe(false);
    expect(asked.ok === false && asked.error).toMatch(
      new RegExp(`one Submit carries ${MAX_SUBMITTED_WORDS}`),
    );
  });

  it("admits the measured day's whole pile in one request", () => {
    const words = distinctWords(MEASURED_PASTE_PILE);
    const asked = addWriteRequest(JSON.stringify({ date: "2026-08-10", words }));

    expect(asked.ok).toBe(true);
    expect(asked.ok === true && asked.words).toHaveLength(MEASURED_PASTE_PILE);
  });

  it("reads a body that carries a paste-sized pile before the byte cap bites", () => {
    const body = JSON.stringify({ date: "2026-08-10", words: distinctWords(MEASURED_PASTE_PILE), appealed: [] });

    expect(body.length).toBeLessThanOrEqual(MAX_ADD_BODY_BYTES);
  });
});
