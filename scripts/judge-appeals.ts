/**
 * The Appeals step of the monthly workflow (ADR-0021 amended): give each new
 * Candidate in the Appeal queue to the Judge, and land what each ruling earns.
 *
 *   npm run appeals:pull
 *   npm run appeals:judge -- --limit 40
 *
 * Oldest Appeal first, at most `--limit`: anyone can send an Appeal, and each one
 * judged spends the maintainer's plan. Writes `data/` as `judge.ts` does, and
 * `data/monthly-run/appeals.json` for `npm run monthly:report`. Does not rebuild.
 * A failed call fails the command, so the workflow run fails and GitHub emails
 * its owner.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDeclines } from "../src/declines.ts";
import { judgeQuestion } from "../src/judge.ts";
import { rulingKey } from "../src/judgeLanding.ts";
import { parseCandidates } from "../src/supplementCandidate.ts";
import {
  addWrites,
  candidatePair,
  JUDGE,
  landJudgeLeg,
  loadIndex,
  noCalls,
  noWrites,
  pairLine,
  readRulings,
  reportRuling,
  rhymeCalls,
  runJudge,
  wordFacts,
  type JudgeLeg,
} from "./judgeRun.ts";
import { describeModel, nextRun, today } from "./modelCall.ts";
import { MONTHLY_RUN_DIR, MONTHLY_STEM, planAppeals, type AppealsPart } from "./monthlyRun.ts";
import { repoRoot } from "./shared/repoRoot.ts";

const readIfPresent = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");

const at = process.argv.indexOf("--limit");
const limit = at === -1 ? NaN : Number(process.argv[at + 1]);
if (!Number.isInteger(limit) || limit < 0) {
  console.error("usage: appeals:judge -- --limit <n>   (the most Candidates sent to the Judge this run)");
  process.exit(2);
}

const index = loadIndex();
const queue = parseCandidates(readIfPresent(resolve(repoRoot, "data/supplement-candidates.jsonl")));
const plan = planAppeals(queue, {
  question: (word, rhymeKey) => judgeQuestion(wordFacts(index, word), rhymeKey),
  seedKeys: (seedWord) => index.rhymeKeysOf(seedWord),
  rulings: readRulings(),
  declines: parseDeclines(readIfPresent(resolve(repoRoot, "data/declines.txt"))),
  limit,
});

const run = nextRun(MONTHLY_STEM(JUDGE.id));
const date = today();
console.error(
  `${queue.length} Appeal(s) in the queue. Judging ${plan.send.length} (limit ${limit}; ${plan.waiting.length} wait for the next run), ` +
    `run ${run} on ${describeModel(JUDGE)}: ${rhymeCalls(plan.send)} rhyme call(s), then the wordhood question for any that would act.`,
);

const leg: JudgeLeg = plan.send.length > 0
  ? await runJudge(plan.send, { model: JUDGE, run, askWordhood: true })
  : { items: [], calls: noCalls(), answeredBy: [] };
const landings = landJudgeLeg(leg, { model: JUDGE.id, date });
const recorded = new Map(landings.records.map((r) => [rulingKey(r.word, r.rhymeKey), r]));

const landed: Record<string, number> = {};
for (const r of landings.records) landed[r.landed] = (landed[r.landed] ?? 0) + 1;

const keyGone = plan.keyGone.map((c) => ({ word: c.word, seedWord: c.seedWord, rhymeKey: c.seedRhymeKey }));
for (const j of leg.items) {
  const r = recorded.get(rulingKey(j.word, j.rhymeKey));
  console.log(`${pairLine(j)}: ${r ? `${r.knew}, ${r.verdict} (${r.confidence}), landed ${r.landed}${r.heldBack ? ` (held back: ${r.heldBack})` : ""}` : "no ruling could be read, so it is sent again next run"}`);
}
for (const i of plan.waiting) console.log(`${pairLine(i)}: waits for the next run (over the limit)`);
for (const i of plan.setAside) console.log(`${pairLine(i)}: not sent (${"setAside" in i.question ? i.question.setAside : ""})`);
for (const i of plan.declined) console.log(`${pairLine(i)}: not sent (Declined by the editor)`);
for (const { item, record } of plan.ruledBefore) console.log(`${pairLine(item)}: not sent (ruled on ${record.date}, landed ${record.landed})`);
for (const c of keyGone) console.log(`${pairLine(c)}: not sent (${c.seedWord} no longer reads on that Rhyme Key)`);

const part: AppealsPart = {
  date, model: JUDGE.id, effort: JUDGE.effort, run, limit, answeredBy: leg.answeredBy, calls: leg.calls,
  candidatesJudged: landings.records.length, landed,
  writes: addWrites(noWrites(), landings),
  rulings: leg.items.map((j) => ({ ...reportRuling(j), landed: recorded.get(rulingKey(j.word, j.rhymeKey))?.landed ?? null })),
  waiting: plan.waiting.map(candidatePair),
  setAside: plan.setAside.map((i) => ({ ...candidatePair(i), why: "setAside" in i.question ? i.question.setAside : "" })),
  ruledBefore: plan.ruledBefore.map(({ item, record }) => ({ ...candidatePair(item), ruledOn: record.date, landed: record.landed })),
  declined: plan.declined.map(candidatePair),
  keyGone,
};
const dir = resolve(repoRoot, MONTHLY_RUN_DIR);
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, "appeals.json"), `${JSON.stringify(part, null, 2)}\n`);
console.log(`\nlanded: ${JSON.stringify(landed)}\nleft for the run report: ${MONTHLY_RUN_DIR}/appeals.json\nrebuild the index for the writes to take effect: npm run build:index`);
