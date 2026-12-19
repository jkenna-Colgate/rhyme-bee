/**
 * Whether this browser has opened the game before, which the Tutorial hangs
 * off. Storage is guarded like `usePuzzleSession.ts`'s: failing shows the
 * Tutorial again, which is survivable, where a throwing boot is not.
 */

const VISITED_KEY = "rhyme-bee:visited";

/** True until `markVisited` has recorded a visit in this browser. */
export function isFirstVisit(): boolean {
  try {
    return window.localStorage.getItem(VISITED_KEY) === null;
  } catch {
    return true;
  }
}

/** Remember this browser, so the Tutorial is not offered a second time. */
export function markVisited(): void {
  try {
    window.localStorage.setItem(VISITED_KEY, "1");
  } catch {
    // No storage available: the Tutorial reappears next visit. Not worth a crash.
  }
}
