// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { PuzzleView } from "../PuzzleView.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../speech.ts", () => ({ speak: vi.fn(), speechSupported: () => true }));
// The fixture index is too small for the shipped size band, so Free Play is given
// the `ate` family alone.
vi.mock("../../../src/curation.ts", async (importOriginal) => {
  const curation = await importOriginal<typeof import("../../../src/curation.ts")>();
  return {
    ...curation,
    playableSeeds: (index: Parameters<typeof curation.playableSeeds>[0]) =>
      curation.playableSeeds(index, { min: 1, max: 1000 }).filter((seed) => seed.representative === "ate"),
  };
});

const EVERY_ANSWER_BUT_LATE = ["eight", "gate", "collate", "impregnate", "adjudicate", "defenestrate"];

let root: Root;

const answerBox = () => document.querySelector<HTMLInputElement>(".entry__input")!;
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const ladderSteps = () =>
  [...document.querySelectorAll(".ladder__rank > span:first-child")].map((step) => step.textContent);
const shimmering = (selector: string) =>
  document.querySelector(`${selector} .rank-shakespeare`)?.textContent;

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
  // A day before the Schedule begins, so the game opens on a Puzzle the test index holds.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2000, 0, 1));
  localStorage.clear();
  // Reduced motion, so the start tap opens the page with no flight to step through.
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

describe("the top Rank", () => {
  it("is named nowhere before a player reaches it", () => {
    expect(document.body.textContent).not.toContain("Shakespeare");
    expect(ladderSteps()[0]).toBe("Laureate");

    EVERY_ANSWER_BUT_LATE.forEach(type);

    expect(text(".rank-line__standing b")).toBe("Laureate");
    expect(text(".rank-line__standing")).not.toMatch(/ to /);
    expect(ladderSteps()[0]).toBe("Laureate");
    expect(document.body.textContent).not.toContain("Shakespeare");
  });

  it("shimmers everywhere it is shown once reached", () => {
    [...EVERY_ANSWER_BUT_LATE, "late"].forEach(type);

    expect(shimmering(".rank-banner")).toBe("Shakespeare");
    expect(text(".dialog__body")).toMatch(/^Thou hast rhymed it all\. Final Score \d+, Rank Shakespeare\.$/);
    expect(shimmering(".dialog__body")).toBe("Shakespeare");
    expect(shimmering(".rank-line__standing")).toBe("Shakespeare");
    expect(text(".rank-line__standing")).toContain("Every Answer found");
    expect(ladderSteps()[0]).toBe("Shakespeare");
    expect(shimmering(".ladder__rank--held")).toBe("Shakespeare");

    click(buttonNamed("Keep hunting for Bonus Words"));
    click(buttonNamed("★ Show the Bonus Words I missed"));
    expect(shimmering(".ended__detail")).toBe("Shakespeare");
  });

  it("is hidden again on the next Puzzle", () => {
    [...EVERY_ANSWER_BUT_LATE, "late"].forEach(type);
    click(buttonNamed("Keep hunting for Bonus Words"));

    click(buttonNamed("Free play"));

    expect(ladderSteps()[0]).toBe("Laureate");
    expect(document.body.textContent).not.toContain("Shakespeare");
  });

  it("is the only Rank that shimmers", () => {
    EVERY_ANSWER_BUT_LATE.forEach(type);
    expect(document.querySelector(".rank-shakespeare")).toBeNull();
  });
});
