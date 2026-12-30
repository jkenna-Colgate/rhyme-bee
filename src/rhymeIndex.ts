import { markReadings, type AppendedFrom, type MarkedReading } from "./appendedReadings.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";
import { normaliseWord } from "./cmudict.ts";
import { mergeWeakVowels } from "./normalise.ts";
import { Derivation, IndexDataSource } from "./derivation.ts";
import { knownStem } from "./lemmatise.ts";
import { respell } from "./respelling.ts";
import { keysCountingAs } from "./schwaTwins.ts";
import { tierFor, type Tier, type Verdict } from "./verdict.ts";
import { isWeakRhyme } from "./weakRhyme.ts";

export interface SeedWord {
  word: string;
  rhymeKey: RhymeKey;
}

export interface PuzzleEntry {
  word: string;
  length: number;
  knownness: number | null;
  pronunciation: Pronunciation;
  respelling: string;
}

/** A `PuzzleEntry` without the respelling, which curation, counting every family, should not pay for. */
export interface FamilyMember {
  word: string;
  length: number;
  knownness: number | null;
  /** The reading whose Rhyme Key put this word in the family. */
  pronunciation: Pronunciation;
  tier: Tier;
}

/** `members` still holds the Seed Word: `splitFamily` takes it out. */
export interface RhymeFamily {
  rhymeKey: RhymeKey;
  members: FamilyMember[];
  /** The Schwa Twin that counts as this key, if any (`schwaTwins.ts`). `members` already holds its words. */
  mergedKeys: RhymeKey[];
}

export function splitFamily(
  family: RhymeFamily,
  seedWord: string,
): { answers: FamilyMember[]; bonusWords: FamilyMember[] } {
  const seed = normaliseWord(seedWord);
  const answers: FamilyMember[] = [];
  const bonusWords: FamilyMember[] = [];
  for (const member of family.members) {
    if (member.word === seed) continue;
    (member.tier === "answer" ? answers : bonusWords).push(member);
  }
  return { answers, bonusWords };
}

export interface Puzzle {
  seed: SeedWord;
  seedRespelling: string;
  answers: PuzzleEntry[];
  bonusWords: PuzzleEntry[];
}

export interface RhymeIndexData {
  pronunciations: Map<string, Pronunciation[]>;
  appendedFrom: AppendedFrom;
  /**
   * Each word a scoring-only Normalisation changed -> its readings without it,
   * which a Weak Rhyme is worked out from (ADR-0020). A word not here reads the
   * same both ways.
   */
  unmergedReadings?: Map<string, Pronunciation[]>;
  words: Set<string>;
  names: Set<string>;
  prevalence: Map<string, number>;
  unconfirmedRhymes?: Map<string, RhymeKey[]>;
}

export interface RhymeIndexConfig {
  knownnessThreshold: number;
}

const VALID_SUBMISSION = /^[a-z]+$/;

const byMemberWord = (a: FamilyMember, b: FamilyMember) => a.word.localeCompare(b.word);

/** The Rhyme test, for every caller. A reading on the key itself comes before one on its Schwa Twin. */
export function matchingPronunciation(seedKey: RhymeKey, prons: readonly Pronunciation[]): Pronunciation | null {
  for (const key of keysCountingAs(seedKey)) {
    for (const pron of prons) {
      if (rhymeKeyOf(pron) === key) return pron;
    }
  }
  return null;
}

export class RhymeIndex {
  readonly #data: RhymeIndexData;
  readonly #config: RhymeIndexConfig;

  readonly derivation: Derivation;

  constructor(data: RhymeIndexData, config: RhymeIndexConfig) {
    this.#data = data;
    this.#config = config;
    this.derivation = new Derivation(new IndexDataSource(data));
  }

  rhymeKeysOf(word: string): RhymeKey[] {
    const prons = this.#data.pronunciations.get(normaliseWord(word)) ?? [];
    const keys: RhymeKey[] = [];
    for (const pron of prons) {
      const key = rhymeKeyOf(pron);
      if (key !== null && !keys.includes(key)) keys.push(key);
    }
    return keys;
  }

  isAmbiguous(word: string): boolean {
    return this.rhymeKeysOf(word).length > 1;
  }

  hasWord(word: string): boolean {
    return this.#data.words.has(normaliseWord(word));
  }

  /** Demoted names included. */
  isName(word: string): boolean {
    return this.#data.names.has(normaliseWord(word));
  }

  readingsOf(word: string): MarkedReading[] {
    const w = normaliseWord(word);
    return markReadings(this.#data.pronunciations.get(w) ?? [], this.#data.appendedFrom.get(w));
  }

  unmergedReadingsOf(word: string): Pronunciation[] {
    const w = normaliseWord(word);
    return this.#data.unmergedReadings?.get(w) ?? this.#data.pronunciations.get(w) ?? [];
  }

  *wordhoodEntries(): Generator<readonly [string, Pronunciation[]]> {
    for (const [word, prons] of this.#data.pronunciations) {
      if (this.#data.words.has(word)) yield [word, prons];
    }
  }

  /**
   * The key must come from a reading the data transcribed, never one Normalisation
   * appended, because the Seed Word is spoken and respelled in it (ADR-0002).
   */
  pinSeed(word: string, rhymeKey?: RhymeKey): SeedWord {
    const keys = this.rhymeKeysOf(word);
    if (rhymeKey !== undefined) {
      if (!keys.includes(rhymeKey)) {
        throw new Error(
          `Cannot pin seed "${word}" to ${rhymeKey}: not one of its Rhyme Keys (${keys.join(", ") || "none"}).`,
        );
      }
      this.#requireBaseKey(word, rhymeKey);
      return { word: normaliseWord(word), rhymeKey };
    }
    if (keys.length === 1) {
      this.#requireBaseKey(word, keys[0]!);
      return { word: normaliseWord(word), rhymeKey: keys[0]! };
    }
    if (keys.length === 0) {
      throw new Error(`Cannot pin seed "${word}": no pronunciation found.`);
    }
    throw new Error(
      `Cannot pin seed "${word}": ${keys.length} pronunciations (${keys.join(", ")}). Pass a rhymeKey.`,
    );
  }

  /**
   * The inferred key is checked as well as an explicit one, because nothing stops
   * stress promotion giving a word its first Rhyme Key.
   */
  #requireBaseKey(word: string, rhymeKey: RhymeKey): void {
    const hasBaseReading = this.readingsOf(word).some(
      ({ pronunciation, madeFrom }) => madeFrom === null && rhymeKeyOf(pronunciation) === rhymeKey,
    );
    if (!hasBaseReading) {
      throw new Error(
        `Cannot pin seed "${word}" to ${rhymeKey}: every reading on that key is a generated ` +
          `variant, and a Seed must be spoken in a reading the dictionary actually transcribed.`,
      );
    }
  }

  /** `alreadySubmitted` holds the normalised words already accepted this Puzzle. */
  adjudicate(
    seed: SeedWord,
    submission: string,
    alreadySubmitted: ReadonlySet<string> = new Set(),
  ): Verdict {
    const word = normaliseWord(submission);

    if (!VALID_SUBMISSION.test(word)) {
      return { outcome: "rejected", reason: "malformed" };
    }
    if (word === normaliseWord(seed.word)) {
      return { outcome: "rejected", reason: "is-the-seed-word" };
    }
    if (alreadySubmitted.has(word)) {
      return { outcome: "rejected", reason: "already-submitted" };
    }

    // An Unconfirmed Rhyme lifts a word whose reading misses the key (an Overrule) or that has none (a
    // Missing Reading); a Weak Rhyme lifts only a word that does not rhyme.
    const verdict = this.#adjudicateWord(seed, word);
    if (verdict.outcome !== "rejected") return verdict;
    if (
      (verdict.reason === "does-not-rhyme" || verdict.reason === "not-a-known-word") &&
      this.isUnconfirmedRhyme(word, seed.rhymeKey)
    ) {
      return { outcome: "unconfirmed", length: word.length };
    }
    if (verdict.reason === "does-not-rhyme" && this.#isWeakRhyme(seed, word)) {
      return { outcome: "weak", length: word.length };
    }
    return verdict;
  }

  /**
   * The Seed Word is heard one way, so only its unmerged readings that the
   * weak-vowel merge would put on its pinned Rhyme Key take part.
   */
  #isWeakRhyme(seed: SeedWord, word: string): boolean {
    const pinned = this.unmergedReadingsOf(seed.word).filter(
      (reading) => matchingPronunciation(seed.rhymeKey, [mergeWeakVowels(reading)]) !== null,
    );
    return isWeakRhyme(pinned, this.unmergedReadingsOf(word));
  }

  /** On any Rhyme Key when none is given, which curation asks so a listed word never becomes a Seed Word. */
  isUnconfirmedRhyme(word: string, rhymeKey?: RhymeKey): boolean {
    const keys = this.#data.unconfirmedRhymes?.get(normaliseWord(word));
    if (keys === undefined) return false;
    return rhymeKey === undefined ? keys.length > 0 : keys.includes(rhymeKey);
  }

  #adjudicateWord(seed: SeedWord, word: string): Verdict {
    if (!this.#data.words.has(word)) {
      if (this.#data.names.has(word)) {
        return { outcome: "rejected", reason: "proper-noun" };
      }
      return { outcome: "rejected", reason: "not-a-known-word" };
    }

    // A word in the word list may have no reading (`founds`). It never got a
    // rhyme test, so it is `not-a-known-word`, not `does-not-rhyme`.
    const prons = this.#data.pronunciations.get(word) ?? [];
    if (prons.length === 0) {
      return { outcome: "rejected", reason: "not-a-known-word" };
    }
    const match = matchingPronunciation(seed.rhymeKey, prons);
    if (!match) {
      const used = prons[0];
      return {
        outcome: "rejected",
        reason: "does-not-rhyme",
        ...(used ? { pronunciation: used, respelling: respell(used) } : {}),
      };
    }

    const { tier, knownness } = this.#tier(word);
    return {
      outcome: tier,
      pronunciation: match,
      respelling: respell(match),
      length: word.length,
      knownness,
    };
  }

  /**
   * One scan of the word list: a caller wanting every key should ask `families()`,
   * not loop over this. `mergedKeys` names the Schwa Twin whether or not a word
   * uses it.
   */
  familyOf(rhymeKey: RhymeKey): RhymeFamily {
    const members: FamilyMember[] = [];
    for (const [word, prons] of this.wordhoodEntries()) {
      const member = this.#memberOf(word, prons, rhymeKey);
      if (member) members.push(member);
    }
    members.sort(byMemberWord);
    return { rhymeKey, members, mergedKeys: keysCountingAs(rhymeKey).filter((key) => key !== rhymeKey) };
  }

  /**
   * Every family, in one scan of the word list. Schwa Twins that words use both of
   * make one family, under the key with the schwa: the data mostly transcribes that
   * one, so a Seed Word can be pinned to it.
   */
  families(): Map<RhymeKey, RhymeFamily> {
    const entriesOn = new Map<RhymeKey, (readonly [string, Pronunciation[]])[]>();
    for (const entry of this.wordhoodEntries()) {
      for (const key of this.rhymeKeysOf(entry[0])) {
        const entries = entriesOn.get(key);
        if (entries) entries.push(entry);
        else entriesOn.set(key, [entry]);
      }
    }

    const families = new Map<RhymeKey, RhymeFamily>();
    for (const key of entriesOn.keys()) {
      const keys = keysCountingAs(key).filter((k) => entriesOn.has(k));
      const [rhymeKey, ...mergedKeys] = keys.sort((a, b) => b.length - a.length);
      if (key !== rhymeKey) continue;
      const entries = new Map(keys.flatMap((k) => entriesOn.get(k)!));
      const members = [...entries].map(([word, prons]) => this.#memberOf(word, prons, key)!);
      families.set(key, { rhymeKey, members: members.sort(byMemberWord), mergedKeys });
    }
    return families;
  }

  buildPuzzle(seed: SeedWord): Puzzle {
    const { answers, bonusWords } = splitFamily(this.familyOf(seed.rhymeKey), seed.word);
    const toEntry = (member: FamilyMember): PuzzleEntry => ({
      word: member.word,
      length: member.length,
      knownness: member.knownness,
      pronunciation: member.pronunciation,
      respelling: respell(member.pronunciation),
    });

    // In its pinned reading, so a homograph like `bass` is shown in the one reading its Rhyme Key fixes.
    const seedProns = this.#data.pronunciations.get(normaliseWord(seed.word)) ?? [];
    const seedMatch = matchingPronunciation(seed.rhymeKey, seedProns);
    const seedRespelling = seedMatch ? respell(seedMatch) : "";

    return {
      seed,
      seedRespelling,
      answers: answers.map(toEntry),
      bonusWords: bonusWords.map(toEntry),
    };
  }

  tierOf(word: string): { tier: Tier; knownness: number | null } {
    return this.#tier(normaliseWord(word));
  }

  /**
   * The word `tierOf` read the knownness from, so another signal from the
   * prevalence data is read through the same word rather than a stem chosen again.
   */
  knownStemOf(word: string): string | null {
    return this.#knownStem(normaliseWord(word))?.stem ?? null;
  }

  get knownnessThreshold(): number {
    return this.#config.knownnessThreshold;
  }

  #memberOf(
    word: string,
    prons: Pronunciation[],
    rhymeKey: RhymeKey,
  ): FamilyMember | null {
    const match = matchingPronunciation(rhymeKey, prons);
    if (!match) return null;
    const { tier, knownness } = this.#tier(word);
    return { word, length: word.length, knownness, pronunciation: match, tier };
  }

  /**
   * A word missing from the prevalence data is a Bonus Word, so a coverage gap
   * never refuses a real word (ADR-0003).
   */
  #tier(word: string): { tier: Tier; knownness: number | null } {
    const known = this.#knownStem(word);
    if (known === null) return { tier: "bonus", knownness: null };
    return {
      tier: tierFor(known.value, this.#config.knownnessThreshold),
      knownness: known.value,
    };
  }

  #knownStem(word: string): { stem: string; value: number } | null {
    return knownStem(
      this.derivation.lemmaCandidates(word),
      (candidate) => this.#data.prevalence.get(candidate),
    );
  }
}
