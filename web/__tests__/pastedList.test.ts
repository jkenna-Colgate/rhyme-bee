import { describe, expect, it } from "vitest";
import type { DayWord, ScheduledDayReadout } from "../../scripts/editor/editorDay.ts";
import type { Pronunciation } from "../../src/phonology.ts";
import type { EvidenceReply, WordFacts } from "../src/editor/evidence.ts";
import type { AddOutcome, WordOutcome } from "../../scripts/editor/addOutcome.ts";
import {
  joinPastedList,
  mergeRefusals,
  pileToAccept,
  refusedReadings,
  type WordWithoutReading,
} from "../src/editor/pastedList.ts";

const DATE = "2026-08-15";
const IDIOTIC = "AA T IH K";

function letters(n: number): string {
  return n
    .toString(26)
    .split("")
    .map((digit) => String.fromCharCode(97 + parseInt(digit, 26)))
    .join("");
}

function word(spelling: string, knownness: number | null = 0.5): DayWord {
  return { word: spelling, length: spelling.length, knownness };
}

function day(answers: string[], bonusWords: string[] = []): ScheduledDayReadout {
  const facts = { answerCount: answers.length, maxScore: 100, difficulty: 0.4 };
  return {
    outcome: "day",
    date: DATE,
    weekday: "Sat",
    week: 3,
    seed: "idiotic",
    seedRespelling: "id-ee-OT-ik",
    rhymeKey: IDIOTIC,
    facts,
    drift: {
      date: DATE,
      weekday: "Sat",
      seed: "idiotic",
      rhymeKey: IDIOTIC,
      recorded: { answerCount: facts.answerCount, difficulty: facts.difficulty },
      recomputed: facts,
      weekdayBand: { weekday: "Sat", min: 0, max: 1 },
      sizeBand: { min: 1, max: 500 },
      drifted: false,
      reasons: [],
    },
    answers: answers.map((spelling) => word(spelling)),
    bonusWords: bonusWords.map((spelling) => word(spelling)),
  };
}

describe("joinPastedList", () => {
  it("drops a pasted word the day already serves as an Answer, and counts it", () => {
    const joined = joinPastedList("chaotic\nnecrotic", day(["chaotic"]));

    expect(joined.covered).toBe(1);
    expect(joined.residue).toEqual(["necrotic"]);
  });

  it("drops a pasted word the day already serves as a Bonus Word", () => {
    const joined = joinPastedList("zymotic\nnecrotic", day(["chaotic"], ["zymotic"]));

    expect(joined.covered).toBe(1);
    expect(joined.residue).toEqual(["necrotic"]);
  });

  it("counts the covered words rather than listing them", () => {
    const joined = joinPastedList("chaotic\nhypnotic\nnecrotic", day(["chaotic", "hypnotic"]));

    expect(joined).toEqual({
      pasted: 3,
      covered: 2,
      residue: ["necrotic"],
      lookup: ["necrotic"],
      piles: null,
    });
  });

  it("keeps the residue in the order the pasted list gave it", () => {
    const joined = joinPastedList("necrotic\nbiotic\northotic", day(["chaotic"]));

    expect(joined.residue).toEqual(["necrotic", "biotic", "orthotic"]);
  });

  it("drops phrases, hyphenated entries and affix fragments silently", () => {
    const joined = joinPastedList(
      "necrotic\nhard hat\nsemi-chaotic\n-otic\notic-",
      day(["chaotic"]),
    );

    expect(joined).toEqual({
      pasted: 1,
      covered: 0,
      residue: ["necrotic"],
      lookup: ["necrotic", "chaotic"],
      piles: null,
    });
  });

  it("drops malformed entries silently", () => {
    const joined = joinPastedList("necrotic\nb1otic\nchaotic¹\nx.y\n'", day([]));

    expect(joined).toEqual({
      pasted: 1,
      covered: 0,
      residue: ["necrotic"],
      lookup: ["necrotic"],
      piles: null,
    });
  });

  it("absorbs surrounding whitespace, blank lines, casing and duplicates", () => {
    const joined = joinPastedList(
      "  Necrotic \n\n\nBIOTIC\n necrotic\nnecrotic  \n",
      day(["chaotic"]),
    );

    expect(joined).toEqual({
      pasted: 2,
      covered: 0,
      residue: ["necrotic", "biotic"],
      lookup: ["necrotic", "biotic", "chaotic"],
      piles: null,
    });
  });

  it("reads a comma-separated paste as entries, not as one phrase", () => {
    const joined = joinPastedList("chaotic, necrotic, hard hat", day(["chaotic"]));

    expect(joined).toEqual({
      pasted: 2,
      covered: 1,
      residue: ["necrotic"],
      lookup: ["necrotic"],
      piles: null,
    });
  });

  it("returns empty piles for an empty paste rather than failing", () => {
    const nothing = { pasted: 0, covered: 0, residue: [], lookup: [], piles: null };

    expect(joinPastedList("", day(["chaotic"]))).toEqual(nothing);
    expect(joinPastedList("   \n\n", day(["chaotic"]))).toEqual(nothing);
  });

  it("accepts a paste of any size, with no cap in the tool", () => {
    const entries = Array.from({ length: 5000 }, (_, i) => `word${letters(i)}`);
    const joined = joinPastedList(entries.join("\n"), day(["chaotic"]));

    expect(joined.pasted).toBe(5000);
    expect(joined.residue).toHaveLength(5000);
  });

  it("drops a space-separated paste entire, rather than reading it as words", () => {
    const joined = joinPastedList("chaotic necrotic biotic", day(["chaotic"]));

    expect(joined).toEqual({ pasted: 0, covered: 0, residue: [], lookup: [], piles: null });
  });

  it("joins to nothing when the readout is not a day", () => {
    const nothing = { pasted: 0, covered: 0, residue: [], lookup: [], piles: null };

    expect(joinPastedList("necrotic\nbiotic", null)).toEqual(nothing);
    expect(
      joinPastedList("necrotic\nbiotic", {
        outcome: "not-scheduled",
        date: DATE,
        firstDate: "2026-08-01",
      }),
    ).toEqual(nothing);
  });
});

function facts(word: string, over: Partial<WordFacts> = {}): WordFacts {
  return {
    word,
    target: IDIOTIC,
    isWord: true,
    isName: false,
    direct: [],
    rhymesDirectly: false,
    relatives: [],
    composed: null,
    knownness: 0.5,
    ...over,
  };
}

function evidence(words: WordFacts[], rhymeKey = IDIOTIC): EvidenceReply {
  return { rhymeKey, words };
}

function composed(phonemes: Pronunciation, key = IDIOTIC) {
  return {
    phonemes,
    key,
    head: { word: "robo", phonemes: ["R", "OW1", "B", "OW0"] as Pronunciation },
    tail: { word: "tic", phonemes: ["T", "IH1", "K"] as Pronunciation },
  };
}

describe("joinPastedList: the residue, split on wordhood", () => {
  it("has no piles at all until evidence for the residue arrives", () => {
    const joined = joinPastedList("necrotic\nbiotic", day(["chaotic"]));

    expect(joined.residue).toEqual(["necrotic", "biotic"]);
    expect(joined.piles).toBeNull();
  });

  it("puts a word with wordhood and no reading in the main pile", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([facts("necrotic", { knownness: 0.83 })]),
    );

    expect(joined.piles?.withoutReading).toEqual([
      { word: "necrotic", knownness: 0.83, composed: null },
    ]);
    expect(joined.piles?.demotable).toEqual([]);
  });

  it("orders the main pile by knownness, best known first", () => {
    const joined = joinPastedList(
      "cirrhotic\nmacrobiotic\nnecrotic\northotic",
      day(["chaotic"]),
      evidence([
        facts("cirrhotic", { knownness: 0.46 }),
        facts("macrobiotic", { knownness: 0.95 }),
        facts("necrotic", { knownness: 0.83 }),
        facts("orthotic", { knownness: 0.78 }),
      ]),
    );

    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual([
      "macrobiotic",
      "necrotic",
      "orthotic",
      "cirrhotic",
    ]);
  });

  it("keeps a word with no prevalence row in the main pile, ordered last", () => {
    const joined = joinPastedList(
      "zymotic\ncirrhotic\nnecrotic",
      day(["chaotic"]),
      evidence([
        facts("zymotic", { knownness: null }),
        facts("cirrhotic", { knownness: 0.46 }),
        facts("necrotic", { knownness: 0.83 }),
      ]),
    );

    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual([
      "necrotic",
      "cirrhotic",
      "zymotic",
    ]);
  });

  it("leaves two unmeasured words in the order the paste gave them", () => {
    const joined = joinPastedList(
      "zymotic\nazotic",
      day(["chaotic"]),
      evidence([facts("zymotic", { knownness: null }), facts("azotic", { knownness: null })]),
    );

    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["zymotic", "azotic"]);
  });

  it("marks a compound whose composed reading reaches the day's key", () => {
    const reading = composed(["R", "OW1", "B", "OW0", "T", "IH2", "K"]);
    const joined = joinPastedList(
      "robotic",
      day(["chaotic"]),
      evidence([facts("robotic", { composed: reading })]),
    );

    expect(joined.piles?.withoutReading).toEqual([
      { word: "robotic", knownness: 0.5, composed: reading },
    ]);
  });

  it("does not mark a compound no split reaches the day's key for", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([facts("necrotic", { composed: null })]),
    );

    expect(joined.piles?.withoutReading).toEqual([
      { word: "necrotic", knownness: 0.5, composed: null },
    ]);
  });

  it("drops a composed reading that landed on some other key", () => {
    // `composeReading` puts every candidate through `verifyReading`, exact equality
    // against the target (ADR-0014), so nothing upstream should offer this.
    const joined = joinPastedList(
      "robotic",
      day(["chaotic"]),
      evidence([
        facts("robotic", { composed: composed(["R", "OW1", "B", "AA2", "T"], "AA T") }),
      ]),
    );

    expect(joined.piles?.withoutReading).toEqual([
      { word: "robotic", knownness: 0.5, composed: null },
    ]);
  });

  it("offers a word absent from the word list as a demotion", () => {
    const joined = joinPastedList(
      "quotic",
      day(["chaotic"]),
      evidence([facts("quotic", { isWord: false, knownness: null })]),
    );

    expect(joined.piles?.demotable).toEqual([
      { word: "quotic", reason: "not-a-known-word", writes: false },
    ]);
    expect(joined.piles?.withoutReading).toEqual([]);
  });

  it("offers a Proper Noun as a name rather than putting it in the main pile", () => {
    const joined = joinPastedList(
      "scotic",
      day(["chaotic"]),
      evidence([facts("scotic", { isWord: false, isName: true, knownness: null })]),
    );

    expect(joined.piles?.demotable).toEqual([
      { word: "scotic", reason: "proper-noun", writes: false },
    ]);
    expect(joined.piles?.withoutReading).toEqual([]);
  });

  it("offers a name the word list still holds as a name all the same", () => {
    // `data/words.txt` and `data/names.txt` overlap: `kate` is in both.
    const joined = joinPastedList(
      "kate",
      day(["chaotic"]),
      evidence([facts("kate", { isWord: true, isName: true, knownness: 0.4 })]),
    );

    expect(joined.piles?.demotable).toEqual([
      { word: "kate", reason: "proper-noun", writes: true },
    ]);
    expect(joined.piles?.withoutReading).toEqual([]);
  });

  it("orders a word measured below zero above one with no row at all", () => {
    // `data/prevalence.csv` is not a 0–1 scale: 1,531 rows sit below −1.
    const joined = joinPastedList(
      "zymotic\nazotic",
      day(["chaotic"]),
      evidence([facts("zymotic", { knownness: null }), facts("azotic", { knownness: -4.2 })]),
    );

    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["azotic", "zymotic"]);
  });

  it("holds a word we already read on another key apart from both piles", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([
        facts("necrotic", {
          direct: [{ phonemes: ["N", "EH1", "K", "R", "AA1", "T", "IH0", "K"], key: "AA T IH K" }],
        }),
      ]),
    );

    expect(joined.piles?.withoutReading).toEqual([]);
    expect(joined.piles?.demotable).toEqual([]);
    expect(joined.piles?.readsElsewhere).toEqual([
      { word: "necrotic", readings: [{ respelling: "NEH-krah-tih-k", key: "AA T IH K" }] },
    ]);
  });

  it("splits a mixed residue into all three piles at once", () => {
    const joined = joinPastedList(
      "biotic\nkate\nquadratic\nmacrobiotic",
      day(["chaotic"]),
      evidence([
        facts("biotic", { knownness: 0.89 }),
        facts("kate", { isWord: false, isName: true, knownness: null }),
        facts("quadratic", {
          direct: [{ phonemes: ["R", "OW1", "B", "AA2", "T", "IH0", "K"], key: "AA T IH K" }],
        }),
        facts("macrobiotic", { knownness: 0.95 }),
      ]),
    );

    expect(joined.covered).toBe(0);
    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["macrobiotic", "biotic"]);
    expect(joined.piles?.readsElsewhere.map((entry) => entry.word)).toEqual(["quadratic"]);
    expect(joined.piles?.demotable.map((entry) => entry.word)).toEqual(["kate"]);
  });

  it("offers no pile at all for a word the demotion list already names", () => {
    const joined = joinPastedList(
      "kate\nnecrotic",
      day(["chaotic"]),
      evidence([facts("kate", { isName: true, knownness: 0.4 }), facts("necrotic")]),
      new Set(["kate"]),
    );

    expect(joined.piles?.demotable).toEqual([]);
    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["necrotic"]);
  });

  it("keeps a demoted word out of the main pile too, not just the demotions", () => {
    const joined = joinPastedList(
      "lbs",
      day(["chaotic"]),
      evidence([facts("lbs", { knownness: 0.2 })]),
      new Set(["lbs"]),
    );

    expect(joined.piles).toEqual({
      omittedAnswers: [],
      withoutReading: [],
      readsElsewhere: [],
      demotable: [],
    });
  });

  it("counts a demoted word in the residue all the same", () => {
    const joined = joinPastedList(
      "kate\nnecrotic",
      day(["chaotic"]),
      evidence([facts("kate", { isName: true }), facts("necrotic")]),
      new Set(["kate"]),
    );

    expect(joined).toMatchObject({ pasted: 2, covered: 0, residue: ["kate", "necrotic"] });
    expect(joined.piles).not.toBeNull();
  });

  it("still counts what the day covers, and never piles it", () => {
    const joined = joinPastedList(
      "chaotic\nnecrotic",
      day(["chaotic"]),
      evidence([facts("necrotic", { knownness: 0.83 })]),
    );

    expect(joined).toMatchObject({ pasted: 2, covered: 1, residue: ["necrotic"] });
    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["necrotic"]);
  });

  it("refuses evidence gathered against another Rhyme Key", () => {
    // Composition is aimed at one target (ADR-0014).
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([facts("necrotic")], "EY T"),
    );

    expect(joined.piles).toBeNull();
  });

  it("returns empty piles for an empty residue, rather than none at all", () => {
    const joined = joinPastedList("chaotic", day(["chaotic"]), evidence([]));

    expect(joined.piles).toEqual({
      omittedAnswers: [],
      withoutReading: [],
      readsElsewhere: [],
      demotable: [],
    });
  });

  it("refuses evidence that does not answer about the whole residue", () => {
    const joined = joinPastedList(
      "necrotic\nbiotic",
      day(["chaotic"]),
      evidence([facts("necrotic")]),
    );

    expect(joined.residue).toEqual(["necrotic", "biotic"]);
    expect(joined.piles).toBeNull();
  });

  it("spends evidence that answers about more than the residue", () => {
    const joined = joinPastedList(
      "chaotic\nnecrotic",
      day(["chaotic"]),
      evidence([facts("necrotic"), facts("chaotic")]),
    );

    expect(joined.piles?.withoutReading.map((entry) => entry.word)).toEqual(["necrotic"]);
  });
});

function pile(...words: (string | WordWithoutReading)[]): WordWithoutReading[] {
  return words.map((entry) =>
    typeof entry === "string" ? { word: entry, knownness: 0.5, composed: null } : entry,
  );
}

function outcome(words: WordOutcome[], target = IDIOTIC): AddOutcome {
  return { target, provenance: "the day", seed: "idiotic", words };
}

function failed(word: string, proposed: Pronunciation): WordOutcome {
  return { outcome: "deferred", word, reason: "agent-reading-failed-verification", proposed };
}

function written(word: string): WordOutcome {
  return {
    outcome: "written",
    word,
    phonemes: ["R", "OW0", "B", "AA1", "T", "IH0", "K"],
    composed: null,
  };
}

describe("joinPastedList: the day's Answers the list omits", () => {
  /** `kay-AH-tih-k` is what `K EY0 AA1 T IH0 K` respells to. */
  const CHAOTIC: Pronunciation = ["K", "EY0", "AA1", "T", "IH0", "K"];
  const HYPNOTIC: Pronunciation = ["HH", "IH0", "P", "N", "AA1", "T", "IH0", "K"];

  it("puts a day Answer the paste leaves out in its own pile, respelled", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([
        facts("necrotic"),
        facts("chaotic", { direct: [{ phonemes: CHAOTIC, key: IDIOTIC }] }),
      ]),
    );

    expect(joined.piles?.omittedAnswers).toEqual([
      { word: "chaotic", readings: [{ respelling: "kay-AH-tih-k", key: IDIOTIC }] },
    ]);
  });

  it("leaves an Answer the paste does hold out of the pile, whatever its casing", () => {
    const joined = joinPastedList(
      "CHAOTIC\nnecrotic",
      day(["chaotic"]),
      evidence([facts("necrotic")]),
    );

    expect(joined.piles?.omittedAnswers).toEqual([]);
  });

  it("leaves Bonus Words out of the pile entirely", () => {
    const joined = joinPastedList(
      "chaotic",
      day(["chaotic"], ["zymotic"]),
      evidence([]),
    );

    expect(joined.lookup).toEqual([]);
    expect(joined.piles?.omittedAnswers).toEqual([]);
  });

  it("shows every reading we hold, with the key each of them lands on", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["tear"]),
      evidence([
        facts("necrotic"),
        facts("tear", {
          direct: [
            { phonemes: ["T", "IH1", "R"], key: "IH R" },
            { phonemes: ["T", "EH1", "R"], key: "EH R" },
          ],
        }),
      ]),
    );

    expect(joined.piles?.omittedAnswers).toEqual([
      {
        word: "tear",
        readings: [
          { respelling: "TEER", key: "IH R" },
          { respelling: "TAIR", key: "EH R" },
        ],
      },
    ]);
  });

  it("keeps the Answers in the day's own order", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic", "hypnotic"]),
      evidence([
        facts("necrotic"),
        facts("chaotic", { direct: [{ phonemes: CHAOTIC, key: IDIOTIC }] }),
        facts("hypnotic", { direct: [{ phonemes: HYPNOTIC, key: IDIOTIC }] }),
      ]),
    );

    expect(joined.piles?.omittedAnswers.map((entry) => entry.word)).toEqual([
      "chaotic",
      "hypnotic",
    ]);
  });

  it("leaves out an Answer the game no longer holds", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic", "algiers"]),
      evidence([
        facts("necrotic"),
        facts("chaotic", { direct: [{ phonemes: CHAOTIC, key: IDIOTIC }] }),
      ]),
      new Set(["algiers"]),
    );

    expect(joined.lookup).toEqual(["necrotic", "chaotic"]);
    expect(joined.piles?.omittedAnswers.map((entry) => entry.word)).toEqual(["chaotic"]);
  });

  it("asks one lookup about the residue and the absent Answers together", () => {
    const joined = joinPastedList("necrotic\nbiotic", day(["chaotic", "hypnotic"]));

    expect(joined.lookup).toEqual(["necrotic", "biotic", "chaotic", "hypnotic"]);
  });

  it("asks about nothing at all when the paste held no words", () => {
    expect(joinPastedList("", day(["chaotic"])).lookup).toEqual([]);
    expect(joinPastedList("chaotic necrotic biotic", day(["chaotic"])).lookup).toEqual([]);
  });

  it("splits the residue even when the evidence is short of an absent Answer", () => {
    const joined = joinPastedList(
      "necrotic",
      day(["chaotic"]),
      evidence([facts("necrotic", { knownness: 0.83 })]),
    );

    expect(joined.piles?.withoutReading).toEqual([
      { word: "necrotic", knownness: 0.83, composed: null },
    ]);
    expect(joined.piles?.omittedAnswers).toEqual([]);
  });
});

describe("pileToAccept", () => {
  it("carries the whole pile when nothing has been tried yet", () => {
    expect(pileToAccept(pile("necrotic", "orthotic", "cirrhotic"), new Map()).words).toEqual([
      "necrotic",
      "orthotic",
      "cirrhotic",
    ]);
  });

  it("carries a word no compound split reaches, rather than only the composed ones", () => {
    const composes: WordWithoutReading = {
      word: "robotic",
      knownness: 0.9,
      composed: composed(["R", "OW0", "B", "AA1", "T", "IH0", "K"]),
    };

    expect(pileToAccept(pile(composes, "necrotic"), new Map())).toEqual({
      words: ["robotic", "necrotic"],
      composes: 1,
    });
  });

  it("holds back a word whose sourced reading failed verification", () => {
    const refused = new Map([["necrotic", "neh-KROT-ik"]]);

    expect(pileToAccept(pile("necrotic", "orthotic"), refused).words).toEqual(["orthotic"]);
  });

  it("keeps the pile's own order, which is knownness descending", () => {
    expect(pileToAccept(pile("macrobiotic", "biotic", "necrotic"), new Map()).words).toEqual([
      "macrobiotic",
      "biotic",
      "necrotic",
    ]);
  });

  it("carries nothing when every word in the pile was refused", () => {
    const refused = new Map([
      ["necrotic", "neh-KROT-ik"],
      ["orthotic", "or-THOT-ik"],
    ]);

    expect(pileToAccept(pile("necrotic", "orthotic"), refused)).toEqual({
      words: [],
      composes: 0,
    });
  });

  it("carries nothing from an empty pile", () => {
    expect(pileToAccept([], new Map())).toEqual({ words: [], composes: 0 });
  });

  it("counts nothing as composing when no split reaches the key", () => {
    expect(pileToAccept(pile("necrotic", "orthotic"), new Map()).composes).toBe(0);
  });

  it("does not count a composing word the refusals held back", () => {
    const composes: WordWithoutReading = {
      word: "robotic",
      knownness: 0.9,
      composed: composed(["R", "OW0", "B", "AA1", "T", "IH0", "K"]),
    };
    const refused = new Map([["robotic", "ROH-bo-tik"]]);

    expect(pileToAccept(pile(composes, "necrotic"), refused)).toEqual({
      words: ["necrotic"],
      composes: 0,
    });
  });
});

describe("refusedReadings", () => {
  it("finds nothing before any add has run", () => {
    expect(refusedReadings(null, IDIOTIC)).toEqual(new Map());
  });

  it("names the word against what was proposed for it, respelled", () => {
    const refused = refusedReadings(
      outcome([failed("necrotic", ["N", "EH1", "K", "R", "AH0", "T"])]),
      IDIOTIC,
    );

    expect([...refused.keys()]).toEqual(["necrotic"]);
    expect(refused.get("necrotic")).not.toContain("EH1");
  });

  it("leaves a word the agent never answered about out of the map", () => {
    const unavailable: WordOutcome = {
      outcome: "deferred",
      word: "orthotic",
      reason: "agent-unavailable",
      proposed: null,
    };

    expect(refusedReadings(outcome([unavailable]), IDIOTIC)).toEqual(new Map());
  });

  it("leaves a word that was written out of the map", () => {
    const written: WordOutcome = {
      outcome: "written",
      word: "robotic",
      phonemes: ["R", "OW0", "B", "AA1", "T", "IH0", "K"],
      composed: null,
    };

    expect(refusedReadings(outcome([written]), IDIOTIC)).toEqual(new Map());
  });

  it("refuses an outcome judged against another Rhyme Key", () => {
    const elsewhere = outcome([failed("necrotic", ["N", "EH1", "K"])], "AH S T");

    expect(refusedReadings(elsewhere, IDIOTIC)).toEqual(new Map());
  });

  it("holds every refused reading in one batch", () => {
    const refused = refusedReadings(
      outcome([
        failed("necrotic", ["N", "EH1", "K"]),
        { outcome: "refused-name", word: "kate" },
        failed("orthotic", ["AO1", "R", "TH"]),
      ]),
      IDIOTIC,
    );

    expect([...refused.keys()]).toEqual(["necrotic", "orthotic"]);
  });
});

describe("mergeRefusals", () => {
  it("holds nothing before any add has run", () => {
    expect(mergeRefusals(new Map(), null, IDIOTIC)).toEqual(new Map());
  });

  it("adds what this outcome refused", () => {
    const merged = mergeRefusals(
      new Map(),
      outcome([failed("necrotic", ["N", "EH1", "K", "R", "AH0", "T"])]),
      IDIOTIC,
    );

    expect([...merged.keys()]).toEqual(["necrotic"]);
  });

  it("keeps a refusal an earlier request made when a later one says nothing about it", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    const merged = mergeRefusals(held, outcome([written("robotic")]), IDIOTIC);

    expect(merged.get("necrotic")).toBe("neh-KROT-ik");
  });

  it("carries every standing refusal alongside a new one", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    const merged = mergeRefusals(
      held,
      outcome([failed("orthotic", ["AO1", "R", "TH"])]),
      IDIOTIC,
    );

    expect([...merged.keys()]).toEqual(["necrotic", "orthotic"]);
  });

  it("clears the mark on a word this outcome wrote a reading for", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    const merged = mergeRefusals(held, outcome([written("necrotic")]), IDIOTIC);

    expect(merged.has("necrotic")).toBe(false);
  });

  it("clears one word's mark and leaves the rest standing", () => {
    const held = new Map([
      ["necrotic", "neh-KROT-ik"],
      ["orthotic", "or-THOT-ik"],
    ]);

    const merged = mergeRefusals(held, outcome([written("necrotic")]), IDIOTIC);

    expect([...merged.keys()]).toEqual(["orthotic"]);
  });

  it("leaves the held map alone rather than mutating it", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    mergeRefusals(held, outcome([written("necrotic")]), IDIOTIC);

    expect(held.has("necrotic")).toBe(true);
  });

  it("changes nothing on an outcome judged against another Rhyme Key", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);
    const elsewhere = outcome([written("necrotic"), failed("orthotic", ["AO1"])], "AH S T");

    expect(mergeRefusals(held, elsewhere, IDIOTIC)).toEqual(held);
  });

  it("changes nothing on a null outcome", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    expect(mergeRefusals(held, null, IDIOTIC)).toEqual(held);
  });

  it("leaves a word the agent never answered about unmarked", () => {
    const unavailable: WordOutcome = {
      outcome: "deferred",
      word: "orthotic",
      reason: "agent-unavailable",
      proposed: null,
    };

    expect(mergeRefusals(new Map(), outcome([unavailable]), IDIOTIC)).toEqual(new Map());
  });

  it("replaces a standing refusal with what the latest ask proposed", () => {
    const held = new Map([["necrotic", "neh-KROT-ik"]]);

    const merged = mergeRefusals(
      held,
      outcome([failed("necrotic", ["N", "IY1", "K", "R", "AH0", "T"])]),
      IDIOTIC,
    );

    expect(merged.get("necrotic")).not.toBe("neh-KROT-ik");
  });
});
