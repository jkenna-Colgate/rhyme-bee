import { act } from "react";
import { vi } from "vitest";

type Curation = typeof import("../../../src/curation.ts");

/** The fixture index is too small for the shipped size band, so Free Play is given the `ate` family alone. */
export async function curationWithOnlyAte(importOriginal: <T>() => Promise<T>): Promise<Curation> {
  const curation = await importOriginal<Curation>();
  return {
    ...curation,
    playableSeeds: (index) =>
      curation.playableSeeds(index, { min: 1, max: 1000 }).filter((seed) => seed.representative === "ate"),
  };
}

/** Puts today before the Schedule begins, so the game opens on a Puzzle the test index holds. */
export function setTodayBeforeSchedule(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2000, 0, 1));
}

export function stubReducedMotion(): void {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
}

export const answerBox = () => document.querySelector<HTMLInputElement>(".entry__input")!;

export function submitWord(word: string): void {
  act(() => {
    const input = answerBox();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, word);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    answerBox().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
