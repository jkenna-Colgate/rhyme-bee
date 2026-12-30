const VISITED_KEY = "rhyme-bee:visited";

export function isFirstVisit(): boolean {
  try {
    return window.localStorage.getItem(VISITED_KEY) === null;
  } catch {
    return true;
  }
}

export function markVisited(): void {
  try {
    window.localStorage.setItem(VISITED_KEY, "1");
  } catch {
    // No storage available: the Tutorial reappears next visit. Not worth a crash.
  }
}
