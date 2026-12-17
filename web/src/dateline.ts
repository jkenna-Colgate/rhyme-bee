/**
 * A calendar date as the masthead prints it: `2026-12-17` is "Thursday,
 * December 17".
 *
 * The parts are read by hand because `new Date("2026-12-17")` is midnight UTC,
 * which is still the day before for a player in America.
 */
export function dateline(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}
