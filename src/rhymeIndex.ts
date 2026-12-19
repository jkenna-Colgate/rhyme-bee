/**
 * The Rhyme Index: one seam over pronunciation, wordhood and knownness data,
 * exposing `adjudicate` and `buildPuzzle`, so nothing above it needs to know what
 * a phoneme is. It is a pure function of static data: "already submitted" state
 * is passed in by the caller, never held here.
 */

import {
  bareSound,
  isVowel,
  rhymeKeyOf,
  stressOf,
  withSound,
  withStress,
  type Pronunciation,
  type RhymeKey,
} from "./phonology.ts";
import { normaliseWord } from "./cmudict.ts";
import {
  BEFORE_R_MERGES,
  GLIDING_VOWELS,
  isSyllabicConsonantVariantOf,
  mergeWeakVowels,
  RHOTIC,
  WEAK_ER,
} from "./normalise.ts";
import { Derivation, IndexDataSource } from "./derivation.ts";
import { knownStem } from "./lemmatise.ts";
import { respell } from "./respelling.ts";
import { schwaTwinOf } from "./schwaTwins.ts";
import { tierFor, type Tier, type Verdict } from "./verdict.ts";
import { isWeakRhyme } from "./weakRhyme.ts";

/** A curated Seed Word: the word itself plus its single pinned Rhyme Key. */
export interface SeedWord {
  word: string;
  rhymeKey: RhymeKey;
}

/** One member of a built Puzzle. */
export interface PuzzleEntry {
  word: string;
  length: number;
  knownness: number | null;
  pronunciation: Pronunciation;
  respelling: string;
}

/**
 * One member of a Rhyme Key's family: a `PuzzleEntry` without the respelling,
 * which curation, counting every family, should not pay for.
 */
export interface FamilyMember {
  word: string;
  length: number;
  knownness: number | null;
  /** The reading whose Rhyme Key put this word in the family. */
  pronunciation: Pronunciation;
  tier: Tier;
}

/**
 * Every wordhood-valid word that rhymes on one Rhyme Key, tiered and sorted by
 * word. The Seed Word is not yet excluded: `splitFamily` does that, once, for
 * both callers.
 */
export interface RhymeFamily {
  rhymeKey: RhymeKey;
  members: FamilyMember[];
  /**
   * The Schwa Twin keys folded into this one (`schwaTwins.ts`). `members` already
   * holds theirs; this says which keys merged.
   */
  mergedKeys: RhymeKey[];
}

/**
 * Split a family into Answers and Bonus Words for a Seed Word, excluding the Seed
 * Word itself: the one definition of that rule. Member order is preserved.
 */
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
  /** The Seed Word respelled in its pinned Rhyme Key, shown before play begins. */
  seedRespelling: string;
  answers: PuzzleEntry[];
  bonusWords: PuzzleEntry[];
}

export interface RhymeIndexData {
  /** Surface form -> its pronunciations (from CMUdict). */
  pronunciations: Map<string, Pronunciation[]>;
  /**
   * Each word a scoring-only Normalisation changed -> its readings without it,
   * which a Weak Rhyme is worked out from. Optional: absent, every word reads the
   * same both ways.
   */
  unmergedReadings?: Map<string, Pronunciation[]>;
  /** Common English words, lower-cased. The wordhood gate; excludes names. */
  words: Set<string>;
  /** Lower-cased names, used only to label a rejection as a Proper Noun. */
  names: Set<string>;
  /** Lemma -> word-prevalence score (knownness). */
  prevalence: Map<string, number>;
  /**
   * Word -> the Rhyme Keys it is an Unconfirmed Rhyme on (`src/unconfirmedRhymes.ts`).
   * Optional, so data built without it lists nothing.
   */
  unconfirmedRhymes?: Map<string, RhymeKey[]>;
}

export interface RhymeIndexConfig {
  /** Prevalence at or above which a rhyming word is an Answer, else a Bonus. */
  knownnessThreshold: number;
}

const VALID_SUBMISSION = /^[a-z]+$/;

const byMemberWord = (a: FamilyMember, b: FamilyMember) => a.word.localeCompare(b.word);

/**
 * True if `candidate` is `earlier` with one unstressed vowel promoted to secondary
 * stress, the shape stress promotion appends, or with that vowel then respelled by
 * the vowel-before-r rule (`graybeard`'s `IY0 R D` gains `IH2 R D`).
 */
function isStressPromotionVariantOf(candidate: Pronunciation, earlier: Pronunciation): boolean {
  if (candidate.length !== earlier.length) return false;
  let diffIndex = -1;
  for (let i = 0; i < earlier.length; i++) {
    if (candidate[i] === earlier[i]) continue;
    if (diffIndex !== -1) return false; // more than one phoneme differs
    diffIndex = i;
  }
  if (diffIndex === -1) return false; // identical readings, not a variant
  const original = earlier[diffIndex]!;
  if (!isVowel(original) || stressOf(original) !== 0) return false;
  const promoted = withStress(original, 2);
  if (candidate[diffIndex] === promoted) return true;
  // Vowel-before-r runs after promotion. Its "a" cannot apply: promotion stresses
  // only the last vowel, and "a" merges only before `r` and a vowel.
  const respelled = BEFORE_R_MERGES.get(bareSound(original));
  return (
    respelled !== undefined &&
    earlier[diffIndex + 1] === RHOTIC &&
    candidate[diffIndex] === withSound(promoted, respelled)
  );
}

/**
 * True if `candidate` is `earlier` with the `ER0` after `AY`, `AW` or `OY` read as
 * `R`, or that `R` as `ER0`: the shape the glide-r rule appends. Looser than the
 * rule, so a word written both ways (`fire`) has its second reading taken for
 * generated, which refuses a pin and never allows one.
 */
function isGlideRVariantOf(candidate: Pronunciation, earlier: Pronunciation): boolean {
  if (candidate.length !== earlier.length) return false;
  const diffs = earlier.flatMap((phoneme, i) => (candidate[i] === phoneme ? [] : [i]));
  if (diffs.length !== 1) return false;
  const i = diffs[0]!;
  const glide = earlier[i - 1];
  if (glide === undefined || !GLIDING_VOWELS.has(bareSound(glide))) return false;
  const [was, now] = [earlier[i], candidate[i]];
  return (was === WEAK_ER && now === RHOTIC) || (was === RHOTIC && now === WEAK_ER);
}

/**
 * True if `candidate` is a reading Normalisation appended to `earlier`, not one
 * the data transcribed. These three shapes are every appending rule (ADR-0011);
 * a replacing rule needs only an allowance in one of them where it rewrites a
 * variant differently from its source (see `RULES` in src/normalise.ts).
 */
export function isGeneratedVariantOf(candidate: Pronunciation, earlier: Pronunciation): boolean {
  return (
    isSyllabicConsonantVariantOf(candidate, earlier) ||
    isStressPromotionVariantOf(candidate, earlier) ||
    isGlideRVariantOf(candidate, earlier)
  );
}

/**
 * Fold every Schwa Twin pair in a family map into one entry under the schwa-ful
 * key, with both keys' members. `families()` files a word under its own readings'
 * keys, so without this it would disagree with `#matchingPronunciation`'s twin
 * fallback. The schwa-ful key survives, and curation picks Seed Words from it,
 * because it is the one the data transcribes; it is longer by one `AH`.
 */
function mergeSchwaTwins(raw: Map<RhymeKey, RhymeFamily>): Map<RhymeKey, RhymeFamily> {
  const schwalessOf = new Map<RhymeKey, RhymeKey>(); // schwa-ful key -> schwa-less key
  const absorbed = new Set<RhymeKey>(); // every schwa-less key folded elsewhere
  for (const key of raw.keys()) {
    const twin = schwaTwinOf(key);
    if (twin === null || !raw.has(twin)) continue;
    if (key.split(" ").length > twin.split(" ").length) {
      schwalessOf.set(key, twin);
      absorbed.add(twin);
    }
  }

  const merged = new Map<RhymeKey, RhymeFamily>();
  for (const [key, family] of raw) {
    if (absorbed.has(key)) continue; // folded into its schwa-ful sibling below
    const schwaless = schwalessOf.get(key);
    if (schwaless === undefined) {
      merged.set(key, family);
      continue;
    }
    const twinFamily = raw.get(schwaless)!;
    const byWord = new Map(family.members.map((m) => [m.word, m]));
    for (const member of twinFamily.members) {
      if (!byWord.has(member.word)) byWord.set(member.word, member);
    }
    merged.set(key, {
      rhymeKey: key,
      members: [...byWord.values()].sort(byMemberWord),
      mergedKeys: [schwaless],
    });
  }
  return merged;
}

/**
 * The reading of `prons` that rhymes on `seedKey`, or null. Exported so the build
 * asks whether an Unconfirmed Rhyme now rhymes by itself on the very rule
 * adjudication applies.
 */
export function matchingPronunciation(seedKey: RhymeKey, prons: Pronunciation[]): Pronunciation | null {
  for (const pron of prons) {
    if (rhymeKeyOf(pron) === seedKey) return pron;
  }
  const twin = schwaTwinOf(seedKey);
  if (twin !== null) {
    for (const pron of prons) {
      if (rhymeKeyOf(pron) === twin) return pron;
    }
  }
  return null;
}

export class RhymeIndex {
  readonly #data: RhymeIndexData;
  readonly #config: RhymeIndexConfig;

  /** Derivation questions, answered against this index's own data (ADR-0008). */
  readonly derivation: Derivation;

  constructor(data: RhymeIndexData, config: RhymeIndexConfig) {
    this.#data = data;
    this.#config = config;
    this.derivation = new Derivation(new IndexDataSource(data));
  }

  /** All Rhyme Keys of a surface form (one per pronunciation). */
  rhymeKeysOf(word: string): RhymeKey[] {
    const prons = this.#data.pronunciations.get(normaliseWord(word)) ?? [];
    const keys: RhymeKey[] = [];
    for (const pron of prons) {
      const key = rhymeKeyOf(pron);
      if (key !== null && !keys.includes(key)) keys.push(key);
    }
    return keys;
  }

  /** True if the word has more than one Rhyme Key (spelling reads two ways). */
  isAmbiguous(word: string): boolean {
    return this.rhymeKeysOf(word).length > 1;
  }

  /**
   * True if the surface form is in the wordhood word list. Curation tests
   * derivation against it: a word is derived only relative to other real words.
   */
  hasWord(word: string): boolean {
    return this.#data.words.has(normaliseWord(word));
  }

  /** True if the surface form is in the names data, demoted names included. */
  isName(word: string): boolean {
    return this.#data.names.has(normaliseWord(word));
  }

  /** Every reading of a surface form, in order, each marked if Normalisation appended it. */
  readingsOf(word: string): { pronunciation: Pronunciation; generated: boolean }[] {
    const prons = this.#data.pronunciations.get(normaliseWord(word)) ?? [];
    return prons.map((pronunciation, i) => ({
      pronunciation,
      generated: prons.slice(0, i).some((earlier) => isGeneratedVariantOf(pronunciation, earlier)),
    }));
  }

  /**
   * Every reading of a surface form with each weak vowel as the dictionary wrote
   * it. A Rhyme is decided on `readingsOf`; a Weak Rhyme (ADR-0020) is worked out
   * from these, so `aspirin` for `win` keeps its written "ih".
   */
  unmergedReadingsOf(word: string): Pronunciation[] {
    const w = normaliseWord(word);
    return this.#data.unmergedReadings?.get(w) ?? this.#data.pronunciations.get(w) ?? [];
  }

  /**
   * Every wordhood-valid surface form with its pronunciations: the one traversal
   * `buildPuzzle` and curation share.
   */
  *wordhoodEntries(): Generator<readonly [string, Pronunciation[]]> {
    for (const [word, prons] of this.#data.pronunciations) {
      if (this.#data.words.has(word)) yield [word, prons];
    }
  }

  /**
   * Pin a Seed Word to one Rhyme Key: its only one, or `rhymeKey` when it has
   * several (`bass`). An explicit key must be the word's own, or a typo would
   * build an incoherent Puzzle. The key must come from a reading the data
   * transcribed, never one Normalisation appended, because the Seed Word is
   * spoken and respelled in it (ADR-0002).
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
   * Refuse a Rhyme Key only an appended reading carries. A word's first reading
   * is always transcribed, so this bites only an explicit `rhymeKey`; it guards
   * the inferred key too, because nothing stops stress promotion giving a word
   * its first Rhyme Key.
   */
  #requireBaseKey(word: string, rhymeKey: RhymeKey): void {
    const hasBaseReading = this.readingsOf(word).some(
      ({ pronunciation, generated }) => !generated && rhymeKeyOf(pronunciation) === rhymeKey,
    );
    if (!hasBaseReading) {
      throw new Error(
        `Cannot pin seed "${word}" to ${rhymeKey}: every reading on that key is a generated ` +
          `variant, and a Seed must be spoken in a reading the dictionary actually transcribed.`,
      );
    }
  }

  /**
   * Adjudicate a Submission against a Seed Word. `alreadySubmitted` holds the
   * normalised words the player has already had accepted this Puzzle.
   */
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

    // An Unconfirmed Rhyme lifts a word whose reading misses the key (an
    // Overrule) or that has none (a Missing Reading); a Weak Rhyme lifts only a
    // word that does not rhyme. A Proper Noun stays rejected.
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
   * The Weak Rhyme test over the readings as the dictionary wrote them. The Seed
   * Word is heard one way, so only its unmerged readings that the weak-vowel merge
   * would put on its pinned Rhyme Key take part.
   */
  #isWeakRhyme(seed: SeedWord, word: string): boolean {
    const pinned = this.unmergedReadingsOf(seed.word).filter(
      (reading) => matchingPronunciation(seed.rhymeKey, [mergeWeakVowels(reading)]) !== null,
    );
    return isWeakRhyme(pinned, this.unmergedReadingsOf(word));
  }

  /**
   * True if the word is an Unconfirmed Rhyme on `rhymeKey`, or on any Rhyme Key
   * when none is given, which curation asks so a listed word never becomes a Seed
   * Word.
   */
  isUnconfirmedRhyme(word: string, rhymeKey?: RhymeKey): boolean {
    const keys = this.#data.unconfirmedRhymes?.get(normaliseWord(word));
    if (keys === undefined) return false;
    return rhymeKey === undefined ? keys.length > 0 : keys.includes(rhymeKey);
  }

  /** The verdict on a well-formed new Submission, by wordhood and sound alone. */
  #adjudicateWord(seed: SeedWord, word: string): Verdict {
    // A name is never valid however well it rhymes, and a non-word is a typo.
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
    const match = this.#matchingPronunciation(seed.rhymeKey, prons);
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
   * The family of one Rhyme Key, in one scan of the word list. A caller wanting
   * every key should ask `families()`, not loop over this.
   *
   * Membership includes the Schwa Twin's members through `#matchingPronunciation`
   * (`subsection` arrives through `EH K SH N`), so `mergedKeys` names the twin
   * whenever one exists, not only when a member needed it.
   */
  familyOf(rhymeKey: RhymeKey): RhymeFamily {
    const members: FamilyMember[] = [];
    for (const [word, prons] of this.wordhoodEntries()) {
      const member = this.#memberOf(word, prons, rhymeKey);
      if (member) members.push(member);
    }
    members.sort(byMemberWord);
    const twin = schwaTwinOf(rhymeKey);
    return { rhymeKey, members, mergedKeys: twin === null ? [] : [twin] };
  }

  /**
   * A family per Rhyme Key, in a single pass over the word list. Each word is
   * filed under its own readings' keys, so a Schwa Twin pair comes out as two
   * entries until `mergeSchwaTwins` folds them. That merge and the twin fallback in
   * `#matchingPronunciation` state one equivalence from two sides: change one
   * without the other and curation and adjudication disagree on the same Seed Word.
   */
  families(): Map<RhymeKey, RhymeFamily> {
    const families = new Map<RhymeKey, RhymeFamily>();
    for (const [word, prons] of this.wordhoodEntries()) {
      const seen = new Set<RhymeKey>();
      for (const pron of prons) {
        const key = rhymeKeyOf(pron);
        if (key === null || seen.has(key)) continue;
        seen.add(key);
        const member = this.#memberOf(word, prons, key);
        if (member === null) continue;
        const family = families.get(key);
        if (family) family.members.push(member);
        else families.set(key, { rhymeKey: key, members: [member], mergedKeys: [] });
      }
    }
    for (const family of families.values()) family.members.sort(byMemberWord);
    return mergeSchwaTwins(families);
  }

  /**
   * Build the Puzzle for a Seed Word: every wordhood-valid rhyming word, split into
   * Answers and Bonus Words. Deterministic, since members are sorted. Only the
   * respelling is added to the shared family.
   */
  buildPuzzle(seed: SeedWord): Puzzle {
    const { answers, bonusWords } = splitFamily(this.familyOf(seed.rhymeKey), seed.word);
    const toEntry = (member: FamilyMember): PuzzleEntry => ({
      word: member.word,
      length: member.length,
      knownness: member.knownness,
      pronunciation: member.pronunciation,
      respelling: respell(member.pronunciation),
    });

    // Respell the Seed Word in its pinned reading, so a homograph like `bass` is
    // shown in the one reading its Rhyme Key fixes.
    const seedProns = this.#data.pronunciations.get(normaliseWord(seed.word)) ?? [];
    const seedMatch = this.#matchingPronunciation(seed.rhymeKey, seedProns);
    const seedRespelling = seedMatch ? respell(seedMatch) : "";

    return {
      seed,
      seedRespelling,
      answers: answers.map(toEntry),
      bonusWords: bonusWords.map(toEntry),
    };
  }

  /**
   * The Tier and knownness of a wordhood-valid word, as `buildPuzzle` and
   * `adjudicate` judge it. Public so curation ranks without going through a family.
   */
  tierOf(word: string): { tier: Tier; knownness: number | null } {
    return this.#tier(normaliseWord(word));
  }

  /**
   * The word `tierOf` read the knownness from: the word itself, the stem
   * `knownStem` chose, or null. Public so another signal from the prevalence data
   * is read through the same word rather than a stem chosen again.
   */
  knownStemOf(word: string): string | null {
    return this.#knownStem(normaliseWord(word))?.stem ?? null;
  }

  /** The Answer line: a knownness at or above it makes an Answer, and below it a Bonus Word. */
  get knownnessThreshold(): number {
    return this.#config.knownnessThreshold;
  }

  /** The one definition of family membership, so `buildPuzzle` and curation cannot drift. */
  #memberOf(
    word: string,
    prons: Pronunciation[],
    rhymeKey: RhymeKey,
  ): FamilyMember | null {
    const match = this.#matchingPronunciation(rhymeKey, prons);
    if (!match) return null;
    const { tier, knownness } = this.#tier(word);
    return { word, length: word.length, knownness, pronunciation: match, tier };
  }

  /**
   * A literal match always wins, so a Submission keeps rhyming on the reading it
   * always matched. Only when none matches is the Seed key's Schwa Twin tried,
   * which can turn a rejection into an acceptance and never the reverse.
   */
  #matchingPronunciation(
    seedKey: RhymeKey,
    prons: Pronunciation[],
  ): Pronunciation | null {
    return matchingPronunciation(seedKey, prons);
  }

  /**
   * Tier a rhyming word by knownness, lemmatised for the lookup and never before
   * rhyme matching. A word missing from the prevalence data is a Bonus Word, so a
   * coverage gap never refuses a real word (ADR-0003); one with no row reads as its
   * best-known stem. Lemmatised through the readings: `ups` tiers on `up`, and
   * `has` does not tier on `ha`.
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
