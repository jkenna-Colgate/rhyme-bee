import { useState } from "react";

type FoundOrder = "found" | "alphabetical";

/** The order resets only on a remount, so the caller keys this per Puzzle. */
export function FoundWords({
  answers,
  bonus,
  totalAnswers,
  pointsFor,
  ended,
}: {
  answers: readonly string[];
  bonus: readonly string[];
  totalAnswers: number;
  pointsFor: (word: string) => number;
  ended: boolean;
}) {
  const [order, setOrder] = useState<FoundOrder>("alphabetical");
  const alphabetical = order === "alphabetical";
  const ordered = (words: readonly string[]) => (alphabetical ? sortAlphabetically(words) : words);
  return (
    <>
      <section className="words__group" aria-label="Answers you have found">
        <div className="words__head">
          <h2 className="words__title">
            Answers, {answers.length} of {totalAnswers}
          </h2>
          {answers.length + bonus.length > 0 && (
            // The label never changes, only its fill, so switching cannot reflow the
            // heading row. The spoken name keeps "A–Z" so voice control can say it.
            <button
              type="button"
              className="link words__sort"
              aria-pressed={alphabetical}
              aria-label="A–Z: sort found words alphabetically"
              onClick={() => setOrder(alphabetical ? "found" : "alphabetical")}
            >
              A–Z
            </button>
          )}
        </div>
        {answers.length === 0 ? (
          <p className="words__empty">
            {/* Once the Session is over there is no entry control to point at. */}
            {ended ? "You found no Answers this time." : "No Answers yet. Type one above."}
          </p>
        ) : (
          <ul className="words__list">
            {ordered(answers).map((word) => (
              <li key={word} className="words__item">
                <span>{word}</span>
                <span>{pointsFor(word)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {bonus.length > 0 && (
        <section className="words__group" aria-label="Bonus Words you have found">
          <h2 className="words__title">Bonus Words, {bonus.length}</h2>
          <ul className="words__list">
            {ordered(bonus).map((word) => (
              <li key={word} className="words__item">
                <span>★ {word}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function sortAlphabetically(words: readonly string[]): string[] {
  return [...words].sort((a, b) => a.localeCompare(b, "en"));
}
