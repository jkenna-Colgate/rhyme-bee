import { describe, expect, it } from "vitest";
import { buildSlice } from "../__fixtures__/build.ts";
import { curate } from "../curation.ts";
import type { Pronunciation } from "../phonology.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";
import { isAccepted } from "../verdict.ts";

function makeSubsectionIndex(): RhymeIndex {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const pronunciations = new Map<string, Pronunciation[]>([
    ["rejection", p("R", "IH0", "JH", "EH1", "K", "SH", "AH0", "N")],
    ["objection", p("AH0", "B", "JH", "EH1", "K", "SH", "AH0", "N")],
    // The syllabic n is written in, unlike CMUdict's reading, so that `EH K SH N` is its only Rhyme Key.
    ["subsection", p("S", "AH1", "B", "S", "EH2", "K", "SH", "N")],
  ]);
  return buildSlice(
    {
      pronunciations,
      words: ["rejection", "objection", "subsection"],
      prevalence: new Map([
        ["rejection", 2.0],
        ["objection", 2.0],
        ["subsection", 2.0],
      ]),
    },
    0,
  ).index;
}

describe("Schwa Twins collapse into one family (issue #110)", () => {
  it("reproduces the fixture shape: subsection never reaches EH K SH AH N on its own reading", () => {
    const index = makeSubsectionIndex();
    expect(index.rhymeKeysOf("subsection")).not.toContain("EH K SH AH N");
    expect(index.rhymeKeysOf("subsection")).toContain("EH K SH N");
  });

  it("treats EH K SH AH N and EH K SH N as one family, not two candidate Seeds", () => {
    const index = makeSubsectionIndex();
    const report = curate(index, { sizeBand: { min: 1, max: 10 } });
    const keys = report.families.map((f) => f.rhymeKey);

    expect(keys).toContain("EH K SH AH N");
    expect(keys).not.toContain("EH K SH N");
  });

  it("the merged family's Answer count is the union, not just the schwa-ful side's own members", () => {
    const index = makeSubsectionIndex();
    const report = curate(index, { sizeBand: { min: 1, max: 10 } });
    const family = report.families.find((f) => f.rhymeKey === "EH K SH AH N");

    // Three words, one of them the Seed Word. The schwa-ful side alone would give 1.
    expect(family?.answerCount).toBe(2);
  });

  it("subsection is accepted for a Seed pinned to the schwa-ful key (was wrongly rejected)", () => {
    const index = makeSubsectionIndex();
    const seed = index.pinSeed("rejection", "EH K SH AH N");

    expect(isAccepted(index.adjudicate(seed, "subsection"))).toBe(true);
  });

  it("subsection appears in the built Puzzle for that Seed", () => {
    const index = makeSubsectionIndex();
    const seed = index.pinSeed("rejection", "EH K SH AH N");
    const puzzle = index.buildPuzzle(seed);
    const members = [...puzzle.answers, ...puzzle.bonusWords].map((e) => e.word);

    expect(members).toContain("subsection");
  });
});

describe("adjudication is otherwise unchanged (guardrail)", () => {
  function makeSessionIndex(): RhymeIndex {
    const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
    const pronunciations = new Map<string, Pronunciation[]>([
      ["session", p("S", "EH1", "SH", "AH0", "N")],
      ["aggression", p("AH0", "G", "R", "EH1", "SH", "AH0", "N")],
      ["passion", p("P", "AE1", "SH", "AH0", "N")],
    ]);
    return buildSlice(
      {
        pronunciations,
        words: ["session", "aggression", "passion"],
        prevalence: new Map([
          ["session", 2.0],
          ["aggression", 2.0],
          ["passion", 2.0],
        ]),
      },
      0,
    ).index;
  }

  it("session still accepts aggression, its real same-family rhyme", () => {
    const index = makeSessionIndex();
    const seed = index.pinSeed("session", "EH SH AH N");

    expect(isAccepted(index.adjudicate(seed, "aggression"))).toBe(true);
  });

  it("session still rejects passion — a different stressed vowel shares no Rhyme Key", () => {
    const index = makeSessionIndex();
    const seed = index.pinSeed("session", "EH SH AH N");

    expect(index.adjudicate(seed, "passion")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });
});
