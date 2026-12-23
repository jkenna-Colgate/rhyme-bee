/**
 * The wordmark over a double rule, and the edition beside it: the day for a
 * Daily Puzzle, or the name of anything with no day. The edition is not above
 * the Seed Word because that space is kept clear for the bee.
 */

import type { ReactNode } from "react";
import { Bee } from "./bee/Bee.tsx";
import { GAME_NAME } from "./brand.ts";

export function Masthead({ children }: { children: ReactNode }) {
  return (
    <header className="masthead">
      <h1 className="shell__brand">
        <Bee className="shell__bee" />
        {GAME_NAME}
      </h1>
      <div className="masthead__edition">{children}</div>
    </header>
  );
}
