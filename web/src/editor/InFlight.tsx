/**
 * Agent waits are serial and can run for minutes or hours, so the seconds tick beside the worst
 * case, to tell running from hung.
 */

import type { ReactNode } from "react";
import { WORST_CASE_MS_PER_WORD } from "./add.ts";

export function InFlight({
  count,
  elapsedMs,
  doing,
  leaving,
}: {
  count: number;
  elapsedMs: number;
  /** A clause: it follows the clock and precedes the bound. */
  doing: ReactNode;
  /** A sentence of its own, saying what is safe to do while it runs. */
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
