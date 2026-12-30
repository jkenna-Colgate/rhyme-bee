/**
 * A Batch, from the command line (ADR-0021): the maintainer's sitting that checks
 * a block of Seed Words for Trust and No False Accepts before their dates.
 *
 *   npx tsx scripts/batch.ts --from <date> --to <date> [settings] [--yes]
 *   npx tsx scripts/batch.ts --seeds <word>[=<Rhyme Key>] ... [settings] [--yes]
 *
 *   settings: [--model <id>] [--effort <level>] [--k N] [--n N] [--off-key-ratio R] [--max-judge-calls N]
 *
 * Every call is on the maintainer's subscription: without `--yes` it prints the
 * plan and the calls and stops, and an Opus `--model` is refused without it. The
 * hunt needs `npm run sources:fetch -- wiktionary.tsv`. Commit `data/judge-runs/`
 * and `data/batches.json` with what landed. A run that stops anywhere before them
 * is resumed by the same command (`batch/savedRun.ts`), and `data/` may be
 * committed or edited by hand first.
 */

import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  batchBlock,
  batchCost,
  DEFAULT_OFF_KEY_RATIO,
  DEFAULT_TRUST_GATE,
  JUDGE_CALLS_PER_SEED,
  judgeCallCap,
  namedBlock,
  trustVerdict,
  undecidedRhymes,
  untieredWrittenIn,
  writtenInAnswers,
  type BatchEntry,
  type TrustGate,
} from "../src/batch.ts";
import { parseDeclines } from "../src/declines.ts";
import { TIER_BATCH, type TierAnswer, type TierRuling } from "../src/judge.ts";
import { askTier, DEFAULT_PLAYER, JUDGE, loadIndex, runJudge } from "./judgeRun.ts";
import { huntListing, type NoFalseAcceptsResult } from "../src/noFalseAccepts.ts";
import { tierAgreement, type Decision, type RulingItem } from "../src/rulingList.ts";
import { noteLeg, playLooks, type BuiltIndex, type Day } from "./batch/looks.ts";
import { savedRunAt, startFresh, type BatchProgress, type BatchRun, type BatchSettings, type BatchSitting } from "./batch/savedRun.ts";
import {
  askAtTerminal,
  huntCalls,
  huntResults,
  judgeHunt,
  loadWiktionary,
  planHunt,
  rebuild,
  rebuildAfterSitting,
  settledHunted,
  settleRulingList,
  type HuntDay,
  type HuntLeg,
} from "./batchHunt.ts";
import {
  cacheDir,
  callModel,
  describeModel,
  effortLevel,
  exactModelId,
  nextRun,
  runReportPath,
  today,
  UsageStopError,
  writeRunReport,
  type PinnedModel,
} from "./modelCall.ts";
import { openDataFiles } from "./shared/dataFiles.ts";
import { repoRoot } from "./shared/repoRoot.ts";

// ---- the settings --------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? undefined : argv[i + 1];
};
const number = (name: string, fallback: number) => {
  const raw = flag(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} ${raw} is not a number`);
  return n;
};
const from = flag("from");
const to = flag("to");
const seedsAt = argv.indexOf("--seeds");
const named: string[] = [];
if (seedsAt >= 0) {
  for (const a of argv.slice(seedsAt + 1)) {
    if (a.startsWith("--")) break;
    named.push(a);
  }
}
const byRange = from !== undefined || to !== undefined;
if (byRange ? !from || !to || seedsAt >= 0 : named.length === 0) {
  console.error(
    "usage: batch --from <date> --to <date> [settings] [--yes]\n" +
    "       batch --seeds <word>[=<Rhyme Key>] ... [settings] [--yes]\n" +
    "settings: [--model <id>] [--effort <level>] [--k N] [--n N] [--off-key-ratio R] [--max-judge-calls N]",
  );
  process.exit(2);
}
const player: PinnedModel = { id: exactModelId(flag("model") ?? DEFAULT_PLAYER.id), effort: effortLevel(flag("effort") ?? DEFAULT_PLAYER.effort) };
const gate: TrustGate = { k: number("k", DEFAULT_TRUST_GATE.k), n: number("n", DEFAULT_TRUST_GATE.n) };
const offKeyRatio = number("off-key-ratio", DEFAULT_OFF_KEY_RATIO);
/** The cap given on the command line, if any; the default scales with the Batch (`judgeCallCap`). */
const maxJudgeCallsGiven = flag("max-judge-calls") === undefined ? undefined : number("max-judge-calls", 0);
const confirmed = argv.includes("--yes");
trustVerdict([0], gate); // refuses an n that leaves no look after a fix, before anything is called

const data = openDataFiles(resolve(repoRoot, "data"));

const settings: BatchSettings = { gate, offKeyRatio, player, judge: JUDGE };
const schedule = data.schedule.read();
const scoring = data.schedule.scoring();
let index = loadIndex();
let batchRun: BatchRun;
try {
  const saved = savedRunAt(cacheDir, from && to ? { from, to } : { seeds: named });
  batchRun = saved.resume(settings) ?? saved.start(freshRun());
} catch (e) {
  console.error(`Batch refused, and nothing was called: ${(e as Error).message}`);
  process.exit(1);
}
function freshRun(): Pick<BatchProgress, "date" | "run" | "settings" | "block"> {
  const date = today();
  const block = from && to ? batchBlock(schedule, from, to, date) : namedBlock(named, index);
  return { date, run: nextRun(stemOf(block)), settings, block };
}
/** What names the run's report and numbers its runs. */
function stemOf(block: BatchProgress["block"]): string {
  return from && to ? `batch.${from}..${to}.${player.id}` : `batch.seeds.${block.map((s) => s.seedWord).join("-").slice(0, 60)}.${player.id}`;
}
const { date, run, block, looks } = batchRun.progress;
const stem = stemOf(block);
const fromRoot = (path: string) => relative(repoRoot, path).replace(/\\/g, "/");
const reportFromRoot = fromRoot(runReportPath(date, stem, run));
if (batchRun.resumed) {
  // The report is written last, so a run that has one had only its progress left to clear away.
  if (existsSync(resolve(repoRoot, reportFromRoot))) {
    batchRun.finish();
    console.error(`Run ${run} of this Batch, started ${date}, is finished: ${reportFromRoot}. Nothing was called. Run the command again to start another run.`);
    process.exit(0);
  }
  console.error(
    `Resuming run ${run} of this Batch, started ${date}. Looks finished: ${looks.finished}` +
    `${batchRun.progress.sitting ? `, words ruled on: ${batchRun.progress.sitting.rulings.length}` : ""}. ` +
    `The plan below is the whole run's, and no call already made is made again.\n${startFresh(fromRoot(batchRun.path))}\n`,
  );
}
const maxJudgeCalls = judgeCallCap({ seeds: block.length, maxJudgeCalls: maxJudgeCallsGiven });
const what = from && to ? `${from} to ${to}` : `of ${block.length} named Seed Word(s)`;
const loaded = loadWiktionary();
if ("refused" in loaded) {
  console.error(`Batch ${what}: ${loaded.refused}`);
  process.exit(1);
}
const wiktionary = loaded;
const huntPlan = huntCalls(planHunt(index, block, scoring, wiktionary));

// ---- the plan ------------------------------------------------------------------

console.error(`Batch ${what}: ${block.length} Seed Words, ${block.filter((s) => s.played).length} already played and put last`);
for (const s of block) console.error(`  ${s.date ?? "(no place)"} ${s.seedWord} /${s.rhymeKey}/${s.played ? " (played)" : ""}`);
console.error(
  `Calls, all on the maintainer's subscription:\n` +
  `  Synthetic Player (${describeModel(player)}): ${block.length * 2} to ${block.length * gate.n} looks (${gate.n} at most each), plus one re-run per off-key look\n` +
  `  Judge (${describeModel(JUDGE)}): one rhyme call per 8 new Candidates and one wordhood call per 20 that would act, on every look;\n` +
  `    about 1 to 3 a look for 3 Seed Words, and at most ${maxJudgeCalls} rhyme calls a look ` +
  `(${maxJudgeCallsGiven === undefined ? `${JUDGE_CALLS_PER_SEED} per Seed Word; --max-judge-calls overrides it` : "--max-judge-calls"})\n` +
  `  Trust gate: k = ${gate.k} within n = ${gate.n} looks; off key above ${offKeyRatio} to 1\n` +
  `  No False Accepts hunt, Judge (${describeModel(JUDGE)}): ${huntPlan.sent} scored Answers sent on today's index ` +
  `(${huntPlan.appendedOnly} of them on the key only through readings Normalisation appended), ` +
  `${huntPlan.rhyme} rhyme calls and ${huntPlan.wordhood} wordhood calls (recounted after the looks land)\n` +
  `  Tier question, Judge (${describeModel(JUDGE)}): one call per ${TIER_BATCH} words the looks write in with no knownness, ` +
  "after the hunt and before the ruling list; none if they write in none\n" +
  "  Tier step, no call: each word the looks write in with a knownness at or above the Answer line " +
  `(${index.knownnessThreshold}) is listed after those, grouped by Seed Word, for you to keep an Answer or make a Bonus Word`,
);
const cost = batchCost({ seeds: block.length, gate, maxJudgeCalls, hunt: huntPlan }, { player: player.id, judge: JUDGE.id });
console.error("The cost, in calls:");
for (const c of cost) console.error(`  ${c.fewest} to ${c.most} calls on ${c.model}${c.opus ? " (an Opus model)" : ""}`);
if (block.length > 30) console.error(`  ${block.length} Seed Words is more than a sitting of about 30.`);
if (!confirmed) {
  const opus = cost.filter((c) => c.opus);
  if (opus.length > 0) {
    console.error(
      `Refusing: ${opus.map((c) => `${c.fewest} to ${c.most} calls on ${c.model}`).join(" and ")} is an Opus run, ` +
      "which needs the maintainer's yes to that cost (#267). Nothing was called. Run again with --yes once they have agreed.",
    );
    process.exit(1);
  }
  console.error("Nothing was called. Run again with --yes once the maintainer has agreed to the calls.");
  process.exit(0);
}

// ---- the sitting ---------------------------------------------------------------

/** The command that resumes this run, as typed. */
const resume = `npx tsx scripts/batch.ts ${argv.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(" ")}`;
/** At any stop this process can still speak of, say what is kept and how to go on. */
async function orStop<T>(step: () => T | Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (e) {
    const atLimit = e instanceof UsageStopError;
    console.error(
      `\n${atLimit ? e.message : (e as Error).stack}\n` +
      `The Batch stopped, and nothing is lost: what landed is in data/, and the run is saved in ${fromRoot(batchRun.path)}. ` +
      `You may commit or edit data/ first. Run the same command again${atLimit ? " after the reset" : ""} to resume:\n  ${resume}`,
    );
    process.exit(1);
  }
}

const builtIndex: BuiltIndex = {
  now: () => index,
  rebuild() {
    const built = rebuild();
    if (!built.ok) throw new Error(`the index build failed:\n${built.error}`);
    index = loadIndex();
  },
};

batchRun.save();
console.error(`\nThe run is saved as it goes in ${fromRoot(batchRun.path)}. If it stops anywhere, the same command resumes it.`);
await orStop(() => playLooks(batchRun, {
  data, scoring, maxJudgeCalls, index: builtIndex,
  play: (prompt, label) => callModel(player, prompt, run, label),
  judge: (items, label) => runJudge(items, { model: JUDGE, run, askWordhood: true, label }),
}));
const { days, stopped, calls, writes } = looks;

// ---- the last model calls -------------------------------------------------------
//
// Made once: a resumed run is given the list these ended in, whatever the index
// has come to hold since.

batchRun.progress.sitting ??= await orStop(planSitting);
batchRun.save();
const { hunt: huntAsked, items: rulingItems, rulings } = batchRun.progress.sitting;

async function planSitting(): Promise<BatchSitting> {
  const hunt = stopped ? null : await askHunt();
  const untiered = untieredWrittenIn(looks.rulingsMade, (word) => index.tierOf(word).knownness);
  const tierRulings = await askTierOf(untiered);
  const listing = huntListing(hunt?.leg.rulings ?? []);
  return {
    hunt,
    rulings: [],
    items: [
      ...listing.answers.map((listed): RulingItem => ({ kind: "hunted", listed })),
      ...listing.groups.map((group): RulingItem => ({ kind: "appended-group", group })),
      ...undecidedRhymes(looks.rulingsMet, parseDeclines(data.declines.text())).map((rhyme): RulingItem => ({ kind: "undecided", rhyme })),
      ...untiered.map((word): RulingItem => {
        const judge = tierRulings.get(word.word);
        return judge ? { kind: "tier", untiered: word, judge } : { kind: "tier", untiered: word };
      }),
      ...writtenInAnswers(looks.rulingsMade, (word) => index.tierOf(word).knownness, index.knownnessThreshold)
        .map((written): RulingItem => ({ kind: "written-in-answer", written })),
    ],
  };
}

/** The No False Accepts hunt. */
async function askHunt(): Promise<{ days: HuntDay[]; leg: HuntLeg }> {
  const huntDays = planHunt(index, days.filter((d) => !d.notChecked).map((d) => ({ ...d.seed, rhymeKey: d.rhymeKey })), scoring, wiktionary);
  const planned = huntCalls(huntDays);
  console.error(
    `\nNo False Accepts: ${planned.sent} scored Answers to the Judge (${planned.appendedOnly} sent as appended only), ` +
    `${planned.rhyme} rhyme and ${planned.wordhood} wordhood calls`,
  );
  const leg = await judgeHunt(huntDays, { model: JUDGE, run });
  noteLeg(looks, leg);
  return { days: huntDays, leg };
}

/**
 * The Tier question. Its answer is only the maintainer's default on the list. A
 * Batch stopped at the call cap asks nothing more.
 */
async function askTierOf(untiered: ReturnType<typeof untieredWrittenIn>): Promise<Map<string, TierRuling>> {
  if (stopped || untiered.length === 0) return new Map();
  console.error(`\nThe Tier question: ${untiered.length} words written in with no knownness, ${Math.ceil(untiered.length / TIER_BATCH)} calls`);
  const asked = await askTier(untiered, { model: JUDGE, run, label: "tier" });
  noteLeg(looks, asked);
  return asked.rulings;
}

// ---- the ruling list -----------------------------------------------------------

const listing = huntListing(huntAsked?.leg.rulings ?? []);
const terminal = askAtTerminal();
const settled = await orStop(() => settleRulingList(rulingItems, {
  index, extract: wiktionary, today: date, data, rulings, save: batchRun.save, ask: terminal?.ask ?? null, rebuild, loadIndex,
}));
terminal?.close();
// The sitting's one rebuild, then the Seed Word test for a reading given to a scheduled Seed Word.
const sittingEnd = await orStop(() => {
  const end = rebuildAfterSitting(settled, { rebuild, loadIndex, schedule });
  if (end.rebuilt && !end.rebuilt.ok) throw new Error(`the index build failed:\n${end.rebuilt.error}`);
  return end;
});
for (const line of sittingEnd.seedWordLines) console.error(`  ${line}`);
if (settled.some((s) => s.wrote)) index = loadIndex();
const hunt: { days: HuntDay[]; leg: HuntLeg; settled: ReturnType<typeof settledHunted>; results: Map<string, NoFalseAcceptsResult> } | null = huntAsked
  ? { ...huntAsked, settled: settledHunted(settled), results: huntResults(huntAsked.days, settled, index, scoring) }
  : null;
const undecidedSettled = settled.flatMap((s) => (s.item.kind === "undecided" ? [{ rhyme: s.item.rhyme, decision: s.decision, wrote: s.wrote }] : []));
const undecidedSkipped = undecidedSettled.filter((s) => s.decision.kind === "unruled").map((s) => `${s.rhyme.word} /${s.rhyme.rhymeKey}/`);
const tierSettled = settled.flatMap((s) =>
  s.item.kind === "tier" ? [{ untiered: s.item.untiered, judge: s.item.judge, decision: s.decision, wrote: s.wrote }] : []);
const tierAgreed = tierAgreement(tierSettled);
const tierSkipped = tierSettled.filter((s) => s.decision.kind === "unruled").map((s) => `${s.untiered.word} /${s.untiered.rhymeKey}/`);
const answersWrittenInSettled = settled.flatMap((s) =>
  s.item.kind === "written-in-answer" ? [{ written: s.item.written, decision: s.decision, wrote: s.wrote }] : []);
const answersWrittenInMoved = answersWrittenInSettled.filter((s) => s.decision.kind === "tier" && s.decision.tier === "bonus").map((s) => s.written.word);
const answersWrittenInUnruled = answersWrittenInSettled.filter((s) => s.decision.kind === "unruled").map((s) => s.written.word);

// ---- the report and the record -------------------------------------------------

const result = (d: Day) => d.result ?? null;
const report = {
  date,
  command: `batch ${argv.filter((a) => a !== "--yes").join(" ")}`,
  run,
  model: JUDGE.id,
  effort: JUDGE.effort,
  playerModel: player.id,
  playerEffort: player.effort,
  answeredBy: looks.answeredBy,
  calls,
  settings: { gate, offKeyRatio, maxJudgeCalls },
  candidatesJudged: looks.rulings.filter((r) => "knew" in r).length,
  note:
    "A Batch (#267). Trust failures are Candidates the Judge rules a Rhyme with a reading that reaches the key, " +
    "leaving out Unconfirmed Rhymes and suggested Demotions; a Rhyme the game accepts, after the look's corrections, " +
    "as a Bonus Word whose knownness is below the Answer line, or on an editor's Bonus Word Tier verdict, is listed under excused and not counted. Every write the looks landed is listed under writes, those from before a stop " +
    "and resume included; the index was rebuilt after each look that landed one.",
  ...(stopped ? { stopped } : {}),
  seedsPlayed: days.map((d) => ({
    seedWord: d.seed.seedWord,
    date: d.seed.date,
    rhymeKey: d.rhymeKey,
    played: d.seed.played,
    trust: result(d),
    failuresPerLook: d.failuresPerLook,
    ...(d.notChecked ? { notChecked: d.notChecked } : {}),
    looks: d.looks.map((l) => ({
      look: l.look,
      example: l.example,
      runs: l.runs.map((r) => ({ attempt: r.attempt, offKey: r.keyCount.offKey, keyCount: r.keyCount, wordsTyped: r.words.length, answeredBy: r.answeredBy, words: r.words })),
      ...(l.play
        ? {
            score: l.play.score,
            maxScore: l.play.maxScore,
            share: Number(l.play.share.toFixed(4)),
            rank: l.play.rank,
            candidates: l.play.candidates.map((c) => c.word),
            trustFailures: l.trustFailures ?? null,
            excused: l.excused ?? null,
          }
        : {}),
    })),
  })),
  untested: days.filter((d) => d.result === "untested").map((d) => ({
    seedWord: d.seed.seedWord, date: d.seed.date, rhymeKey: d.rhymeKey, look: d.looks.length,
    runs: d.looks.at(-1)!.runs.map((r) => r.keyCount),
  })),
  writes,
  rulings: looks.rulings,
  noFalseAccepts: hunt
    ? {
        note:
          "The hunt (#268): scored Answers with no Wiktionary reading on the Seed Word's Rhyme Key (another-key), " +
          "in the names data (names-hit), or on the key only through readings Normalisation appended (appended-only, #297), " +
          "put to the Judge. Nothing it ruled landed by itself; what landed is what the maintainer decided. On a day the Judge " +
          "held an appended-only Answer, every appended-only Answer that day was listed as one group (groups), the held ones " +
          "marked; a decided word with inGroup true was listed so, and empty doubts mean the Judge did not hold it.",
        seeds: hunt.days.map((d) => ({
          seedWord: d.seedWord,
          rhymeKey: d.rhymeKey,
          answers: d.answers,
          ...hunt!.results.get(d.seedWord),
          sent: d.hunted,
        })),
        rulings: hunt.leg.rulings.map((r) => ({
          word: r.answer.word, seedWord: r.seedWord, rhymeKey: r.rhymeKey, reasons: r.answer.reasons,
          verdict: r.rhyme.verdict, reading: r.rhyme.reading, confidence: r.rhyme.confidence, why: r.rhyme.why,
          ...(r.wordhood ? { wordhood: r.wordhood.verdict, wordhoodConfidence: r.wordhood.confidence, wordhoodWhy: r.wordhood.why } : {}),
        })),
        groups: listing.groups.map((g) => ({
          seedWord: g.seedWord, rhymeKey: g.rhymeKey,
          words: g.members.map((m) => m.answer.word), held: g.members.filter((m) => m.doubts.length).map((m) => m.answer.word),
        })),
        decided: hunt.settled.map((s) => ({
          word: s.listed.answer.word, seedWord: s.listed.seedWord, doubts: s.listed.doubts, inGroup: s.inGroup, decision: s.decision, wrote: s.wrote,
        })),
      }
    : null,
  undecidedRhymes: {
    note:
      "Rulings of the Judge's in the looks that said Rhyme and landed nothing, whatever their confidence, put to the maintainer " +
      "in the sitting (#293). A confirm wrote its reading beside the word's others, a decline a Decline for the word and the Rhyme Key; " +
      "a skip wrote nothing and is listed under skipped.",
    listed: undecidedSettled.length,
    decided: undecidedSettled.map(({ rhyme, decision, wrote }) => ({
      word: rhyme.word, seedWord: rhyme.seedWord, rhymeKey: rhyme.rhymeKey, knew: rhyme.knew, confidence: rhyme.confidence,
      reading: rhyme.heard, why: rhyme.why, decision, wrote,
    })),
    skipped: undecidedSkipped,
  },
  tiered: {
    note:
      "Words the looks wrote in that have no knownness, so each was a Bonus Word whatever it is, put to the maintainer to Tier " +
      "in the sitting (#294), with the Judge's answer to the Tier question as the default (#295). An Answer or a Bonus Word " +
      "wrote an unlocked Tier verdict to data/tier-overrides.csv, which the next build applies; a skip wrote nothing and is " +
      "listed under skipped. The Judge's answer landed nothing by itself. agreement compares it with the maintainer's ruling " +
      "over the words both answered, overall and at each confidence ([agreed, compared]).",
    listed: tierSettled.length,
    decided: tierSettled.map(({ untiered: u, judge, decision, wrote }) => ({
      word: u.word, seedWord: u.seedWord, rhymeKey: u.rhymeKey,
      judge: judge ? { verdict: judge.verdict, confidence: judge.confidence, why: judge.why } : null,
      decision, agreed: judge && judge.verdict !== "no-ruling" && decision.kind === "tier" ? decision.tier === judge.verdict : null, wrote,
    })),
    skipped: tierSkipped,
    agreement: tierAgreed,
  },
  writtenInAnswers: {
    note:
      "Words the looks wrote in whose knownness is at or above the Answer line, so each scored as an Answer with nobody " +
      "having looked, put to the maintainer after the words with no knownness, grouped by Seed Word (#319). The Judge was " +
      "not asked, so none is in the agreement above. Kept wrote nothing; moved wrote an unlocked Bonus Word verdict to " +
      "data/tier-overrides.csv, which the next build applies; unruled (no terminal) left the word an Answer.",
    answerLine: index.knownnessThreshold,
    listed: answersWrittenInSettled.length,
    moved: answersWrittenInMoved,
    unruled: answersWrittenInUnruled,
    decided: answersWrittenInSettled.map(({ written: w, decision, wrote }) => ({
      word: w.word, seedWord: w.seedWord, rhymeKey: w.rhymeKey, knownness: w.knownness, decision, wrote,
    })),
  },
};

/** The day's No False Accepts result as the record keeps it, when the hunt ran on it. */
function huntEntry(seedWord: string): BatchEntry["noFalseAccepts"] {
  const r = hunt?.results.get(seedWord);
  const day = hunt?.days.find((h) => h.seedWord === seedWord);
  if (!r || !day) return undefined;
  const listed = hunt!.settled.filter((s) => s.listed.seedWord === seedWord).length;
  return { result: r.result, hunted: day.hunted.length, listed, unruled: r.unruled, stillScored: r.stillScored };
}
const entries = days.filter((d) => d.result).map((d) => {
  const noFalseAccepts = huntEntry(d.seed.seedWord);
  return {
    seedWord: d.seed.seedWord,
    entry: {
      date, rhymeKey: d.rhymeKey, trust: d.result!, failuresPerLook: d.failuresPerLook, gate,
      playerModel: player.id, playerEffort: player.effort, judgeModel: JUDGE.id, judgeEffort: JUDGE.effort, report: reportFromRoot,
      ...(noFalseAccepts ? { noFalseAccepts } : {}),
    } satisfies BatchEntry,
  };
});
// In this order: a run stopped among these is resumed, and a run with a report is finished.
data.batches.add(entries);
writeRunReport(date, stem, run, report);
batchRun.finish();

console.log(`\n## Batch ${from} to ${to}, run ${run}`);
for (const d of days) {
  console.log(`${d.seed.date} ${d.seed.seedWord} /${d.rhymeKey}/: ${d.result ?? `not checked (${d.notChecked})`}, Trust failures per look ${JSON.stringify(d.failuresPerLook)}`);
  const h = huntEntry(d.seed.seedWord);
  if (h) {
    console.log(`  No False Accepts: ${h.result}, ${h.hunted} Answers sent, ${h.listed} listed` +
      `${h.unruled.length ? `, unruled ${h.unruled.join(", ")}` : ""}${h.stillScored.length ? `, still scored ${h.stillScored.join(", ")}` : ""}`);
  }
}
console.log(`calls: ${JSON.stringify(calls)}`);
console.log(`writes: ${writes.readings.length} readings, ${writes.unconfirmedRhymes.length} Unconfirmed Rhymes, ${writes.suggestedDemotions.length} suggested Demotions`);
if (settled.length) console.log(`ruled in the sitting: ${settled.filter((s) => s.wrote).map((s) => s.wrote).join("; ") || "nothing written"}`);
if (undecidedSettled.length) {
  const count = (kind: Decision["kind"]) => undecidedSettled.filter((s) => s.decision.kind === kind).length;
  console.log(`rhymes the Judge left undecided: ${undecidedSettled.length}, confirmed ${count("confirm")}, declined ${count("decline")}` +
    `${undecidedSkipped.length ? `, skipped ${undecidedSkipped.join(", ")}` : ""}`);
}
if (tierSettled.length) {
  const tiered = (tier: TierAnswer) => tierSettled.filter((s) => s.decision.kind === "tier" && s.decision.tier === tier).length;
  console.log(`written-in words with no knownness: ${tierSettled.length}, Tiered Answer ${tiered("answer")}, Bonus Word ${tiered("bonus")}` +
    `${tierSkipped.length ? `, skipped ${tierSkipped.join(", ")}` : ""}` +
    `; agreed with the Judge on ${tierAgreed.agreed} of ${tierAgreed.compared} compared`);
}
if (answersWrittenInSettled.length) {
  console.log(`written-in words that scored: ${answersWrittenInSettled.length}, moved to Bonus Word ${answersWrittenInMoved.length}` +
    `${answersWrittenInMoved.length ? ` (${answersWrittenInMoved.join(", ")})` : ""}` +
    `${answersWrittenInUnruled.length ? `, unruled ${answersWrittenInUnruled.length}` : ""}`);
}
if (stopped) console.log(`stopped: ${stopped}`);
console.log(
  `report: ${reportFromRoot}\nrecord: data/batches.json\ncommit both with data/supplement.csv, data/demotions.txt, data/declines.txt, ` +
  "data/tier-overrides.csv, data/normalisation-exceptions.txt, data/unconfirmed-rhymes.txt and data/judge-rulings.jsonl",
);
