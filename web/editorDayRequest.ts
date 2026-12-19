/**
 * Which day the editor's day endpoint is asked for. No date means tomorrow, the
 * next day to go live and the last moment a correction is cheap; resolving it
 * here keeps the browser from showing a date on its own authority.
 */

/** ISO `YYYY-MM-DD`, the spelling the schedule artifact uses. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A read carries no body; this only bounds one that arrives anyway. */
export const MAX_REQUEST_BODY_BYTES = 512;

export type EditorDayRequest = { ok: true; date: string } | { ok: false; error: string };

/** Mounting strips the path, so `url` usually arrives as `/` with the query attached. */
export function editorDayRequest(url: string, today: string): EditorDayRequest {
  const named = new URL(url, "http://localhost").searchParams.get("date");
  // The date control sends `date=` when the editor clears it.
  if (named === null || named === "") return { ok: true, date: dayAfter(today) };
  if (!ISO_DATE.test(named)) {
    return { ok: false, error: `"${named}" is not a date. Dates are written YYYY-MM-DD.` };
  }
  return { ok: true, date: named };
}

/**
 * Local time throughout, because the day the editor means is on their own
 * calendar. Not imported from `scripts/editorArgs.ts`, which ADR-0016 retires with the CLI.
 */
function dayAfter(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day + 1);
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
