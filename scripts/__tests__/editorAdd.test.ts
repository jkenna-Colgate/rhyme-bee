/**
 * Slice: judging a night's `add` words as a value. `resolveAddOutcome` has
 * never been testable before this — it judged each word and printed the
 * judgement in the same breath — so these are the first assertions about the
 * five cases an add actually distinguishes: refused, already reads, reads on
 * another key, written, and deferred (with its reason).
 *
 * The pinned-source context is built by hand rather than read off `data/`, and
 * the agent is a stub rather than a subprocess — the same reason
 * `readScheduledDay`'s tests build a fixture index instead of opening the
 * built artifact.
 *
 * The last slice is the exception, and says why: `add` reads `data/` itself, so
 * the only thing it stubs is the agent and the two files it writes to.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Derivation, IndexDataSource } from "../../src/derivation.ts";
import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import type { EvidenceContext, WordEvidence } from "../../src/supplementEvidence.ts";
import type { AddTarget } from "../../web/src/editor/addOutcome.ts";
import { parseSchedule } from "../../src/schedule.ts";
import { add, pinnedEvidenceContext, printAddOutcome, resolveAddOutcome, targetIn, type AgentAuthor } from "../editorAdd.ts";
import { parseDeferredReadings } from "../editorDeferred.ts";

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

// "EY T" — the Rhyme Key GLOSSARY.md itself uses for "ate": both "gate" (a
// direct reading) and "ate" (the tail of a compound split below) read on it.
const TARGET: RhymeKey = "EY T";
const AIM: AddTarget = { target: TARGET, provenance: "test" };

const ctx = context({
  pronunciations: [
    ["gate", [["G", "EY1", "T"]]],
    ["cat", [["K", "AE1", "T"]]],
    ["tin", [["T", "IH1", "N"]]],
    ["ate", [["EY1", "T"]]],
  ],
  names: ["kate"],
});

/** Never called for a word the pure judgement never reaches an agent for. */
const unreachable = vi.fn(async ({ word }: WordEvidence): Promise<Pronunciation | null> => {
  throw new Error(`agent should not have been asked about "${word}"`);
});

describe("resolveAddOutcome", () => {
  it("returns a value rather than printing", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await resolveAddOutcome(["gate"], AIM, ctx, unreachable);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    log.mockRestore();
    error.mockRestore();
  });

  it("names the target and provenance it was aimed at", async () => {
    const outcome = await resolveAddOutcome([], AIM, ctx, unreachable);
    expect(outcome.target).toBe(TARGET);
    expect(outcome.provenance).toBe("test");
    expect(outcome.words).toEqual([]);
  });

  it("refuses a Proper Noun outright, never reaching a direct-reading check", async () => {
    const outcome = await resolveAddOutcome(["Kate"], AIM, ctx, unreachable);
    expect(outcome.words).toEqual([{ outcome: "refused-name", word: "kate" }]);
  });

  it("reports a word that already reads on the target as needing nothing, carrying the reading", async () => {
    const outcome = await resolveAddOutcome(["gate"], AIM, ctx, unreachable);
    expect(outcome.words).toEqual([
      {
        outcome: "already-reads",
        word: "gate",
        readings: [{ phonemes: ["G", "EY1", "T"], key: "EY T" }],
      },
    ]);
  });

  it("reports a word that reads on another key as a correction, carrying every reading it already has", async () => {
    const outcome = await resolveAddOutcome(["cat"], AIM, ctx, unreachable);
    expect(outcome.words).toEqual([
      {
        outcome: "reads-on-another-key",
        word: "cat",
        readings: [{ phonemes: ["K", "AE1", "T"], key: "AE T" }],
      },
    ]);
  });

  it("writes a reading composed from a compound split, carrying the parts", async () => {
    const outcome = await resolveAddOutcome(["tinate"], AIM, ctx, unreachable);
    expect(outcome.words).toEqual([
      {
        outcome: "written",
        word: "tinate",
        phonemes: ["T", "IH1", "N", "EY2", "T"],
        composed: {
          phonemes: ["T", "IH1", "N", "EY2", "T"],
          key: TARGET,
          head: { word: "tin", phonemes: ["T", "IH1", "N"] },
          tail: { word: "ate", phonemes: ["EY1", "T"] },
        },
      },
    ]);
  });

  it("writes a reading the agent authored once no split reaches the target", async () => {
    const author = vi.fn(async ({ word }: WordEvidence) =>
      word === "gleeb" ? (["G", "L", "EY1", "T"] as Pronunciation) : null,
    );
    const outcome = await resolveAddOutcome(["gleeb"], AIM, ctx, author);
    expect(outcome.words).toEqual([
      { outcome: "written", word: "gleeb", phonemes: ["G", "L", "EY1", "T"], composed: null },
    ]);
    // `isWord` and `direct` are here to pin that what reaches the seam is the
    // record the caller gathered, not a word and a target packed into an object
    // literal — which is the whole of what this parameter change buys.
    expect(author).toHaveBeenCalledWith(
      expect.objectContaining({ word: "gleeb", target: TARGET, isWord: false, direct: [] }),
    );
  });

  it("defers a word the agent did not answer for", async () => {
    const author = vi.fn(async () => null);
    const outcome = await resolveAddOutcome(["zorp"], AIM, ctx, author);
    expect(outcome.words).toEqual([
      { outcome: "deferred", word: "zorp", reason: "agent-unavailable", proposed: null },
    ]);
  });

  it("defers a word whose agent-proposed reading fails verification, keeping the proposal", async () => {
    const author = vi.fn(async () => ["F", "L", "AA1", "B"] as Pronunciation);
    const outcome = await resolveAddOutcome(["flurb"], AIM, ctx, author);
    expect(outcome.words).toEqual([
      {
        outcome: "deferred",
        word: "flurb",
        reason: "agent-reading-failed-verification",
        proposed: ["F", "L", "AA1", "B"],
      },
    ]);
  });

  it("partitions a mixed list into every case, independently and in order", async () => {
    const author = vi.fn(async ({ word }: WordEvidence) => {
      if (word === "gleeb") return ["G", "L", "EY1", "T"] as Pronunciation;
      if (word === "zorp") return null;
      throw new Error(`unexpected agent call for "${word}"`);
    });
    const outcome = await resolveAddOutcome(
      ["Kate", "gate", "cat", "tinate", "gleeb", "zorp"],
      AIM,
      ctx,
      author,
    );
    expect(outcome.words.map((w) => [w.word, w.outcome])).toEqual([
      ["kate", "refused-name"],
      ["gate", "already-reads"],
      ["cat", "reads-on-another-key"],
      ["tinate", "written"],
      ["gleeb", "written"],
      ["zorp", "deferred"],
    ]);
  });
});

/**
 * `printAddOutcome` renders every case verbatim over the real CLI (see the
 * ticket's manual byte-diff), except the two that go through the agent: a
 * live `claude` subprocess is exactly what the stub above exists to avoid.
 * These lock down that rendering the same way — against the value, not a
 * subprocess — so the trap the ticket calls out (verifying the happy path and
 * missing a regression in a failure path only the agent reaches) has an
 * assertion behind it rather than just a read of the code.
 */
describe("printAddOutcome", () => {
  function captured(outcome: Awaited<ReturnType<typeof resolveAddOutcome>>): string[] {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: string) => {
      lines.push(line);
    });
    printAddOutcome(outcome);
    log.mockRestore();
    return lines;
  }

  it("renders a reading the agent authored, and the written summary", async () => {
    const author = vi.fn(async () => ["G", "L", "EY1", "T"] as Pronunciation);
    const outcome = await resolveAddOutcome(["gleeb"], AIM, ctx, author);

    expect(captured(outcome)).toEqual([
      "",
      "  Adding 1 word(s) against EY T  ·  test",
      "",
      "  gleeb",
      "    no compound split reaches EY T — asking the agent to author one.",
      "    the agent proposed  G L EY1 T  — verified against EY T.",
      "",
      "  1 reading(s) appended to data/supplement.dict.",
      "  Commit it, then npm run deploy — the fix applies to every Puzzle",
      "  the word appears in, and a Session already in progress picks it up.",
      "",
    ]);
  });

  it("renders a word the agent did not answer for, and the deferred summary", async () => {
    const author = vi.fn(async () => null);
    const outcome = await resolveAddOutcome(["zorp"], AIM, ctx, author);

    expect(captured(outcome)).toEqual([
      "",
      "  Adding 1 word(s) against EY T  ·  test",
      "",
      "  zorp",
      "    no compound split reaches EY T — asking the agent to author one.",
      "    the agent did not answer. Deferred.",
      "",
      "  1 word(s) appended to data/deferred-readings.jsonl for a later pass.",
      "",
    ]);
  });

  it("renders a word the agent proposed but failed verification, naming the proposal", async () => {
    const author = vi.fn(async () => ["F", "L", "AA1", "B"] as Pronunciation);
    const outcome = await resolveAddOutcome(["flurb"], AIM, ctx, author);

    expect(captured(outcome)).toEqual([
      "",
      "  Adding 1 word(s) against EY T  ·  test",
      "",
      "  flurb",
      "    no compound split reaches EY T — asking the agent to author one.",
      "    the agent proposed  F L AA1 B, which does not reach EY T. Deferred.",
      "",
      "  1 word(s) appended to data/deferred-readings.jsonl for a later pass.",
      "",
    ]);
  });

  it("renders 'Nothing to write' when every word was refused or already read", async () => {
    const outcome = await resolveAddOutcome(["Kate", "gate"], AIM, ctx, unreachable);
    const lines = captured(outcome);
    expect(lines.at(-2)).toBe("  Nothing to write.");
  });
});

/**
 * Slice: the two writes, end to end. Everything above judges words and never
 * touches a file; `add` is the function that appends, and until the seam was
 * raised to it (#171) nothing could call it without spawning `claude -p` and
 * writing into the repository's own `data/`.
 *
 * The author is stubbed and the two paths point at a temp dir, so what is
 * asserted here is the thing the value alone cannot prove: that a `written`
 * word reaches `supplement.dict` and a `deferred` one reaches
 * `deferred-readings.jsonl`, each in the file the other one is not in.
 *
 * The pinned-source context is the real one — `add` reads `data/` itself and
 * that is not injected, deliberately: the words below are nonsense precisely so
 * that no reading can be found for them and every one of them reaches the
 * stubbed agent. The real `claude -p` spawn and its argv stay uncovered, here
 * as before.
 */

describe("add, over a temp dir with a stubbed agent", () => {
  let dir: string;
  let supplementPath: string;
  let deferredPath: string;
  // Parsing the pinned sources costs most of a second, and no test here writes to them.
  let pinned: EvidenceContext;

  beforeAll(() => {
    pinned = pinnedEvidenceContext();
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rhyme-bee-add-"));
    supplementPath = join(dir, "supplement.dict");
    deferredPath = join(dir, "deferred-readings.jsonl");
    // The supplement is appended to, never created: the real file is committed
    // and the pass only ever adds a section to it.
    writeFileSync(supplementPath, "");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Authors for the words named and refuses every other, so a miss is explicit. */
  function authoring(readings: Record<string, Pronunciation>): AgentAuthor {
    return async ({ word }) => readings[word] ?? null;
  }

  function lines(path: string): string[] {
    return readFileSync(path, "utf8").split("\n").filter(Boolean);
  }

  it("appends an accepted word's reading to the supplement", async () => {
    const outcome = await add(["gleeb"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
    });

    expect(outcome.words).toEqual([
      { outcome: "written", word: "gleeb", phonemes: ["G", "L", "EY1", "T"], composed: null },
    ]);
    expect(lines(supplementPath).at(-1)).toBe("gleeb G L EY1 T");
    expect(existsSync(deferredPath)).toBe(false);
  });

  /**
   * The provenance an add raised from the Candidate Queue carries into the file
   * that outlives the pass (#178). The section header already says a reading was
   * verified against the day's Rhyme Key; what it cannot say, and what this
   * adds, is that a *player* is the reason the word was looked at.
   *
   * A whole-line comment above the entry rather than a gloss after it, because
   * `applySupplement` strips only lines that start with `#` — a trailing comment
   * would be read as phonemes and the entry would be nonsense.
   */
  it("records that a player Appealed a word, above the reading it wrote", async () => {
    await add(["gleeb"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
      appealed: ["gleeb"],
    });

    const written = lines(supplementPath);
    expect(written.at(-1)).toBe("gleeb G L EY1 T");
    expect(written.at(-2)).toBe(
      "# gleeb: a player Appealed this word — raised from the Candidate Queue (test).",
    );
  });

  it("leaves a word the editor typed with no comment of its own", async () => {
    await add(["gleeb"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
    });

    expect(readFileSync(supplementPath, "utf8")).not.toContain("Appealed");
  });

  /**
   * A batch can hold both, and the note belongs to the word rather than to the
   * batch: an editor reading the supplement later must be able to tell which of
   * two adjacent readings a player asked for.
   */
  it("notes only the words a player asked for in a mixed batch", async () => {
    await add(["gleeb", "zorp"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"], zorp: ["Z", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
      appealed: ["zorp"],
    });

    expect(lines(supplementPath).slice(-3)).toEqual([
      "gleeb G L EY1 T",
      "# zorp: a player Appealed this word — raised from the Candidate Queue (test).",
      "zorp Z EY1 T",
    ]);
  });

  /**
   * The note is attached by normalised spelling, which is what `gatherEvidence`
   * reports on the outcome and what the endpoint's parser has already applied —
   * so a caller holding the word in another spelling still gets the right line
   * annotated rather than none.
   */
  it("matches an Appealed word by the spelling the outcome reports", async () => {
    await add(["gleeb"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
      appealed: ["  Gleeb "],
    });

    expect(lines(supplementPath).at(-2)).toContain("a player Appealed this word");
  });

  it("writes no comment for an Appealed word that never reached a reading", async () => {
    await add(["zorp"], AIM, {
      author: authoring({}),
      supplementPath,
      deferredPath,
      context: pinned,
      appealed: ["zorp"],
    });

    expect(readFileSync(supplementPath, "utf8")).toBe("");
  });

  it("appends a deferred word to the deferred queue, with the key it must reach", async () => {
    const outcome = await add(["zorp"], AIM, {
      author: authoring({}),
      supplementPath,
      deferredPath,
      context: pinned,
    });

    expect(outcome.words).toEqual([
      { outcome: "deferred", word: "zorp", reason: "agent-unavailable", proposed: null },
    ]);
    const [entry] = lines(deferredPath).map((line) => JSON.parse(line));
    expect(entry).toMatchObject({ word: "zorp", rhymeKey: TARGET, reason: "agent-unavailable" });
    expect(typeof entry.timestamp).toBe("string");
    expect(readFileSync(supplementPath, "utf8")).toBe("");
  });

  /**
   * The reading is what the editor judges when the queue's second section is
   * read back (#181), and until it was written here the record said only that
   * *something* had been refused — a judgement offered over a reading nobody
   * could see. Read back through the parser that reads the real file, so the
   * write and the read are held to one shape rather than two.
   */
  it("records the reading a proposal was refused for, so it can be judged later", async () => {
    const missed: Pronunciation = ["F", "L", "AA1", "B"];
    await add(["zorp"], AIM, {
      author: authoring({ zorp: missed }),
      supplementPath,
      deferredPath,
      context: pinned,
    });

    expect(parseDeferredReadings(readFileSync(deferredPath, "utf8"))).toEqual([
      {
        word: "zorp",
        rhymeKey: TARGET,
        reason: "agent-reading-failed-verification",
        proposed: missed,
        timestamp: expect.any(String),
      },
    ]);
    expect(readFileSync(supplementPath, "utf8")).toBe("");
  });

  it("sends each word of a mixed batch to the file its outcome names", async () => {
    const outcome = await add(["gleeb", "zorp"], AIM, {
      author: authoring({ gleeb: ["G", "L", "EY1", "T"] }),
      supplementPath,
      deferredPath,
      context: pinned,
    });

    expect(outcome.words.map((w) => [w.word, w.outcome])).toEqual([
      ["gleeb", "written"],
      ["zorp", "deferred"],
    ]);
    const supplement = readFileSync(supplementPath, "utf8");
    expect(supplement).toContain("gleeb G L EY1 T");
    expect(supplement).not.toContain("zorp");
    const deferred = readFileSync(deferredPath, "utf8");
    expect(deferred).toContain('"word":"zorp"');
    expect(deferred).not.toContain("gleeb");
  });
});

describe("an add aimed at a date past the first lap (#257)", () => {
  const schedule = parseSchedule(
    JSON.parse(readFileSync(new URL("../../data/schedule.json", import.meta.url), "utf8")),
  )!;

  it("lands on the Rhyme Key of the day the date repeats", () => {
    // Tuesday 2027-04-20 repeats Tuesday 2026-08-04, the cage Puzzle.
    expect(targetIn(schedule, "2027-04-20")).toEqual({
      target: "EY JH",
      provenance: "2027-04-20, the cage Puzzle",
      seed: "cage",
    });
    expect(targetIn(schedule, "2027-04-20")?.target).toBe(targetIn(schedule, "2026-08-04")?.target);
  });

  it("finds nothing before the Schedule begins", () => {
    expect(targetIn(schedule, "2026-08-02")).toBeNull();
  });
});
