/**
 * The top of the page: the wordmark over a double rule, and the edition beside
 * it. The edition says which Puzzle this page is, as a newspaper's date does:
 * the day for a Daily Puzzle, and the name of anything that has no day.
 *
 * The edition stands here and not above the Seed Word because the space there is
 * kept clear for the bee (#332).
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
