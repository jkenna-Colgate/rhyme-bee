import { normaliseWord } from "../../src/cmudict.ts";
import type { Decline } from "../../src/declines.ts";
import type { JudgeQuestion } from "../../src/judge.ts";
import { planJudging, type JudgeRulingRecord } from "../../src/judgeLanding.ts";
import type { RhymeKey } from "../../src/phonology.ts";
import type { SupplementCandidate } from "../../src/supplementCandidate.ts";
import type { Effort } from "./modelCall.ts";

export const MONTHLY_RUN_DIR = "data/monthly-run";

export const MONTHLY_STEM = (model: string) => `monthly.${model}`;

export interface AppealItem {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  question: JudgeQuestion;
  timestamp: string;
}

export interface AppealsContext {
  question: (word: string, rhymeKey: RhymeKey) => JudgeQuestion;
  seedKeys: (seedWord: string) => readonly RhymeKey[];
  rulings: readonly JudgeRulingRecord[];
  declines: readonly Decline[];
  limit: number;
}

export interface AppealsPlan {
  send: AppealItem[];
  waiting: AppealItem[];
  setAside: AppealItem[];
  ruledBefore: { item: AppealItem; record: JudgeRulingRecord }[];
  declined: AppealItem[];
  keyGone: SupplementCandidate[];
}

/** A pair the limit holds back is not recorded, so it is first in line next run. */
export function planAppeals(queue: readonly SupplementCandidate[], ctx: AppealsContext): AppealsPlan {
  const ordered = [...queue].sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0));
  const keyGone: SupplementCandidate[] = [];
  const items: AppealItem[] = [];
  for (const c of ordered) {
    const rhymeKey = c.seedRhymeKey as RhymeKey;
    if (!ctx.seedKeys(c.seedWord).includes(rhymeKey)) {
      keyGone.push(c);
      continue;
    }
    const word = normaliseWord(c.word);
    items.push({ word, seedWord: c.seedWord, rhymeKey, question: ctx.question(word, rhymeKey), timestamp: c.timestamp });
  }

  const { send, ruledBefore, declined } = planJudging(items, ctx.rulings, ctx.declines);
  const asked = send.filter((i) => "ask" in i.question);
  return {
    send: asked.slice(0, ctx.limit),
    waiting: asked.slice(ctx.limit),
    setAside: send.filter((i) => "setAside" in i.question),
    ruledBefore: ruledBefore.map(({ candidate, record }) => ({ item: candidate, record })),
    declined,
    keyGone,
  };
}

export interface NamedPair {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
}

export interface AppealsPart {
  date: string;
  model: string;
  effort: Effort;
  run: number;
  limit: number;
  answeredBy: string[];
  calls: { rhyme: number; wordhood: number; fromCache: number };
  candidatesJudged: number;
  landed: Record<string, number>;
  writes: {
    readings: { word: string; reading: string }[];
    unconfirmedRhymes: unknown[];
    suggestedDemotions: unknown[];
  };
  rulings: unknown[];
  waiting: NamedPair[];
  setAside: (NamedPair & { why: string })[];
  ruledBefore: (NamedPair & { ruledOn: string; landed: string })[];
  declined: NamedPair[];
  keyGone: NamedPair[];
}

export function continuityLinesIn(buildLog: string): string[] {
  const lines = buildLog.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith("Continuity:"));
  if (start === -1) return [];
  const out = [lines[start]!];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("  ")) break;
    out.push(line);
  }
  return out;
}

export interface MonthlyReportInput {
  date: string;
  run: number;
  model: string;
  effort: Effort;
  appealsStep: string;
  appeals: AppealsPart | null;
  /** The output of `npm run tier:moves`: every line is a report line. */
  tierMovesLog: string;
  buildLog: string;
}

const STEP_ENDED: Record<string, string> = { failure: "failed", cancelled: "was cancelled", skipped: "did not run", success: "succeeded" };

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export function monthlyReport(input: MonthlyReportInput): { report: Record<string, unknown>; subject: string } {
  const a = input.appeals;
  const tierMoves = input.tierMovesLog.trimEnd().split(/\r?\n/).filter((l) => l !== "");
  const continuity = continuityLinesIn(input.buildLog);
  const moved = Number(tierMoves.map((l) => /^Moved to Answer: (\d+)\./.exec(l)?.[1]).find(Boolean) ?? 0);
  const repaired = continuity.filter((l) => l.startsWith("  repaired ")).length;
  const stepEnded = STEP_ENDED[input.appealsStep] ?? `ended ${input.appealsStep}`;

  const report = {
    date: input.date,
    command: "monthly",
    run: input.run,
    model: input.model,
    effort: input.effort,
    answeredBy: a?.answeredBy ?? [],
    calls: a?.calls ?? { rhyme: 0, wordhood: 0, fromCache: 0 },
    candidatesJudged: a?.candidatesJudged ?? 0,
    landed: a?.landed ?? {},
    writes: a?.writes ?? { readings: [], unconfirmedRhymes: [], suggestedDemotions: [] },
    note: a
      ? "Every write is listed under writes, and every ruling is recorded in data/judge-rulings.jsonl. Appeals over the limit wait for the next run (#274)."
      : `The Appeals step ${stepEnded} and left no record, so nothing was judged and nothing was written for it. The Tier moves and the Continuity check ran without it (#274).`,
    appeals: a
      ? { step: input.appealsStep, limit: a.limit, waiting: a.waiting, setAside: a.setAside, ruledBefore: a.ruledBefore, declined: a.declined, keyGone: a.keyGone }
      : { step: input.appealsStep },
    rulings: a?.rulings ?? [],
    tierMoves,
    continuity,
  };

  const judged = a ? `${count(a.candidatesJudged, "Appeal")} judged` : `the Appeals step ${stepEnded}`;
  return { report, subject: `Monthly run ${input.date}: ${judged}, ${count(moved, "Tier move")}, ${count(repaired, "day")} repaired` };
}
