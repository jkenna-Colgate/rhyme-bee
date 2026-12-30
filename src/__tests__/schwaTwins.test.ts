import { describe, expect, it } from "vitest";
import { keysCountingAs } from "../schwaTwins.ts";

describe("which Rhyme Keys count as one", () => {
  it.each([
    ["EH SH AH N", "EH SH N"], // session
    ["EH K SH AH N", "EH K SH N"], // rejection / subsection
    ["AA JH IH K AH L", "AA JH IH K L"], // technological, as CMUdict writes it
    ["EY SH AH N AH L", "EY SH AH N L"], // operational (two AHs; only the last is touched)
    ["AH T AH N", "AH T N"], // button/mutton/glutton — schwa after a consonant
    ["UW L", "UW AH L"], // cool / gruel — vowel-preceded, but L absorbs it
    ["AH L", "AH AH L"], // dull: its AH is the stressed vowel, so its twin gains a schwa
  ])("counts %j and %j as each other, the key asked about first", (a, b) => {
    expect(keysCountingAs(a)).toEqual([a, b]);
    expect(keysCountingAs(b)).toEqual([b, a]);
  });

  it.each([
    ["AY N", "lion/line: nasal after a vowel does not reduce"],
    ["AY AH N", "lion, from the other side"],
    ["UW N", "moon: guards against twinning with ruin's UW AH N"],
    ["UW AH N", "ruin itself"],
    ["IY AH M", "museum: IY never absorbs the schwa, even before M"],
    ["AO R M", "storm: a liquid keeps the schwa of forum"],
    ["AO R AH M", "forum itself"],
    ["EY AA N", "crayon: AA is a full vowel, never a schwa"],
    ["AH N", "sun: its AH is the stressed vowel, not a droppable schwa"],
    ["EY T", "ate: no sonorant at the end"],
    ["ER", "fur: one sound"],
  ])("leaves %j alone: %s", (key) => {
    expect(keysCountingAs(key)).toEqual([key]);
  });
});
