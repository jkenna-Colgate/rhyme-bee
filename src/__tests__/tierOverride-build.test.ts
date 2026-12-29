import { describe, expect, it } from "vitest";
import { serialiseTierOverride, type TierOverrideRow } from "../tierOverride.ts";
import { DEFAULT_SCORING_CONFIG, isRare } from "../scoring.ts";
import { buildTestIndex, makeTestIndex } from "../__fixtures__/index.ts";
import { ANSWER_LINE } from "../verdict.ts";

/** The Tier override sentinels are calibrated for this line (ADR-0015). */
const SHIPPED_THRESHOLD = ANSWER_LINE;

function row(over: Partial<TierOverrideRow>): string {
  return serialiseTierOverride({
    word: "objurgate",
    verdict: "bonus",
    measured: null,
    decided: "2026-08-08T00:00:00.000Z",
    note: "",
    ...over,
  });
}

describe("the override layer, merged into the composed build", () => {
  it("tiers an overridden word to Bonus, whatever its measured prevalence said", () => {
    // `collate` measures 1.8, an Answer without the override.
    const index = makeTestIndex({
      tierOverrides: row({ word: "collate", verdict: "bonus" }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    expect(index.tierOf("collate")).toEqual({ tier: "bonus", knownness: -3.0 });
  });

  it("tiers words either side of the shipped Answer line as the sitting ruled", () => {
    // `docility` measures 1.03, `servility` 0.84 and `objurgate` 0.2; the line is 1.00.
    const index = makeTestIndex({ knownnessThreshold: SHIPPED_THRESHOLD });

    expect(index.tierOf("docility").tier).toBe("answer");
    expect(index.tierOf("servility").tier).toBe("bonus");
    expect(index.tierOf("objurgate").tier).toBe("bonus");
  });

  it("keeps an `answer-rare` verdict rare on a word measured above the rare line", () => {
    // 1.8 is above the rare line, 1.278, so only the verdict makes it rare.
    const index = makeTestIndex({
      tierOverrides: row({ word: "collate", verdict: "answer-rare", measured: 1.8 }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    const { tier, knownness } = index.tierOf("collate");
    expect(tier).toBe("answer");
    expect(isRare(knownness, DEFAULT_SCORING_CONFIG)).toBe(true);
  });

  it("tiers an overridden word to a rare Answer — earning the rare bonus scoring reads separately", () => {
    // `sate` has no prevalence row in the fixture.
    const index = makeTestIndex({
      tierOverrides: row({ word: "sate", verdict: "answer-rare", measured: null }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    const { tier, knownness } = index.tierOf("sate");
    expect(tier).toBe("answer");
    expect(isRare(knownness, DEFAULT_SCORING_CONFIG)).toBe(true);
  });

  it("tiers an overridden word to an ordinary Answer, not rare", () => {
    const index = makeTestIndex({
      tierOverrides: row({ word: "objurgate", verdict: "answer-common" }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    const { tier, knownness } = index.tierOf("objurgate");
    expect(tier).toBe("answer");
    expect(isRare(knownness, DEFAULT_SCORING_CONFIG)).toBe(false);
  });

  it("leaves prevalence governing on `none`, as if no override had ever run", () => {
    const overridden = makeTestIndex({
      tierOverrides: row({ word: "impregnate", verdict: "bonus" }) + row({ word: "impregnate", verdict: "none" }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });
    const plain = makeTestIndex({ knownnessThreshold: SHIPPED_THRESHOLD });

    expect(overridden.tierOf("impregnate")).toEqual(plain.tierOf("impregnate"));
  });

  it("builds identically with no tier-overrides input at all", () => {
    const withoutInput = buildTestIndex({ knownnessThreshold: SHIPPED_THRESHOLD });
    const withEmptyText = buildTestIndex({ tierOverrides: "", knownnessThreshold: SHIPPED_THRESHOLD });

    expect(withoutInput.data.prevalence).toEqual(withEmptyText.data.prevalence);
    expect(withoutInput.index.tierOf("objurgate")).toEqual(withEmptyText.index.tierOf("objurgate"));
  });

  it("does not open a second tiering path — the override reaches Tier only through prevalence", () => {
    const { data } = buildTestIndex({
      tierOverrides: row({ word: "objurgate", verdict: "bonus" }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    expect(data.prevalence.get("objurgate")).toBe(-3.0);
  });
});

describe("the Tier moves from Session Records, merged into the composed build (#270)", () => {
  const unknown: [string, number][] = [["objurgate", -1.0]];
  const moves = "objurgate,2026-11-01T00:00:00.000Z,3,3,0.3684\n";

  it("makes a moved Bonus Word an Answer", () => {
    const before = makeTestIndex({ prevalence: unknown, knownnessThreshold: SHIPPED_THRESHOLD });
    const after = makeTestIndex({
      prevalence: unknown,
      tierMoves: moves,
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    expect(before.tierOf("objurgate").tier).toBe("bonus");
    expect(after.tierOf("objurgate").tier).toBe("answer");
  });

  it("puts the move over the editor's unlocked verdict", () => {
    const index = makeTestIndex({
      prevalence: unknown,
      tierOverrides: row({ word: "objurgate", verdict: "bonus" }),
      tierMoves: moves,
      knownnessThreshold: SHIPPED_THRESHOLD,
    });
    expect(index.tierOf("objurgate").tier).toBe("answer");
  });

  it("leaves a word under a locked verdict a Bonus Word", () => {
    const index = makeTestIndex({
      prevalence: unknown,
      tierOverrides: row({ word: "objurgate", verdict: "bonus", locked: true }),
      tierMoves: moves,
      knownnessThreshold: SHIPPED_THRESHOLD,
    });
    expect(index.tierOf("objurgate")).toEqual({ tier: "bonus", knownness: -3.0 });
  });
});

describe("an override on a lemma also re-tiers the surface forms that lemmatise to it (pinned, not asserted as intended)", () => {
  // `gates` has no prevalence row and tiers on `gate`'s. ADR-0015 speaks only of an override reaching one
  // word's Rhyme Keys, so whether this wider reach is wanted is the maintainer's to rule.
  it("re-tiers `gates` when `gate`, its lemma, is overridden", () => {
    const plain = makeTestIndex({ knownnessThreshold: SHIPPED_THRESHOLD });
    expect(plain.tierOf("gates")).toEqual({ tier: "answer", knownness: 2.4 });

    const overridden = makeTestIndex({
      tierOverrides: row({ word: "gate", verdict: "bonus" }),
      knownnessThreshold: SHIPPED_THRESHOLD,
    });

    expect(overridden.tierOf("gate")).toEqual({ tier: "bonus", knownness: -3.0 });
    expect(overridden.tierOf("gates")).toEqual({ tier: "bonus", knownness: -3.0 });
  });
});
