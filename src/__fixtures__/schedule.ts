import {
  addDays,
  daysBetween,
  DAYS_PER_WEEK,
  seedForDate,
  weekdayOf,
  type Schedule,
  type ScheduleDay,
} from "../schedule.ts";

const START_DATE = "2026-08-03";

export function scheduleDay(date: string, seed: string): ScheduleDay {
  const week = Math.floor(daysBetween(START_DATE, date) / DAYS_PER_WEEK) + 1;
  return { date, weekday: weekdayOf(date), week, seed, rhymeKey: `K ${seed}`, answerCount: 30, difficulty: 0 };
}

/**
 * A spare on Monday 2026-08-03, then a lap of three weeks from Tuesday 2026-08-04, so the last listed day is
 * the Monday of the week the next lap opens. The lap's Seed Words are `prefix` and a number from 0.
 */
export function threeWeekLap(prefix: string): Schedule {
  const days = [scheduleDay(START_DATE, "spare")];
  for (let i = 0; i < 21; i++) days.push(scheduleDay(addDays("2026-08-04", i), `${prefix}${i}`));
  return { startDate: START_DATE, lapStart: "2026-08-04", days };
}

/** The Seed Words played from one date to another, both included. */
export function seedsFrom(s: Schedule, from: string, to: string): (string | undefined)[] {
  const seeds: (string | undefined)[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) seeds.push(seedForDate(s, date)?.word);
  return seeds;
}
