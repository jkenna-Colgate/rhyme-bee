/**
 * Re-sorting each played week of the Schedule by Difficulty (ADR-0012 amended
 * 2026-11-10): each Seed Word stays in its week and only the order changes. A week
 * is Monday to Sunday round the loop; the lap begins on a Tuesday, so the week
 * opening each later lap is the last listed Monday and the lap's first six days.
 * The week holding today keeps its order, so a player never meets a Seed Word
 * twice in one week, and takes fresh figures. Days before the lap are left alone.
 */

import { daysBetween, DAYS_PER_WEEK, weekdayOf, WEEKDAYS, type Schedule, type ScheduleDay } from "./schedule.ts";

/** A listed day's figures as the built index measures them now. */
export interface Measured {
  answerCount: number;
  difficulty: number;
}

/** Where a date falls in the played weeks of the lap, counted Monday first and wrapping both ways. */
function loopOf(schedule: Schedule) {
  const { lapStart } = schedule;
  if (lapStart === undefined) throw new Error("the Schedule records no lap start, so it has no weeks to re-sort");
  const first = schedule.days.findIndex((d) => d.date === lapStart);
  const loop = first === -1 ? [] : schedule.days.slice(first);
  const lap = loop.length;
  if (lap === 0 || lap % DAYS_PER_WEEK !== 0) throw new Error("the Schedule's lap is not a whole number of weeks");
  // How far into its played week the lap's first day falls: 1 for a Tuesday.
  const offset = WEEKDAYS.indexOf(weekdayOf(lapStart));
  const slotOf = (date: string) => (((daysBetween(lapStart, date) + offset) % lap) + lap) % lap;
  return { first, loop, slotOf };
}

/** Which played week of the lap a date is in, counting from 0: the same number on every lap. */
export function playedWeekOf(schedule: Schedule, date: string): number {
  return Math.floor(loopOf(schedule).slotOf(date) / DAYS_PER_WEEK);
}

/**
 * Every played week but today's in ramp order by `measured`, ties keeping their
 * order. A re-sorted week takes the figures it was sorted on, so the file reads in
 * ramp order by its own figures. Each date keeps its weekday and week.
 */
export function resortWeeks(schedule: Schedule, measured: ReadonlyMap<string, Measured>, today: string): Schedule {
  const { first, loop, slotOf } = loopOf(schedule);
  const todayWeek = playedWeekOf(schedule, today);
  const figures = (date: string): Measured => {
    const m = measured.get(date);
    if (m === undefined) throw new Error(`no Difficulty measured for ${date}`);
    return m;
  };

  const weeks = new Map<number, ScheduleDay[]>();
  for (const day of [...loop].sort((a, b) => slotOf(a.date) - slotOf(b.date))) {
    const week = Math.floor(slotOf(day.date) / DAYS_PER_WEEK);
    weeks.set(week, [...(weeks.get(week) ?? []), day]);
  }

  const byDate = new Map(loop.map((d) => [d.date, d]));
  for (const [number, week] of weeks) {
    // Array.prototype.sort is stable, so a tie keeps its current order. The
    // week holding today keeps its order outright, and only its figures move.
    const order = number === todayWeek ? week : [...week].sort((a, b) => figures(a.date).difficulty - figures(b.date).difficulty);
    week.forEach((slot, i) => {
      const { seed, rhymeKey, date } = order[i]!;
      const { answerCount, difficulty } = figures(date);
      byDate.set(slot.date, { ...slot, seed, rhymeKey, answerCount, difficulty: Number(difficulty.toFixed(4)) });
    });
  }

  return { ...schedule, days: [...schedule.days.slice(0, first), ...loop.map((d) => byDate.get(d.date)!)] };
}
