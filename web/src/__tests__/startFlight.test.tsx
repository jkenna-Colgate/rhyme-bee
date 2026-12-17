// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { PuzzleView } from "../PuzzleView.tsx";
import { speak } from "../speech.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../speech.ts", () => ({ speak: vi.fn(), speechSupported: () => true }));

const index = makeTestIndex();
const LANDS = 0.1;

let root: Root;
let now = 0;
let frames = new Map<number, FrameRequestCallback>();
let lastFrame = 0;

/** Moves the clock on, a frame at a time, as a browser would. */
function advance(ms: number) {
  const end = now + ms;
  act(() => {
    while (now < end) {
      now = Math.min(end, now + 16);
      const due = [...frames.values()];
      frames = new Map();
      for (const step of due) step(now);
    }
  });
}

function openGame({ reducedMotion = false, random = LANDS } = {}) {
  vi.spyOn(Math, "random").mockReturnValue(random);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reducedMotion && query.includes("reduce") }));
  const container = document.createElement("main");
  container.className = "shell";
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<PuzzleView index={index} />));
}

function tapStart() {
  act(() => document.querySelector<HTMLButtonElement>(".start-gate__start")!.click());
}

const answerBox = () => document.querySelector<HTMLInputElement>(".entry__input")!;
const flight = () => document.querySelector(".flight");
const seedWord = () => document.querySelector(".seed__word .visually-hidden")!.textContent;

/** What is left on the page that the flight put there. */
function leftovers(): string[] {
  const styled = [...document.querySelectorAll<HTMLElement>(".shell [style]")].filter(
    (element) => element.style.opacity || element.style.visibility || element.style.top || element.style.transform,
  );
  return [
    ...styled.map((element) => `inline style on .${element.className}`),
    ...[...document.querySelectorAll(".flight, .panel--arriving, .arriving")].map((e) => `.${e.className}`),
  ];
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
  now = 0;
  frames = new Map();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (step: FrameRequestCallback) => {
    frames.set(++lastFrame, step);
    return lastFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  // A page with no layout engine has nowhere to fly, so every box is given a size.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 100, 112, 60));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the start tap", () => {
  it("speaks the Seed Word before the animation does anything", () => {
    openGame();
    const measured = vi.mocked(Element.prototype.getBoundingClientRect);
    let animationWorkBeforeSpeech: unknown[] = ["speak was not called"];
    vi.mocked(speak).mockImplementation(() => {
      animationWorkBeforeSpeech = [
        ...measured.mock.calls.map(() => "a measurement"),
        ...[...frames.keys()].map(() => "a frame"),
        ...(flight() ? ["the flight's layer"] : []),
      ];
    });

    tapStart();

    expect(speak).toHaveBeenCalledWith("ate");
    expect(animationWorkBeforeSpeech).toEqual([]);
  });
});

describe("a flight in progress", () => {
  it("leaves the answer box focused, and hears a word typed and entered mid-flight", () => {
    openGame();
    tapStart();
    advance(600);
    expect(flight()).not.toBeNull();
    expect(document.activeElement).toBe(answerBox());

    type("late");

    expect(document.querySelector(".words__list")?.textContent).toContain("late");
    expect(answerBox().value).toBe("");
    advance(5000);
    expect(document.querySelector(".words__list")?.textContent).toContain("late");
    expect(leftovers()).toEqual([]);
  });

  it("reads the Seed Word to a screen reader as one word, and the bee not at all", () => {
    openGame();
    tapStart();
    advance(600);
    const word = document.querySelector(".seed__word")!;
    const spoken = [...word.childNodes]
      .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true"))
      .map((node) => node.textContent)
      .join("");
    expect(spoken).toBe("ate");
    expect(flight()!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("under reduced motion", () => {
  it("changes the page at once, with the bee already on the word", () => {
    openGame({ reducedMotion: true, random: 0.9 });
    tapStart();
    expect(flight()).toBeNull();
    expect(frames.size).toBe(0);
    expect(document.querySelector(".seed__word .perch")).not.toBeNull();
    expect(leftovers()).toEqual([]);
    expect(seedWord()).toBe("ate");
  });
});

describe("cleaning up", () => {
  const interruptions = {
    "the screen turning round": () => {
      vi.stubGlobal("innerWidth", innerWidth + 200);
      dispatchEvent(new Event("resize"));
    },
    "a switch to another tab": () => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    },
    "the page going away": () => root.unmount(),
  };

  it.each(Object.entries(interruptions))("leaves nothing behind after %s", (_, interrupt) => {
    openGame();
    const listening = vi.spyOn(window, "addEventListener");
    const unlistening = vi.spyOn(window, "removeEventListener");
    tapStart();
    advance(600);
    expect(flight()).not.toBeNull();

    act(interrupt);

    expect(flight()).toBeNull();
    expect(frames.size).toBe(0);
    expect(leftovers()).toEqual([]);
    const resizeListeners = (spy: typeof listening) => spy.mock.calls.filter(([type]) => type === "resize").length;
    expect(resizeListeners(unlistening)).toBe(resizeListeners(listening));
  });

  it("leaves the page complete when a frame throws", () => {
    openGame();
    const listening = vi.spyOn(window, "addEventListener");
    const unlistening = vi.spyOn(window, "removeEventListener");
    tapStart();
    advance(600);
    expect(flight()).not.toBeNull();
    const fault = vi.spyOn(Element.prototype, "setAttribute").mockImplementationOnce(() => {
      throw new Error("a fault in the middle of a frame");
    });

    advance(16);

    expect(fault.mock.results[0]?.type).toBe("throw");
    expect(flight()).toBeNull();
    expect(frames.size).toBe(0);
    expect(leftovers()).toEqual([]);
    const resizeListeners = (spy: typeof listening) => spy.mock.calls.filter(([type]) => type === "resize").length;
    expect(resizeListeners(unlistening)).toBe(resizeListeners(listening));
    expect(document.querySelector(".seed__word .perch")).not.toBeNull();
    expect(answerBox()).not.toBeNull();
  });

  it("flies on when only the height changes, as when a phone's keyboard opens", () => {
    openGame();
    tapStart();
    advance(300);
    act(() => {
      vi.stubGlobal("innerHeight", innerHeight / 2);
      dispatchEvent(new Event("resize"));
    });
    expect(flight()).not.toBeNull();
  });

  it("finishes with the page complete and the bee standing on the word", () => {
    openGame();
    tapStart();
    advance(6000);
    expect(flight()).toBeNull();
    expect(frames.size).toBe(0);
    expect(leftovers()).toEqual([]);
    expect(document.querySelector(".seed__word .perch")).not.toBeNull();
  });
});
