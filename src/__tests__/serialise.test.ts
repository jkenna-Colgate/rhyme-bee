import { describe, expect, it } from "vitest";
import { buildTestIndex, KNOWNNESS_THRESHOLD } from "../__fixtures__/index.ts";
import { deserialise, serialise, type SerialisedIndex } from "../serialise.ts";

describe("serialise / deserialise", () => {
  const config = { knownnessThreshold: KNOWNNESS_THRESHOLD };
  const { index: direct, data } = buildTestIndex();
  const roundTripped = deserialise(
    JSON.parse(JSON.stringify(serialise(data, config, { cmudict: "test" }))),
  );

  it.each(["late", "objurgate", "Kate", "hat", "sate"])(
    "adjudicates %j identically before and after a round trip",
    (submission) => {
      const seed = direct.pinSeed("ate");
      expect(roundTripped.adjudicate(roundTripped.pinSeed("ate"), submission)).toEqual(
        direct.adjudicate(seed, submission),
      );
    },
  );

  it("keeps what each appended reading was made from, so a Seed Word is still refused on one", () => {
    expect(roundTripped.readingsOf("module")).toEqual([
      { pronunciation: ["M", "AA1", "JH", "UW0", "L"], madeFrom: null },
      { pronunciation: ["M", "AA1", "JH", "UW2", "L"], madeFrom: ["M", "AA1", "JH", "UW0", "L"] },
    ]);
    expect(() => roundTripped.pinSeed("module", "UW L")).toThrow(/generated variant/);
  });

  it("refuses an index built before it said which readings are appended", () => {
    const { format: _, ...older } = serialise(data, config, { cmudict: "test" });
    expect(() => deserialise(older as SerialisedIndex)).toThrow(/build:index/);
  });

  it("keeps the weak vowels a Weak Rhyme reads (#260)", () => {
    // `abolish` is written "ih" in its last syllable, and a Rhyme reads "uh" there.
    expect(roundTripped.unmergedReadingsOf("abolish")).toEqual([["AH0", "B", "AA1", "L", "IH0", "SH"]]);
    expect(roundTripped.rhymeKeysOf("abolish")).toEqual(["AA L AH SH"]);
  });
});
