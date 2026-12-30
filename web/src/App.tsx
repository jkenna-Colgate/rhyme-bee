import type { ReactNode } from "react";
import { localCalendarDate } from "../../src/schedule.ts";
import { dateline } from "./dateline.ts";
import { LoadError } from "./LoadError.tsx";
import { Masthead } from "./Masthead.tsx";
import { useRhymeIndex } from "./useRhymeIndex.ts";
import { PuzzleView } from "./PuzzleView.tsx";

export function App() {
  const load = useRhymeIndex();

  return (
    <main className="shell">
      {load.status === "loading" && (
        <BeforePuzzle>
          <Loading />
        </BeforePuzzle>
      )}
      {load.status === "error" && (
        <BeforePuzzle>
          <LoadError message={load.message} />
        </BeforePuzzle>
      )}
      {load.status === "ready" && <PuzzleView index={load.index} />}
    </main>
  );
}

/** `PuzzleView` sets a masthead of its own, because the Puzzle it opens decides what it says. */
function BeforePuzzle({ children }: { children: ReactNode }) {
  return (
    <>
      <Masthead>
        <p>{dateline(localCalendarDate())}</p>
      </Masthead>
      {children}
    </>
  );
}

function Loading() {
  return (
    <section className="panel" role="status" aria-live="polite">
      <h2 className="panel__title">Loading today’s words…</h2>
      <p className="loading__trail" aria-hidden="true" />
    </section>
  );
}
