/**
 * Growing the Schedule by whole weeks (ADR-0012 amended 2026-10-11). New Seed
 * Words that passed a Batch are dealt among themselves by the banded deal and put
 * after the week in progress; the rest of the lap slides later, so a place
 * already given keeps its weekday and comes round no sooner. The lap start moves
 * to the lap in progress, or a changed lap length would move every future date;
 * laps already played are written out in front, holding no place. Run only by the
 * maintainer, present.
 */

import { batchesOf, type BatchRecord } from "./batch.ts";
import { normaliseWord } from "./cmudict.ts";
import { placeCollisions, type PlaceCollision } from "./continuity.ts";
import { DEFAULT_PLAYABLE_BAND, measureAnswers } from "./curation.ts";
import type { RhymeKey } from "./phonology.ts";
import type { RhymeIndex } from "./rhymeIndex.ts";
import {
  addDays,
  daysBetween,
  DAYS_PER_WEEK,
  dealSchedule,
  scheduledDayFor,
  weekdayOf,
  WEEKDAYS,
  type Schedule,
  type ScheduleDay,
  type SizeBand,
} from "./schedule.ts";
import { seedWordTestLine, testSeedWord } from "./seedWord.ts";

/** The Monday after the week `today` is in, where new weeks go; on a Monday, the week that Monday begins is in progress. */
export function weekAfter(today: string): string {
  const intoWeek = WEEKDAYS.indexOf(weekdayOf(today));
  return addDays(today, DAYS_PER_WEEK - intoWeek);
}

/** A day moved to another date, its week counted from the Schedule's start as the deal counts it. */
function redate(schedule: Schedule, day: ScheduleDay, date: string): ScheduleDay {
  return { ...day, date, week: Math.floor(daysBetween(schedule.startDate, date) / DAYS_PER_WEEK) + 1 };
}

/**
 * The Schedule with `weeks` in it, dated from their first day on. That day must
 * be a Monday after the lap has begun, and the weeks whole and consecutive.
 * Every date before it plays what it played before; the new weeks follow; then
 * the rest of the lap in progress, later by the weeks added.
 */
export function placeWeeks(schedule: Schedule, weeks: readonly ScheduleDay[]): Schedule {
  const { lapStart } = schedule;
  if (lapStart === undefined) throw new Error("the Schedule records no lap start, so it does not loop and cannot grow");
  const at = weeks[0]?.date;
  if (at === undefined || weeks.length % DAYS_PER_WEEK !== 0) {
    throw new Error(`new weeks must be whole: ${weeks.length} day(s) given`);
  }
  if (weekdayOf(at) !== "Mon") throw new Error(`new weeks must start on a Monday; ${at} is a ${weekdayOf(at)}`);
  if (!weeks.every((d, i) => d.date === addDays(at, i))) throw new Error("new weeks must be consecutive days");
  if (at <= lapStart) throw new Error(`new weeks go after the lap has begun (${lapStart}), not on ${at}`);

  const listed = new Map(schedule.days.map((d) => [d.date, d]));
  const loop = schedule.days.filter((d) => d.date >= lapStart);
  // The lap the last day before the new weeks is in, and how far into it they go.
  const lap = loop.length;
  const current = addDays(lapStart, Math.floor(daysBetween(lapStart, addDays(at, -1)) / lap) * lap);
  const into = daysBetween(current, at);

  const days = schedule.days.filter((d) => d.date < lapStart);
  for (let date = lapStart; date < at; date = addDays(date, 1)) {
    days.push(listed.get(date) ?? redate(schedule, scheduledDayFor(schedule, date)!, date));
  }
  for (const d of weeks) days.push(redate(schedule, d, d.date));
  const after = addDays(at, weeks.length);
  for (let i = into; i < lap; i++) days.push(redate(schedule, loop[i]!, addDays(after, i - into)));

  return { ...schedule, lapStart: current, days };
}

// ---- which Seed Words may join -------------------------------------------------

/** A Seed Word that may not join, and every reason the checks it reached gave. */
export interface Refusal {
  seed: string;
  /** Named by the maintainer, rather than found waiting in the Batch record. */
  named: boolean;
  reasons: string[];
}

export interface Growth {
  /** The Monday the new weeks start on. */
  at: string;
  /** The new days, as placed. Empty when fewer than seven Seed Words may join. */
  added: ScheduleDay[];
  /** Seed Words that may join and are left over from a whole week: they wait in the Batch record. */
  spares: string[];
  refused: Refusal[];
  /** Null when there is no whole week, or a named word was refused and is the maintainer's to look at first. */
  grown: Schedule | null;
}

export interface GrowthOptions {
  /** The latest date any player has reached. The new weeks go after the week it is in. */
  today: string;
  /** The size band a new Seed Word must land in. Defaults to the Schedule's own. */
  band?: SizeBand;
}

/** A Seed Word that has cleared the checks of its own, with the figures it is dealt on. */
interface Admitted {
  seed: string;
  named: boolean;
  rhymeKey: RhymeKey;
  answerCount: number;
  difficulty: number;
}

/**
 * Grow from the words `named` and every Seed Word the Batch record passed that
 * holds no place (where an earlier growth's spares wait). Each must have passed
 * Trust and No False Accepts in its last Batch, pin on that Batch's Rhyme Key,
 * pass the Seed Word test, land in the size band and hold no place another day
 * holds.
 */
export function growSchedule(
  schedule: Schedule,
  index: RhymeIndex,
  record: BatchRecord,
  named: readonly string[],
  options: GrowthOptions,
): Growth {
  const { lapStart } = schedule;
  if (lapStart === undefined) throw new Error("the Schedule records no lap start, so it does not loop and cannot grow");
  const band = options.band ?? schedule.band ?? DEFAULT_PLAYABLE_BAND;
  const placed = schedule.days.filter((d) => d.date >= lapStart);
  const holding = new Set(placed.map((d) => d.seed));

  // Named first, in the order named; then the spares waiting in the record, by word.
  const asked = [...new Set(named.map(normaliseWord))];
  // Refused with its reason if No False Accepts did not pass, so a hunt that never ran is said.
  const waiting = Object.keys(record.seeds)
    .filter((seed) => !asked.includes(seed) && !holding.has(seed) && batchesOf(record, seed).at(-1)?.trust === "pass")
    .sort();
  const candidates = [...asked.map((seed) => ({ seed, named: true })), ...waiting.map((seed) => ({ seed, named: false }))];

  const refusals = new Map<string, string[]>();
  const checked: Admitted[] = [];
  for (const candidate of candidates) {
    const result = checkOwn(index, record, candidate.seed, band);
    if ("reasons" in result) refusals.set(candidate.seed, result.reasons);
    else checked.push({ ...candidate, ...result });
  }
  const clashes = clashesWith(placed, checked, index);
  for (const [seed, reasons] of clashes) refusals.set(seed, reasons);
  const refused = candidates
    .filter((c) => refusals.has(c.seed))
    .map((c) => ({ ...c, reasons: refusals.get(c.seed)! }));
  const admitted = checked.filter((c) => !clashes.has(c.seed));

  // The banded deal, as the Schedule was first dealt; its short week is the spares.
  const at = weekAfter(options.today);
  const deal = dealSchedule(admitted.map((a) => ({ ...a, representative: a.seed })), at);
  const whole = deal.days.length - deal.finalWeekLength;
  const added = deal.days.slice(0, whole).map(({ date, weekday, entry }) =>
    redate(schedule, {
      date,
      weekday,
      week: 0,
      seed: entry.seed,
      rhymeKey: entry.rhymeKey,
      answerCount: entry.answerCount,
      difficulty: Number(entry.difficulty.toFixed(4)),
    }, date),
  );
  const spares = deal.days.slice(whole).map((d) => d.entry.seed);

  const blocked = refused.some((r) => r.named);
  const grown = added.length === 0 || blocked ? null : { ...placeWeeks(schedule, added), band };
  return { at, added, spares, refused, grown };
}

/** The checks a Seed Word answers by itself: its Batch, its pin, the Seed Word test, the size band. */
function checkOwn(
  index: RhymeIndex,
  record: BatchRecord,
  seed: string,
  band: SizeBand,
): { reasons: string[] } | { rhymeKey: RhymeKey; answerCount: number; difficulty: number } {
  const last = batchesOf(record, seed).at(-1);
  if (last === undefined) return { reasons: [`${seed} has been through no Batch, so it has not been checked.`] };
  const batch = `${seed}'s last Batch (${last.date}, on ${last.rhymeKey})`;
  const unchecked: string[] = [];
  if (last.trust !== "pass") unchecked.push(`${batch} was ${last.trust} on Trust, not a pass.`);
  if (last.noFalseAccepts === undefined) {
    unchecked.push(`${batch} has no No False Accepts result, so it has not been checked for false accepts.`);
  } else if (last.noFalseAccepts.result !== "pass") {
    unchecked.push(`${batch} was ${last.noFalseAccepts.result} on No False Accepts, not a pass.`);
  }
  if (unchecked.length > 0) return { reasons: unchecked };
  const { rhymeKey } = last;
  let answers;
  try {
    answers = index.buildPuzzle(index.pinSeed(seed, rhymeKey)).answers;
  } catch (error) {
    return { reasons: [`${seed} does not pin to ${rhymeKey}: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const reasons: string[] = [];
  const test = testSeedWord(index, seed, rhymeKey);
  if (!test.passes) reasons.push(seedWordTestLine(seed, rhymeKey, test));
  const facts = measureAnswers(answers);
  if (facts.answerCount < band.min || facts.answerCount > band.max) {
    reasons.push(
      `${seed} on ${rhymeKey} holds ${facts.answerCount} Answers, outside the size band [${band.min}, ${band.max}].`,
    );
  }
  return reasons.length > 0 ? { reasons } : { rhymeKey, answerCount: facts.answerCount, difficulty: facts.difficulty };
}

/** Each joining word's collisions with a given place or an earlier-asked word, which keeps its claim. */
function clashesWith(
  placed: readonly ScheduleDay[],
  joining: readonly Admitted[],
  index: RhymeIndex,
): Map<string, string[]> {
  const tag = (seed: string) => `joining ${seed}`;
  const standIns: ScheduleDay[] = joining.map((j) => ({
    date: tag(j.seed),
    weekday: "Mon",
    week: 0,
    seed: j.seed,
    rhymeKey: j.rhymeKey,
    answerCount: j.answerCount,
    difficulty: j.difficulty,
  }));
  const seedOn = new Map(placed.map((d) => [d.date, d.seed]));
  const clashes = new Map<string, string[]>();
  for (const collision of placeCollisions([...placed, ...standIns], index)) {
    const given = collision.dates.filter((d) => seedOn.has(d));
    const words = joining.filter((j) => collision.dates.includes(tag(j.seed)));
    words.forEach((j, i) => {
      if (given.length === 0 && i === 0) return;
      const what = describe(collision);
      const reason =
        given.length > 0
          ? `${j.seed} on ${j.rhymeKey}: ${what} already holds a place, on ` +
            `${given.map((d) => `${d} (${seedOn.get(d)})`).join(", ")}.`
          : `${j.seed} on ${j.rhymeKey}: ${what} is ${words[0]!.seed}'s too, and ${words[0]!.seed} comes first.`;
      clashes.set(j.seed, [...(clashes.get(j.seed) ?? []), reason]);
    });
  }
  return clashes;
}

function describe({ kind, value }: PlaceCollision): string {
  if (kind === "answers") return `its Puzzle (the same Answers, on ${value})`;
  return `${kind === "seed" ? "Seed Word" : "Rhyme Key"} ${value}`;
}
