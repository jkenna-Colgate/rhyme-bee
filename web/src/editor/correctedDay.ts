/** Demotions come out first, because a word with no wordhood has no Tier to move to. */

import type { ScheduledDayReadout, DayWord } from "../../../scripts/editor/editorDay.ts";
import type { PuzzleFacts } from "../../../src/schedule.ts";
import { demotedWords, withoutDemoted, type DemotionState } from "./demote.ts";
import { retierDay, type RetieredDay, type RetieredWord, type TierPickerState } from "./retier.ts";

export interface CorrectedDay extends RetieredDay {
  moved: boolean;
}

export function correctedDay(
  readout: ScheduledDayReadout,
  picking: TierPickerState | null,
  demotions: DemotionState | null,
): CorrectedDay {
  // `useTierPicker` keeps the previous day's state until the new day's fetch lands.
  const verdicts = picking?.date === readout.date ? picking : null;

  const day = withoutDemoted(
    { answers: readout.answers, bonusWords: readout.bonusWords },
    readout.facts,
    demotedWords(demotions?.standing ?? []),
  );

  const corrected =
    verdicts === null
      ? {
          answers: day.lists.answers.map(unjudged),
          bonusWords: day.lists.bonusWords.map(unjudged),
          facts: day.facts,
        }
      : retierDay(day.lists, verdicts);

  return { ...corrected, moved: !sameFigures(corrected.facts, readout.facts) };
}

function unjudged(entry: DayWord): RetieredWord {
  return {
    ...entry,
    verdict: null,
    rows: 0,
    locked: false,
    moved: false,
    source: null,
    sourceVerdict: null,
  };
}

/**
 * Exact `===` on Difficulty is sound: it is a quotient of integer point sums,
 * and an unchanged day is summed in the same order.
 */
function sameFigures(a: PuzzleFacts, b: PuzzleFacts): boolean {
  return a.answerCount === b.answerCount && a.maxScore === b.maxScore && a.difficulty === b.difficulty;
}
