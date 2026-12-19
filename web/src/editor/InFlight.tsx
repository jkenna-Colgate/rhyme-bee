/**
 * What a writing request shows while it runs, for the typed Submit and the
 * pasted pile's accept. Agent waits are serial and can run for minutes or
 * hours, so the seconds tick beside the worst case, to tell running from hung.
 * The bound is a maximum, not an estimate. The shell owns the clock and bound;
 * each caller brings its own clauses.
 */

import type { ReactNode } from "react";
import { WORST_CASE_MS_PER_WORD } from "./add.ts";

export function InFlight({
  count,
  elapsedMs,
  doing,
  leaving,
}: {
  /** How many words this batch carries, which the bound is computed from. */
  count: number;
  elapsedMs: number;
  /** What is happening, as a clause: it follows the clock and precedes the bound. */
  doing: ReactNode;
  /** What is safe to do while it runs, as a sentence of its own. */
  leaving: ReactNode;
}) {
  const worstCaseMinutes = Math.ceil((count * WORST_CASE_MS_PER_WORD) / 60_000);
  return (
    <p className="editor-add-inflight" role="status">
      <strong>{Math.floor(elapsedMs / 1000)}s</strong> — {doing}. A word no compound split
      reaches waits on an agent for up to a minute, so this can run to {worstCaseMinutes}{" "}
      {worstCaseMinutes === 1 ? "minute" : "minutes"}. {leaving}
    </p>
  );
}
