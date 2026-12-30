/**
 * The No False Accepts half of a Batch, from the command line: the hunt, the
 * Judge's two questions, and the ruling list the maintainer settles in the
 * sitting. The rules are `src/noFalseAccepts.ts`.
 *
 * Calls the model, and writes the supplement, Demotions, Declines, Tier
 * overrides and Normalisation Exceptions. Each ruling is written as it is made,
 * and the index is rebuilt once at the end of the sitting, since a rebuild takes
 * most of half a minute.
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { markReadings, type AppendedFrom, type MarkedReading } from "../../src/appendedReadings.ts";
import { rhymeBatches, WORDHOOD_BATCH, type RhymeRuling, type TierAnswer } from "../../src/judge.ts";
import {
  huntAnswers,
  noFalseAcceptsResult,
  type AppendedGroup,
  type HuntedAnswer,
  type HuntRuling,
  type ListedAnswer,
  type NoFalseAcceptsResult,
} from "../../src/noFalseAccepts.ts";
import {
  parseDecision,
  parseTier,
  parseUndecided,
  parseWrittenInAnswer,
  rulingPrompt,
  shownReadings,
  tierPrompt,
  undecidedPrompt,
  writtenInAnswerPrompt,
  type Decision,
  type RulingItem,
} from "../../src/rulingList.ts";
import { applyNormalisation } from "../../src/normalise.ts";
import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import { parsePrevalenceCsv } from "../../src/pipeline.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import type { Schedule } from "../../src/schedule.ts";
import { seedWordCheckLines, seedWordChecksAfterWrite } from "../../src/seedWord.ts";
import { SupplementRowError } from "../../src/supplement.ts";
import type { TierVerdict } from "../../src/tierOverride.ts";
import type { RebuildResult } from "../editor/rebuildResult.ts";
import { startSession, type PuzzleContext, type ScoringConfig } from "../../src/session.ts";
import { ipaReadings, parseWiktionaryExtract, wiktionaryReadings, type WiktionaryExtract } from "../../src/wiktionary.ts";
import { pinnedEvidenceContext } from "../editor/editorAdd.ts";
import { writeCorrection, type CorrectionAsk } from "../editor/editorCorrection.ts";
import { askBoth, type JudgeCalls } from "../judge/judgeRun.ts";
import type { PinnedModel } from "../judge/modelCall.ts";
import { checkLocalSources, WIKTIONARY_SOURCE } from "../index/sourceMirror.ts";
import { holdingDataFiles, type DataFiles, type HeldLine } from "../shared/dataFiles.ts";
import { INDEX_BUILD_SCRIPT } from "../shared/indexArtifact.ts";
import { repoRoot } from "../shared/repoRoot.ts";

const dataDir = resolve(repoRoot, "data");

/**
 * The pinned extract, or why there is none. CI never fetches it, so a clone that
 * has only run `npm run sources:fetch` lacks it until it is asked for by name.
 */
export function loadWiktionary(): WiktionaryExtract | { refused: string } {
  const faults = checkLocalSources(dataDir, [WIKTIONARY_SOURCE]);
  const problem = faults[0]?.problem;
  if (problem) {
    const why = { missing: "is missing", mismatch: "does not match its committed checksum", unpinned: "has no line in data/sources.sha256" }[problem];
    const fix = problem === "unpinned"
      ? `Build it with scripts/index/extract-wiktionary.ts and pin it:\n  npm run sources:upload -- ${WIKTIONARY_SOURCE}`
      : `Bring the pinned one from the mirror (the plain fetch leaves it out):\n  npm run sources:fetch -- ${WIKTIONARY_SOURCE}`;
    return { refused: `data/${WIKTIONARY_SOURCE} ${why}, so the No False Accepts hunt has no Wiktionary readings to compare. Nothing was called.\n${fix}` };
  }
  return parseWiktionaryExtract(readFileSync(resolve(dataDir, WIKTIONARY_SOURCE), "utf8"));
}

/** The Session a Seed Word starts on its Rhyme Key, or what the index said when it would not pin. */
export function sessionOn(index: RhymeIndex, seedWord: string, rhymeKey: RhymeKey, scoring: ScoringConfig): PuzzleContext | { failed: string } {
  try {
    return startSession(index, index.pinSeed(seedWord, rhymeKey), scoring);
  } catch (e) {
    return { failed: e instanceof Error ? e.message : String(e) };
  }
}

/** One Seed Word's hunt: its scored Answers and the ones sent to the Judge. */
export interface HuntDay {
  seedWord: string;
  rhymeKey: RhymeKey;
  date: string | null;
  answers: number;
  hunted: HuntedAnswer[];
}

/** The hunt over the Seed Words that pin, on the index as it stands. Calls nothing. */
export function planHunt(
  index: RhymeIndex,
  seeds: readonly { seedWord: string; rhymeKey: RhymeKey; date: string | null }[],
  scoring: ScoringConfig,
  extract: WiktionaryExtract,
): HuntDay[] {
  const facts = {
    wiktionaryReadings: (w: string) => wiktionaryReadings(extract, w),
    isName: (w: string) => index.isName(w),
    readingsOf: (w: string) => index.readingsOf(w),
  };
  return seeds.flatMap((s) => {
    const session = sessionOn(index, s.seedWord, s.rhymeKey, scoring);
    if ("failed" in session) return [];
    const answers = [...session.answerScores.keys()];
    return [{ ...s, answers: answers.length, hunted: huntAnswers(answers, s.rhymeKey, facts) }];
  });
}

/** The calls the Judge's two questions take for a hunt, before any is made, and how many Answers went as appended only. */
export function huntCalls(days: readonly HuntDay[]): { sent: number; appendedOnly: number; rhyme: number; wordhood: number } {
  const pairs = days.flatMap((d) => d.hunted.map((h) => ({ word: h.word, seedWord: d.seedWord, rhymeKey: d.rhymeKey, reasons: h.reasons })));
  const words = new Set(pairs.map((p) => p.word)).size;
  return {
    sent: pairs.length,
    appendedOnly: pairs.filter((p) => p.reasons.includes("appended-only")).length,
    rhyme: rhymeBatches(pairs).length,
    wordhood: Math.ceil(words / WORDHOOD_BATCH),
  };
}

export interface HuntLeg {
  rulings: HuntRuling[];
  calls: JudgeCalls;
  answeredBy: string[];
}

const NO_RULING: RhymeRuling = { verdict: "no-ruling", reading: null, confidence: "low", why: "no reply" };

/** Ask the Judge both questions of every hunted Answer: the rhyme prompt as it was measured, and wordhood apart from it. */
export async function judgeHunt(days: readonly HuntDay[], opts: { model: PinnedModel; run: number; label: string }): Promise<HuntLeg> {
  const pairs = days.flatMap((d) => d.hunted.map((answer) => ({ word: answer.word, seedWord: d.seedWord, rhymeKey: d.rhymeKey, answer })));
  const { rhyme, wordhood, calls, answeredBy } = await askBoth(pairs, opts);
  const rulings: HuntRuling[] = pairs.map((p) => {
    const w = wordhood.get(p.word);
    return { seedWord: p.seedWord, rhymeKey: p.rhymeKey, answer: p.answer, rhyme: rhyme.get(p) ?? NO_RULING, ...(w ? { wordhood: w } : {}) };
  });
  return { rulings, calls, answeredBy };
}

/** One word the maintainer rules on: an item of the list, or one member of a day's group, ruled as a hunted Answer. */
type RuledItem = Exclude<RulingItem, { kind: "appended-group" }>;

/** What the maintainer decided on one word, and what was written. A group's members are settled one by one. */
export interface Settled {
  item: RuledItem;
  group?: AppendedGroup;
  decision: Decision;
  wrote: string | null;
}

/** A ruling as a Batch's run saves it, once before it is written and again after. */
export type SavedRuling = Pick<Settled, "decision" | "wrote"> & {
  /** What it writes to `data/`. Gone once all of it is written, so a line taken out by hand after that stays out. */
  unwritten?: HeldLine[];
};

/** The hunted Answers settled, a group's members among them, each with its listing, which is what the gate reads. */
export function settledHunted(settled: readonly Settled[]): { listed: ListedAnswer; inGroup: boolean; decision: Decision; wrote: string | null }[] {
  return settled.flatMap((s) => (s.item.kind === "hunted" ? [{ listed: s.item.listed, inGroup: !!s.group, decision: s.decision, wrote: s.wrote }] : []));
}

/** Wiktionary's readings of a word, as ARPAbet before Normalisation, which the build applies. */
function wiktionaryOffered(extract: WiktionaryExtract, word: string): Pronunciation[] {
  return (extract.get(word) ?? []).flatMap(ipaReadings);
}

/** Rebuild the Rhyme Index, as a Batch does after each look that lands a write and once after the sitting. */
export function rebuild(): RebuildResult {
  const built = spawnSync("npx", ["tsx", INDEX_BUILD_SCRIPT], { cwd: repoRoot, shell: true, encoding: "utf8" });
  return built.status === 0 ? { ok: true } : { ok: false, error: built.stderr };
}

/** The build and the read of what it wrote, which a test replaces. */
interface IndexBuild {
  rebuild: () => RebuildResult;
  loadIndex: () => RhymeIndex;
}

/**
 * The index a sitting shows its items on. It goes stale with the first reading
 * written, which shows only if that word comes up again, so it is rebuilt on
 * demand then. A failed rebuild is not retried for the same writes.
 */
export function sittingIndex(
  start: RhymeIndex,
  build: IndexBuild,
  say: (line: string) => void = (line) => console.error(line),
): { showing: (word: string) => RhymeIndex; wroteReading: (word: string) => void } {
  let index = start;
  const stale = new Set<string>();
  return {
    wroteReading: (word) => void stale.add(word),
    showing: (word) => {
      if (!stale.has(word)) return index;
      say(`\nrebuilding the index, to show ${word} with the reading written for it in this sitting`);
      const built = build.rebuild();
      stale.clear();
      if (built.ok) index = build.loadIndex();
      else {
        say(
          `The rebuild failed, so ${word} is shown as the game read it before. What was written stays in data/supplement.csv, ` +
          `and a keep or a correction typed here replaces it.\n${built.error}`,
        );
      }
      return index;
    },
  };
}

/** The decisions that write a reading to the pronunciation supplement. */
const writesReading = (decision: Decision): boolean =>
  decision.kind === "correction" || decision.kind === "keep" || decision.kind === "confirm";

/** The decisions that write to a file the index is built from: a reading, a Demotion or a Tier verdict. A Decline does not. */
const writesIndexInput = (decision: Decision): boolean =>
  writesReading(decision) || decision.kind === "demotion" || decision.kind === "tier";

/**
 * One rebuild if a ruling wrote an index input, then the Seed Word test for each
 * reading written to a scheduled Seed Word. A failed rebuild is the caller's to
 * report; the lines written stay.
 */
export function rebuildAfterSitting(
  settled: readonly Settled[],
  deps: IndexBuild & { schedule: Schedule },
  say: (line: string) => void = (line) => console.error(line),
): { rebuilt: RebuildResult | null; seedWordLines: string[] } {
  const written = settled.filter((s) => s.wrote);
  if (!written.some((s) => writesIndexInput(s.decision))) return { rebuilt: null, seedWordLines: [] };
  say("\nrebuilding the index with what the sitting wrote");
  const rebuilt = deps.rebuild();
  const givenReadings = [...new Set(written.filter((s) => writesReading(s.decision)).map((s) => itemPair(s.item).word))];
  return {
    rebuilt,
    seedWordLines: seedWordCheckLines(seedWordChecksAfterWrite(deps.schedule.days, givenReadings, rebuilt.ok, deps.loadIndex)),
  };
}

/**
 * The supplement is read before Normalisation, so rewriting a word's readings
 * there can change how a variant is spelt: `acquittal` held as `D AH0 L` with the
 * variant `T L` comes back as `D L`, and an exception naming `T L` would name
 * nothing. So a keep that leaves the readings alone writes only the exceptions,
 * and one that changes them excepts only what is remade; the rest are `notRemade`,
 * for the maintainer to be told. What is remade can be a given reading left out:
 * `fire` is given both ways, and either makes the other.
 */
export function keepWrites(
  held: readonly MarkedReading[],
  decision: Extract<Decision, { kind: "keep" }>,
): { rewrite: boolean; excepted: Pronunciation[]; notRemade: Pronunciation[] } {
  const spelt = (reading: Pronunciation) => reading.join(" ");
  const excepted = decision.excepted ?? [];
  const given = held.filter((h) => h.madeFrom === null).map((h) => spelt(h.pronunciation));
  const kept = new Set(decision.readings.map(spelt));
  if (excepted.length && kept.size === given.length && given.every((g) => kept.has(g))) return { rewrite: false, excepted, notRemade: [] };

  const remade = appendedSpellings(decision.readings);
  const sourceOf = new Map(held.map((h) => [spelt(h.pronunciation), h.madeFrom]));
  const isKept = (reading: Pronunciation): boolean => {
    const source = sourceOf.get(spelt(reading));
    return kept.has(spelt(reading)) || (!!source && !excepted.some((e) => spelt(e) === spelt(reading)) && isKept(source));
  };
  return {
    rewrite: true,
    excepted: held.map((h) => h.pronunciation).filter((r) => remade.has(spelt(r)) && !isKept(r)),
    notRemade: excepted.filter((e) => !remade.has(spelt(e))),
  };
}

/** The readings Normalisation appends to a word given these. */
function appendedSpellings(readings: readonly Pronunciation[]): Set<string> {
  const pronunciations = new Map([["", readings.map((r) => [...r])]]);
  const appendedFrom: AppendedFrom = new Map();
  applyNormalisation({ pronunciations, appendedFrom });
  return new Set(markReadings(pronunciations.get("")!, appendedFrom.get("")).filter((r) => r.madeFrom).map((r) => r.pronunciation.join(" ")));
}

/** From the pinned norms, unpatched: a Tier verdict's measured value is the word's own row. */
const measuredPrevalence = (data: DataFiles, word: string): number | null =>
  parsePrevalenceCsv(readFileSync(resolve(data.folder, "prevalence.csv"), "utf8")).get(word) ?? null;

/**
 * Only a word with no knownness is ever Tiered an Answer here, as `answer-common`:
 * nothing measures it rare. A word that already scores is kept by writing nothing.
 */
const BATCH_TIER_VERDICT = { answer: "answer-common", bonus: "bonus" } as const satisfies Record<TierAnswer, TierVerdict>;

interface SittingContext extends IndexBuild {
  index: RhymeIndex;
  extract: WiktionaryExtract;
  today: string;
  data: DataFiles;
  /** The rulings made so far, which a resumed sitting goes on from. Each new one is added, and kept by `save`. */
  rulings: SavedRuling[];
  save: () => void;
  /** Puts a question to the maintainer. Null when nobody is there to answer. */
  ask: ((question: string) => Promise<string>) | null;
}

/** Words wait for a ruling and nobody can be asked. The run keeps what it has, for a resume at a terminal. */
export class NoTerminalError extends Error {
  constructor(waiting: number) {
    super(`${waiting} ${waiting === 1 ? "word waits" : "words wait"} for your ruling, and there is no terminal to ask you on.`);
  }
}

/** The maintainer's terminal, or null when there is none. */
export function askAtTerminal(): { ask: (question: string) => Promise<string>; close: () => void } | null {
  if (!process.stdin.isTTY) return null;
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  return { ask: (question) => terminal.question(question), close: () => terminal.close() };
}

/** The item's word and the Rhyme Key it is ruled on. */
const itemPair = (item: RuledItem): { word: string; rhymeKey: RhymeKey } =>
  item.kind === "hunted" ? { word: item.listed.answer.word, rhymeKey: item.listed.rhymeKey }
  : item.kind === "undecided" ? item.rhyme
  : item.kind === "tier" ? item.untiered
  : item.written;

/** The words of the list in the order they are put: a day's group opens into its members, each a hunted Answer. */
function ruledItems(items: readonly RulingItem[]): { item: RuledItem; group?: AppendedGroup }[] {
  return items.flatMap((item) => item.kind === "appended-group"
    ? item.group.members.map((listed) => ({ item: { kind: "hunted" as const, listed }, group: item.group }))
    : [{ item }]);
}

/** Shown once before a day's group: why the whole day is listed, and which words the Judge held. */
function groupLines(group: AppendedGroup): string[] {
  const held = group.members.filter((m) => m.doubts.length).map((m) => m.answer.word);
  return [
    `${group.seedWord} /${group.rhymeKey}/: ${group.members.length} Answers only Normalisation puts on the key, listed together ` +
    `because the Judge held ${held.join(", ")}. The Judge is an alarm for the day here, not a verdict on each word: ` +
    "rule the words of one shape alike.",
  ];
}

/** One item's prompt and the parser for the answer. A group member shows the Judge's reasoning only if it held it. */
function presentItem(item: RuledItem, index: RhymeIndex, extract: WiktionaryExtract): { lines: string[]; parse: (input: string) => Decision | null } {
  if (item.kind === "written-in-answer") {
    const { written } = item;
    return {
      lines: [
        `${written.word} for ${written.seedWord} /${written.rhymeKey}/: written in by this Batch, and an Answer by its knownness`,
        ...index.readingsOf(written.word).map((r) => `  the game reads: ${r.pronunciation.join(" ")}`),
        ...writtenInAnswerPrompt(written, index.knownnessThreshold).map((line) => `  ${line}`),
      ],
      parse: parseWrittenInAnswer,
    };
  }
  if (item.kind === "tier") {
    const { untiered, judge } = item;
    return {
      lines: [
        `${untiered.word} for ${untiered.seedWord} /${untiered.rhymeKey}/: written in by this Batch, with no knownness`,
        ...index.readingsOf(untiered.word).map((r) => `  the game reads: ${r.pronunciation.join(" ")}`),
        ...tierPrompt(untiered, judge).map((line) => `  ${line}`),
      ],
      parse: (input) => parseTier(input, judge),
    };
  }
  if (item.kind === "undecided") {
    const { rhyme } = item;
    return {
      lines: [
        `${rhyme.word} for ${rhyme.seedWord} /${rhyme.rhymeKey}/: a rhyme the Judge left undecided`,
        ...index.readingsOf(rhyme.word).map((r) => `  the game reads: ${r.pronunciation.join(" ")}`),
        ...undecidedPrompt(rhyme).map((line) => `  ${line}`),
      ],
      parse: (input) => parseUndecided(input, rhyme),
    };
  }
  const listed = item.listed;
  const word = listed.answer.word;
  const shown = shownReadings(index.readingsOf(word), wiktionaryOffered(extract, word));
  const held = listed.doubts.length > 0;
  return {
    lines: [
      `${word} for ${listed.seedWord} /${listed.rhymeKey}/: ${held ? listed.doubts.join(", ") : "not held, listed with its day's group"}`,
      ...(held
        ? [
            `  Judge, rhyme: ${listed.rhyme.verdict} (${listed.rhyme.confidence}) ${listed.rhyme.why}`,
            ...(listed.wordhood ? [`  Judge, wordhood: ${listed.wordhood.verdict} (${listed.wordhood.confidence}) ${listed.wordhood.why}`] : []),
          ]
        : []),
      `  sent for: ${listed.answer.reasons.join(", ")}`,
      ...(extract.get(word) ?? []).map((ipa) => `  Wiktionary (IPA): ${ipa}`),
      ...rulingPrompt(shown).map((line) => `  ${line}`),
    ],
    parse: (input) => parseDecision(input, shown),
  };
}

/**
 * Writes one ruling. A correction or keep replaces every reading the word had; a
 * confirm joins one. A keep that drops a reading Normalisation appended to a kept
 * one, or a given one it would then append, writes a Normalisation Exception too.
 */
export function writeRuling(
  item: RuledItem,
  decision: Decision,
  held: Parameters<typeof keepWrites>[0],
  { data, today }: { data: DataFiles; today: string },
): { wrote: string | null; changedReadings: boolean; notRemade: Pronunciation[] } {
  const { word, rhymeKey } = itemPair(item);
  const wrote: string[] = [];
  const keep = decision.kind === "keep" ? keepWrites(held, decision) : null;
  const excepted = keep?.excepted ?? [];
  const replacing = decision.kind === "correction" ? [decision.reading] : decision.kind === "keep" && keep!.rewrite ? decision.readings : [];
  const correction: CorrectionAsk | null = replacing.length
    ? { word, phonemes: replacing.at(-1)!, kept: replacing.slice(0, -1), mode: "replace" }
    : decision.kind === "confirm" ? { word, phonemes: decision.reading, mode: "join" } : null;
  if (correction) {
    const { written } = writeCorrection(correction, {
      data, context: () => pinnedEvidenceContext(data), today: () => today, source: item.kind === "hunted" ? "batch" : "batch-undecided",
    });
    wrote.push(`data/supplement.csv: ${written.map((r) => `${word} ${r.join(" ")}`).join("; ")}`);
  }
  if (excepted.length) {
    data.normalisationExceptions.append(excepted.map((reading) => ({ word, reading })));
    wrote.push(`data/normalisation-exceptions.txt: ${excepted.map((r) => `${word} ${r.join(" ")}`).join("; ")}`);
  }
  if (decision.kind === "demotion") {
    data.demotions.append([{ word, reason: decision.reason }]);
    wrote.push(`data/demotions.txt: ${word} ${decision.reason}`);
  } else if (decision.kind === "decline") {
    data.declines.append([{ word, rhymeKey }]);
    wrote.push(`data/declines.txt: ${word} ${rhymeKey}`);
  } else if (decision.kind === "tier" && (item.kind === "tier" || item.kind === "written-in-answer")) {
    // Unlocked, with the word's own prevalence row (none for a word with no knownness, or one
    // that tiers on a stem's row).
    const verdict = BATCH_TIER_VERDICT[decision.tier];
    const seedWord = item.kind === "tier" ? item.untiered.seedWord : item.written.seedWord;
    data.tierOverrides.append([{
      word, verdict, measured: item.kind === "tier" ? null : measuredPrevalence(data, word), decided: new Date().toISOString(),
      note: `Batch ${today}: written in on /${rhymeKey}/ for ${seedWord}`,
    }]);
    wrote.push(`data/tier-overrides.csv: ${word} ${verdict}`);
  }
  return { wrote: wrote.length ? wrote.join("; ") : null, changedReadings: correction !== null || excepted.length > 0, notRemade: keep?.notRemade ?? [] };
}

/**
 * Puts the list one item at a time, from the first with no ruling, and writes each
 * ruling as it is made. Called after the Batch's last model call, so a usage stop
 * never lands mid-sitting. Throws `NoTerminalError` when words are left and there
 * is nobody to ask.
 */
export async function settleRulingList(items: readonly RulingItem[], ctx: SittingContext): Promise<Settled[]> {
  const { ask, data, rulings } = ctx;
  const ruled = ruledItems(items);
  // Rebuilt only for a word listed again after a reading was written for it, so it shows what it holds now.
  const shownOn = sittingIndex(ctx.index, ctx);
  const last = rulings.at(-1);
  if (last?.unwritten) {
    writeSaved(last, ctx);
    shownOn.wroteReading(itemPair(ruled[rulings.length - 1]!.item).word);
  }
  const settled = () => rulings.map(({ decision, wrote }, i) => ({ ...ruled[i]!, decision, wrote }));
  if (rulings.length === ruled.length) return settled();
  if (!ask) throw new NoTerminalError(ruled.length - rulings.length);
  introduceList(items, { words: ruled, ruledOn: rulings.length });

  for (const [i, { item, group }] of ruled.entries()) {
    if (i < rulings.length) continue;
    const { word } = itemPair(item);
    const shownIndex = shownOn.showing(word);
    const { lines, parse } = presentItem(item, shownIndex, ctx.extract);
    if (group && (ruled[i - 1]?.group !== group || i === rulings.length)) for (const line of groupLines(group)) console.error(`\n${line}`);
    console.error(`\n[${i + 1}/${ruled.length}] ${lines[0]}`);
    for (const line of lines.slice(1)) console.error(line);
    const holdRuling = (decision: Decision | null) => {
      if (!decision) return { refused: "That does not read." };
      const holding = holdingDataFiles(data.folder);
      try {
        const { wrote, ...rest } = writeRuling(item, decision, shownIndex.readingsOf(word), { data: holding.data, today: ctx.today });
        return { ruling: { decision, wrote, unwritten: holding.lines } satisfies SavedRuling, ...rest };
      } catch (e) {
        if (e instanceof SupplementRowError) return { refused: e.message };
        throw e;
      }
    };
    let held = holdRuling(parse(await ask("  your ruling > ")));
    while ("refused" in held) {
      console.error(`  ${held.refused} Nothing was written. Type one of the commands above, then Enter.`);
      held = holdRuling(parse(await ask("  your ruling > ")));
    }
    // Written now; the rebuild and the Seed Word test run at the end of the sitting.
    const { ruling, changedReadings, notRemade } = held;
    const { wrote } = ruling;
    rulings.push(ruling);
    ctx.save();
    writeSaved(ruling, ctx);
    if (changedReadings) shownOn.wroteReading(word);
    if (notRemade.length) {
      console.error(
        `  not excepted: ${notRemade.map((r) => r.join(" ")).join("; ")}. The readings written change how the build spells it, ` +
        `so look ${word} up after the rebuild and write the exception by hand if the reading is still there.`,
      );
    }
    if (wrote) console.error(`  wrote ${wrote}`);
  }
  return settled();
}

function writeSaved(ruling: SavedRuling, { data, save }: SittingContext): void {
  data.writeHeld(ruling.unwritten!);
  delete ruling.unwritten;
  save();
}

/** What the list holds, and what a sitting stopped part way comes back to. */
function introduceList(items: readonly RulingItem[], { words, ruledOn }: { words: ReturnType<typeof ruledItems>; ruledOn: number }): void {
  const count = (kind: RulingItem["kind"]) => items.filter((i) => i.kind === kind).length;
  const grouped = words.filter((r) => r.group).length;
  console.error(
    `\nThe ruling list: ${count("hunted")} scored Answers the Judge doubts at high confidence, each scored until you rule; ` +
    `${count("appended-group")} days' groups of Answers only Normalisation puts on the key (${grouped} words), ` +
    "listed because the Judge held one of the day's, each scored until you rule; " +
    `${count("undecided")} rhymes the Judge ruled and left undecided, each landing nothing until you rule; ` +
    `${count("tier")} words this Batch wrote in with no knownness, each a Bonus Word until you Tier it; ` +
    `and ${count("written-in-answer")} words it wrote in whose knownness makes them Answers, each kept an Answer unless you make it a Bonus Word.`,
  );
  if (ruledOn > 0) console.error(`You ruled on ${ruledOn} of the ${words.length} words before this run stopped. They are written, and are not put again.`);
  console.error(
    "Each ruling is written and saved as you make it, and the index is rebuilt once, after the last. " +
    "If the sitting stops before then, run the same command again to go on at the next word.",
  );
}

/** The gate on each Seed Word, read off the index rebuilt with the rulings. */
export function huntResults(
  days: readonly HuntDay[],
  settled: readonly Settled[],
  index: RhymeIndex,
  scoring: ScoringConfig,
): Map<string, NoFalseAcceptsResult> {
  const out = new Map<string, NoFalseAcceptsResult>();
  const hunted = settledHunted(settled);
  for (const d of days) {
    const mine = hunted.filter((s) => s.listed.seedWord === d.seedWord);
    const session = sessionOn(index, d.seedWord, d.rhymeKey, scoring);
    const scored: ReadonlySet<string> = new Set("failed" in session ? [] : session.answerScores.keys());
    out.set(d.seedWord, noFalseAcceptsResult(
      mine.map((s) => s.listed.answer.word),
      new Map(mine.map((s) => [s.listed.answer.word, s.decision])),
      (w) => scored.has(w),
    ));
  }
  return out;
}
