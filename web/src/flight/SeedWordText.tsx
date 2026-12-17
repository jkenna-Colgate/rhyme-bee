import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { Bee, BEE_FRAME } from "../bee/Bee.tsx";
import { landingLetter } from "./flightPlan.ts";
import { letterInk, type LetterInk } from "./letterInk.ts";

const FEET: CSSProperties = {
  ["--feet-across" as string]: `${(-BEE_FRAME.x / BEE_FRAME.width) * 100}%`,
  ["--feet-down" as string]: `${(-BEE_FRAME.y / BEE_FRAME.height) * 100}%`,
};

/** The bee standing with its feet on the point this sits at. */
export function PerchedBee({ facing, className = "" }: { facing: "left" | "right"; className?: string }) {
  return (
    <span className={`perch perch--facing-${facing} ${className}`} style={FEET} aria-hidden="true">
      <Bee legs="standing" className="perch__bee" />
    </span>
  );
}

/**
 * The Seed Word, a letter at a time so that each can rise as the bee passes, and
 * whole for a screen reader. `perched` stands the bee on it, looking back along it.
 */
export function SeedWordText({ word, perched }: { word: string; perched: boolean }) {
  const wordRef = useRef<HTMLParagraphElement>(null);
  usePerch(wordRef, word, perched);
  return (
    <p ref={wordRef} className="seed__word" style={{ "--letters": word.length } as CSSProperties}>
      <span aria-hidden="true">
        {[...word].map((letter, i) => (
          <span key={i} className="seed__letter">
            {letter}
          </span>
        ))}
      </span>
      <span className="visually-hidden">{word}</span>
      {perched && <PerchedBee facing="left" />}
    </p>
  );
}

/**
 * Stands the bee on the ink of its letter. The place is kept in ems, so it stays
 * right however the word is resized, and is measured again once the fonts are in.
 */
function usePerch(wordRef: React.RefObject<HTMLElement>, word: string, perched: boolean) {
  useLayoutEffect(() => {
    if (!perched) return;
    let live = true;
    const place = () => {
      const element = wordRef.current;
      if (live && element) placePerch(element);
    };
    place();
    document.fonts?.ready.then(place);
    return () => {
      live = false;
    };
  }, [wordRef, word, perched]);
}

function placePerch(word: HTMLElement) {
  const perch = word.querySelector<HTMLElement>(".perch");
  const letters = [...word.querySelectorAll<HTMLElement>(".seed__letter")];
  if (!perch || letters.length === 0) return;
  const style = getComputedStyle(word);
  const font = { weight: style.fontWeight, family: style.fontFamily };
  const inks = letters.map((letter) => letterInk(letter.textContent ?? "", font));
  if (inks.some((ink) => ink === null)) return;
  const index = landingLetter(inks.map((ink) => ink!.top));
  const letter = letters[index]!;
  const ink = inks[index] as LetterInk;
  const size = parseFloat(style.fontSize);
  perch.style.left = `${letter.offsetLeft / size + ink.middle}em`;
  perch.style.top = `${letter.offsetTop / size + ink.baseline - ink.top}em`;
  perch.dataset.letter = String(index);
}
