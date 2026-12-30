// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { PuzzleView } from "../PuzzleView.tsx";
import { setTodayBeforeSchedule } from "./puzzleViewSetup.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../speech.ts", () => ({ speak: vi.fn(), speechSupported: () => true }));
vi.mock("../../../src/curation.ts", async (importOriginal) =>
  (await import("./puzzleViewSetup.ts")).curationWithOnlyAte(importOriginal),
);

let root: Root;

const answerBox = () => document.querySelector<HTMLInputElement>(".entry__input")!;
const sortToggle = () => document.querySelector<HTMLButtonElement>(".words__sort");
const seedWord = () => document.querySelector(".seed__word .visually-hidden")!.textContent;

function click(button: HTMLButtonElement) {
  act(() => button.click());
}

function buttonNamed(name: string): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === name,
  )!;
}

function type(word: string) {
  act(() => {
    const input = answerBox();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, word);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    answerBox().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  setTodayBeforeSchedule();
  localStorage.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
  const container = document.createElement("main");
  container.className = "shell";
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<PuzzleView index={makeTestIndex()} />));
  click(document.querySelector<HTMLButtonElement>(".start-gate__start")!);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const shownBonus = () =>
  [...document.querySelectorAll('[aria-label="Bonus Words you have found"] .words__item span:first-child')].map(
    (el) => el.textContent,
  );

describe("the found-word order", () => {
  it("lets one toggle reorder the Bonus Words a real Session found", () => {
    type("sate");
    type("objurgate");
    expect(shownBonus()).toEqual(["★ objurgate", "★ sate"]);
    click(sortToggle()!);
    expect(shownBonus()).toEqual(["★ sate", "★ objurgate"]);
  });

  it("goes back to alphabetical when a new Puzzle opens", () => {
    expect(seedWord()).toBe("ate");
    type("late");
    click(sortToggle()!);
    expect(sortToggle()!.getAttribute("aria-pressed")).toBe("false");

    click(buttonNamed("Free play"));
    // The same Seed Word in a new Session, which is the case a key on the Seed Word
    // would miss.
    expect(seedWord()).toBe("ate");
    expect(sortToggle()).toBeNull();
    type("late");

    expect(sortToggle()!.getAttribute("aria-pressed")).toBe("true");
  });
});
