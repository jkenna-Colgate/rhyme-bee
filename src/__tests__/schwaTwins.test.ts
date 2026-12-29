import { describe, expect, it } from "vitest";
import { schwaTwinOf } from "../schwaTwins.ts";

describe("schwaTwinOf", () => {
  it.each([
    ["EH SH AH N", "EH SH N"], // session
    ["EH K SH AH N", "EH K SH N"], // rejection / subsection
    ["AA JH IH K AH L", "AA JH IH K L"], // technological, as CMUdict writes it
    ["EY SH AH N AH L", "EY SH AH N L"], // operational (two AHs; only the last is touched)
    ["AH T AH N", "AH T N"], // button/mutton/glutton — schwa after a consonant
    ["UW L", "UW AH L"], // cool / gruel — vowel-preceded, but L absorbs it
  ])("links %j and %j both ways", (a, b) => {
    expect(schwaTwinOf(a)).toBe(b);
    expect(schwaTwinOf(b)).toBe(a);
  });

  it.each([
    ["AY N", "lion/line: nasal after a vowel does not reduce"],
    ["AY AH N", "lion, from the other side"],
    ["UW N", "moon: guards against twinning with ruin's UW AH N"],
    ["UW AH N", "ruin itself"],
    ["IY AH M", "museum: IY never absorbs the schwa, even before M"],
    ["EY AA N", "crayon: AA is a full vowel, never a schwa"],
  ])("refuses %j — %s", (key) => {
    expect(schwaTwinOf(key)).toBeNull();
  });

  it("never turns a stressed anchor AH into a bogus consonant-only key", () => {
    // `AH N` is `sun`: its AH is the stressed vowel, not a droppable schwa.
    expect(schwaTwinOf("AH N")).not.toBe("N");
  });

  it("is reversible: applying it twice returns the original key", () => {
    for (const key of ["EH SH AH N", "EH SH N", "UW L", "UW AH L", "AH T AH N", "AH T N"]) {
      const twin = schwaTwinOf(key);
      expect(twin).not.toBeNull();
      expect(schwaTwinOf(twin!)).toBe(key);
    }
  });
});
