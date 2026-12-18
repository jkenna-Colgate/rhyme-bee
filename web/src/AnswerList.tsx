import { useState, type ReactNode } from "react";

export type AnswerOrder = "input" | "alphabetical";

/**
 * The Answers a player has found, with a toggle between the order they were
 * found in and alphabetical. The order is held here and nowhere else, so it is
 * the same list during play and on the end screen, and a new game (a fresh
 * mount) always starts in input order.
 */
export function AnswerList({
  heading,
  words,
  pointsFor,
  empty,
}: {
  heading: ReactNode;
  words: readonly string[];
  pointsFor: (word: string) => number;
  empty: string;
}) {
  const [order, setOrder] = useState<AnswerOrder>("input");
  const alphabetical = order === "alphabetical";
  const shown = alphabetical ? sortAlphabetically(words) : words;
  return (
    <section className="words__group" aria-label="Answers you have found">
      <div className="words__head">
        <h2 className="words__title">{heading}</h2>
        {words.length > 0 && (
          // The label never changes, only its weight of underline, so switching
          // cannot reflow the heading row.
          <button
            type="button"
            className="link words__sort"
            aria-pressed={alphabetical}
            aria-label="Sort Answers alphabetically"
            onClick={() => setOrder(alphabetical ? "input" : "alphabetical")}
          >
            A–Z
          </button>
        )}
      </div>
      {words.length === 0 ? (
        <p className="words__empty">{empty}</p>
      ) : (
        <ul className="words__list">
          {shown.map((word) => (
            <li key={word} className="words__item">
              <span>{word}</span>
              <span>{pointsFor(word)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function sortAlphabetically(words: readonly string[]): string[] {
  return [...words].sort((a, b) => a.localeCompare(b, "en"));
}
