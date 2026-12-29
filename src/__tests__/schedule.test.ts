import { describe, expect, it } from "vitest";
import {
  dealSchedule,
  DAYS_PER_WEEK,
  lapStartOf,
  parseSchedule,
  scheduledDayFor,
  type Schedulable,
} from "../schedule.ts";

function pool(count: number): Schedulable[] {
  return Array.from({ length: count }, (_, i) => ({
    rhymeKey: `K${String(i).padStart(3, "0")}`,
    representative: `word${i}`,
    difficulty: i / count,
  }));
}

const MONDAY = "2026-08-03";

describe("the ramp holds within every week", () => {
  const { days } = dealSchedule(pool(294), MONDAY);

  it("places every entry exactly once", () => {
    expect(days).toHaveLength(294);
    expect(new Set(days.map((d) => d.entry.rhymeKey)).size).toBe(294);
  });

  it("ramps Difficulty monotonically Monday to Sunday, in all 42 weeks", () => {
    for (let week = 0; week < days.length / DAYS_PER_WEEK; week++) {
      const run = days.slice(week * DAYS_PER_WEEK, (week + 1) * DAYS_PER_WEEK);
      expect(run.map((d) => d.weekday)).toEqual([
        "Mon",
        "Tue",
        "Wed",
        "Thu",
        "Fri",
        "Sat",
        "Sun",
      ]);
      const difficulties = run.map((d) => d.entry.difficulty);
      expect(difficulties).toEqual([...difficulties].sort((a, b) => a - b));
    }
  });

  it("dates run consecutively from the start date", () => {
    expect(days[0]?.date).toBe(MONDAY);
    expect(days[1]?.date).toBe("2026-08-04");
    expect(days[7]?.date).toBe("2026-08-10");
    expect(days[7]?.week).toBe(2);
  });
});

describe("weeks do not ramp across the run", () => {
  it("does not order a weekday's slot by week", () => {
    const { days } = dealSchedule(pool(294), MONDAY);
    const mondays = days.filter((d) => d.weekday === "Mon").map((d) => d.entry.difficulty);
    expect(mondays).not.toEqual([...mondays].sort((a, b) => a - b));
  });
});

describe("determinism", () => {
  it("deals the same calendar on every run", () => {
    const once = dealSchedule(pool(294), MONDAY);
    const twice = dealSchedule(pool(294), MONDAY);
    expect(once.days).toEqual(twice.days);
  });

  it("does not depend on the pool's incoming order", () => {
    const forwards = dealSchedule(pool(294), MONDAY);
    const backwards = dealSchedule([...pool(294)].reverse(), MONDAY);
    expect(backwards.days).toEqual(forwards.days);
  });
});

describe("a pool that is not a multiple of seven", () => {
  const { days, finalWeekLength } = dealSchedule(pool(291), MONDAY);

  it("places every entry, ending on a short final week", () => {
    expect(days).toHaveLength(291);
    expect(new Set(days.map((d) => d.entry.rhymeKey)).size).toBe(291);
    expect(finalWeekLength).toBe(4);
  });

  it("runs the short week from Monday, so it holds the front of the ramp", () => {
    const finalWeek = days.slice(-finalWeekLength);
    expect(finalWeek.map((d) => d.weekday)).toEqual(["Mon", "Tue", "Wed", "Thu"]);
    const difficulties = finalWeek.map((d) => d.entry.difficulty);
    expect(difficulties).toEqual([...difficulties].sort((a, b) => a - b));
  });

  it("still ramps in every whole week before it", () => {
    const wholeWeeks = (days.length - finalWeekLength) / DAYS_PER_WEEK;
    for (let week = 0; week < wholeWeeks; week++) {
      const run = days.slice(week * DAYS_PER_WEEK, (week + 1) * DAYS_PER_WEEK);
      const difficulties = run.map((d) => d.entry.difficulty);
      expect(difficulties).toEqual([...difficulties].sort((a, b) => a - b));
    }
  });

  it("reports a whole number of weeks as no short week at all", () => {
    expect(dealSchedule(pool(294), MONDAY).finalWeekLength).toBe(0);
  });
});

describe("the lap of a fresh deal", () => {
  // The short week is the deal's last, so the lap is whole weeks counted back from the end, and the first
  // four days are spares.
  const deal = dealSchedule(pool(291), MONDAY);
  const lapStart = lapStartOf(deal)!;
  const schedule = parseSchedule({
    startDate: MONDAY,
    lapStart,
    days: deal.days.map((day) => ({
      date: day.date,
      weekday: day.weekday,
      week: day.week,
      seed: day.entry.representative,
      rhymeKey: day.entry.rhymeKey,
      answerCount: 10,
      difficulty: day.entry.difficulty,
    })),
  });

  it("starts after the spares, so the lap is a whole number of weeks", () => {
    expect(lapStart).toBe("2026-08-07");
    expect(schedule?.lapStart).toBe(lapStart);
  });

  it("gives every date past the list a day on its own weekday", () => {
    const last = deal.days.at(-1)!.date;
    for (const [date, weekday] of [
      [last, "Thu"],
      ["2027-05-21", "Fri"],
      ["2027-05-24", "Mon"],
      ["2028-01-02", "Sun"],
    ] as const) {
      expect(scheduledDayFor(schedule!, date)?.weekday, date).toBe(weekday);
    }
  });

  it("starts on the first day when the deal is whole weeks", () => {
    expect(lapStartOf(dealSchedule(pool(294), MONDAY))).toBe(MONDAY);
  });

  it("has no lap for a pool short of one week", () => {
    expect(lapStartOf(dealSchedule(pool(5), MONDAY))).toBeUndefined();
  });
});

describe("the start date", () => {
  it("refuses a start that is not a Monday", () => {
    expect(() => dealSchedule(pool(14), "2026-08-04")).toThrow(/Monday/);
  });
});
