import type { SeedWord } from "./rhymeIndex.ts";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const DAYS_PER_WEEK = WEEKDAYS.length;

export interface Schedulable {
  rhymeKey: string;
  representative: string;
  difficulty: number;
}

export interface ScheduledDay<T extends Schedulable> {
  date: string;
  weekday: Weekday;
  week: number;
  entry: T;
}

export interface Deal<T extends Schedulable> {
  days: ScheduledDay<T>[];
  /** 0 when the last week is whole. */
  finalWeekLength: number;
}

/**
 * FNV-1a, fixed so a rebuild deals the same calendar under a review. It scrambles a band's order,
 * which kept by Difficulty would ramp the weeks across the year as well.
 */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekdayOf(isoDate: string): Weekday {
  // getUTCDay is Sunday-based; the schedule is Monday-based.
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[(day + 6) % DAYS_PER_WEEK]!;
}

/** The banded deal (ADR-0012). */
export function dealSchedule<T extends Schedulable>(
  pool: readonly T[],
  startDate: string,
): Deal<T> {
  if (weekdayOf(startDate) !== "Mon") {
    throw new Error(`schedule must start on a Monday; ${startDate} is a ${weekdayOf(startDate)}`);
  }

  // Ties break on Rhyme Key, so the deal does not depend on the pool's order.
  const sorted = [...pool].sort(
    (a, b) => a.difficulty - b.difficulty || a.rhymeKey.localeCompare(b.rhymeKey),
  );

  // A remainder ends on a short final week. It runs from Monday, so the weekdays it reaches get one
  // more entry each when the bands are cut.
  const fullWeeks = Math.floor(sorted.length / DAYS_PER_WEEK);
  const finalWeekLength = sorted.length % DAYS_PER_WEEK;

  const bands: T[][] = [];
  let cut = 0;
  for (let i = 0; i < DAYS_PER_WEEK; i++) {
    const size = fullWeeks + (i < finalWeekLength ? 1 : 0);
    bands.push(
      sorted
        .slice(cut, cut + size)
        .sort((a, b) => hash(a.rhymeKey) - hash(b.rhymeKey) || a.rhymeKey.localeCompare(b.rhymeKey)),
    );
    cut += size;
  }

  const days: ScheduledDay<T>[] = [];
  for (let offset = 0; offset < sorted.length; offset++) {
    const weekdayIndex = offset % DAYS_PER_WEEK;
    const weekIndex = Math.floor(offset / DAYS_PER_WEEK);
    days.push({
      date: addDays(startDate, offset),
      weekday: WEEKDAYS[weekdayIndex]!,
      week: weekIndex + 1,
      entry: bands[weekdayIndex]![weekIndex]!,
    });
  }

  return { days, finalWeekLength };
}

/** The days in front of the lap are spares, played once (ADR-0012, amended 2026-10-11). */
export function lapStartOf(deal: Deal<Schedulable>): string | undefined {
  return deal.days[deal.finalWeekLength]?.date;
}

export interface ScheduleDay {
  date: string;
  weekday: Weekday;
  week: number;
  seed: string;
  rhymeKey: string;
  answerCount: number;
  difficulty: number;
}

export interface Schedule {
  startDate: string;
  days: ScheduleDay[];
  /**
   * Days from here to the end loop; days before it play once (ADR-0012, amended 2026-10-11). Absent,
   * the Schedule does not loop, which only fixtures rely on.
   */
  lapStart?: string;
  /** The band the run was dealt from, so the Editor's Pass can spot a drifted day without a re-deal. */
  band?: SizeBand;
}

export interface SizeBand {
  min: number;
  max: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isScheduleDay(value: unknown): value is ScheduleDay {
  if (typeof value !== "object" || value === null) return false;
  const day = value as Partial<ScheduleDay>;
  return (
    typeof day.date === "string" &&
    ISO_DATE.test(day.date) &&
    typeof day.weekday === "string" &&
    (WEEKDAYS as readonly string[]).includes(day.weekday) &&
    typeof day.week === "number" &&
    typeof day.seed === "string" &&
    typeof day.rhymeKey === "string" &&
    typeof day.answerCount === "number" &&
    typeof day.difficulty === "number"
  );
}

/**
 * Refuses a file that has changed shape rather than half-reading it, which would serve a Puzzle on
 * `undefined`. Null sends the caller to Free Play.
 */
export function parseSchedule(raw: unknown): Schedule | null {
  if (typeof raw !== "object" || raw === null) return null;
  const artifact = raw as { startDate?: unknown; lapStart?: unknown; days?: unknown; band?: unknown };
  if (typeof artifact.startDate !== "string") return null;
  if (!Array.isArray(artifact.days) || artifact.days.length === 0) return null;
  if (!artifact.days.every(isScheduleDay)) return null;
  const schedule: Schedule = { startDate: artifact.startDate, days: artifact.days };
  if (artifact.lapStart !== undefined) {
    if (typeof artifact.lapStart !== "string" || !isLoop(artifact.days, artifact.lapStart)) {
      return null;
    }
    schedule.lapStart = artifact.lapStart;
  }
  // Optional: only the Editor's Pass is poorer without it.
  const band = artifact.band as Partial<SizeBand> | undefined;
  if (typeof band?.min === "number" && typeof band.max === "number") {
    schedule.band = { min: band.min, max: band.max };
  }
  return schedule;
}

const MS_PER_DAY = 86_400_000;

/** The shape alone would let 30 February through. */
export function isCalendarDate(isoDate: string): boolean {
  if (!ISO_DATE.test(isoDate)) return false;
  const time = Date.parse(`${isoDate}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === isoDate;
}

export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY,
  );
}

function loopDays(days: readonly ScheduleDay[], lapStart: string): ScheduleDay[] {
  const first = days.findIndex((d) => d.date === lapStart);
  return first === -1 ? [] : days.slice(first);
}

/** Consecutive so a date is found by counting, and whole weeks so each Seed Word keeps its weekday. */
function isLoop(days: readonly ScheduleDay[], lapStart: string): boolean {
  if (!isCalendarDate(lapStart)) return false;
  const loop = loopDays(days, lapStart);
  return (
    loop.length > 0 &&
    loop.length % DAYS_PER_WEEK === 0 &&
    loop.every((day, i) => day.date === addDays(lapStart, i))
  );
}

/** Past the list the day comes back with the date it was listed on, not `isoDate`. */
export function scheduledDayFor(schedule: Schedule, isoDate: string): ScheduleDay | null {
  if (!isCalendarDate(isoDate)) return null;
  const { lapStart } = schedule;
  if (lapStart === undefined || isoDate < lapStart) {
    return schedule.days.find((d) => d.date === isoDate) ?? null;
  }
  const loop = loopDays(schedule.days, lapStart);
  return loop[daysBetween(lapStart, isoDate) % loop.length] ?? null;
}

/** Null for a day that will not play again: a spare, or a gone day of a Schedule that does not loop. */
export function nextDateOf(
  schedule: Schedule,
  day: Pick<ScheduleDay, "date">,
  today: string,
): string | null {
  if (day.date >= today) return day.date;
  const { lapStart } = schedule;
  if (lapStart === undefined || day.date < lapStart) return null;
  const lap = loopDays(schedule.days, lapStart).length;
  return addDays(day.date, Math.ceil(daysBetween(day.date, today) / lap) * lap);
}

/**
 * Pinned to its recorded Rhyme Key, so an ambiguous Seed Word cannot misfire into another Puzzle.
 * Null means no Daily Puzzle: play Free Play.
 */
export function seedForDate(schedule: Schedule | null, isoDate: string): SeedWord | null {
  if (schedule === null) return null;
  const day = scheduledDayFor(schedule, isoDate);
  return day === null ? null : { word: day.seed, rhymeKey: day.rhymeKey };
}

/**
 * The rollover is local midnight (ADR-0013). Not `toISOString`, which would serve tomorrow's Puzzle
 * all evening west of Greenwich.
 */
export function localCalendarDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface Reviewable extends Schedulable {
  answerCount: number;
  nativeCount: number;
}

export interface WeekdayBand {
  weekday: Weekday;
  min: number;
  max: number;
}

export interface ShortFinalWeek<T extends Reviewable> {
  week: number;
  length: number;
  days: ScheduledDay<T>[];
}

export interface ScheduleReview<T extends Reviewable> {
  totalDays: number;
  weeks: number;
  ramp: WeekdayBand[];
  shortFinalWeek: ShortFinalWeek<T> | null;
  flagged: ScheduledDay<T>[];
}

function bandsByWeekday(entries: { weekday: Weekday; difficulty: number }[]): WeekdayBand[] {
  const bands: WeekdayBand[] = [];
  for (const weekday of WEEKDAYS) {
    const band = entries.filter((e) => e.weekday === weekday).map((e) => e.difficulty);
    if (band.length === 0) continue;
    bands.push({ weekday, min: Math.min(...band), max: Math.max(...band) });
  }
  return bands;
}

/** Abbreviations and fragments hold wordhood and are short, and a player hearing one may not know it. */
const FLAG_MAX_SEED_LENGTH = 3;

/** ADR-0008's gray band: a family this thin passed the Shadow Key gate only just. */
const FLAG_MAX_NATIVE_COUNT = 3;

/** Advisory. A Seed Word is shown and spoken, so one that is not a recognisable word is the failure to catch. */
function isFlagged<T extends Reviewable>(day: ScheduledDay<T>): boolean {
  return (
    day.entry.representative.length <= FLAG_MAX_SEED_LENGTH ||
    day.entry.nativeCount <= FLAG_MAX_NATIVE_COUNT
  );
}

export function reviewSchedule<T extends Reviewable>(deal: Deal<T>): ScheduleReview<T> {
  const { days, finalWeekLength } = deal;
  const weeks = Math.ceil(days.length / DAYS_PER_WEEK);

  const ramp = bandsByWeekday(
    days.map((d) => ({ weekday: d.weekday, difficulty: d.entry.difficulty })),
  );

  const shortFinalWeek =
    finalWeekLength > 0
      ? { week: weeks, length: finalWeekLength, days: days.slice(-finalWeekLength) }
      : null;

  return {
    totalDays: days.length,
    weeks,
    ramp,
    shortFinalWeek,
    flagged: days.filter(isFlagged),
  };
}

export function scheduleBands(schedule: Schedule): {
  weekday: WeekdayBand[];
  size: SizeBand | undefined;
} {
  return { weekday: bandsByWeekday(schedule.days), size: schedule.band };
}

export interface PuzzleFacts {
  answerCount: number;
  maxScore: number;
  difficulty: number;
}

export type DriftReason = "answer-count-out-of-band" | "difficulty-out-of-band";

export interface DayDrift {
  date: string;
  weekday: Weekday;
  seed: string;
  rhymeKey: string;
  recorded: { answerCount: number; difficulty: number };
  recomputed: PuzzleFacts;
  weekdayBand: WeekdayBand | null;
  sizeBand: SizeBand | undefined;
  drifted: boolean;
  reasons: DriftReason[];
}

/** Half a step of the artifact's `toFixed(4)`, so rounding is not drift. Any wider would absorb real drift. */
const DIFFICULTY_TOLERANCE = 5e-5;

export function checkDayDrift(
  day: ScheduleDay,
  recomputed: PuzzleFacts,
  bands: { weekday: WeekdayBand[]; size: SizeBand | undefined },
): DayDrift {
  const weekdayBand = bands.weekday.find((b) => b.weekday === day.weekday) ?? null;
  const reasons: DriftReason[] = [];

  if (
    bands.size !== undefined &&
    (recomputed.answerCount < bands.size.min || recomputed.answerCount > bands.size.max)
  ) {
    reasons.push("answer-count-out-of-band");
  }
  if (
    weekdayBand !== null &&
    (recomputed.difficulty < weekdayBand.min - DIFFICULTY_TOLERANCE ||
      recomputed.difficulty > weekdayBand.max + DIFFICULTY_TOLERANCE)
  ) {
    reasons.push("difficulty-out-of-band");
  }

  return {
    date: day.date,
    weekday: day.weekday,
    seed: day.seed,
    rhymeKey: day.rhymeKey,
    recorded: { answerCount: day.answerCount, difficulty: day.difficulty },
    recomputed,
    weekdayBand,
    sizeBand: bands.size,
    drifted: reasons.length > 0,
    reasons,
  };
}
