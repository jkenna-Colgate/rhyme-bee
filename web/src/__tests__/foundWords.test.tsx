// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FoundWords } from "../FoundWords.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;

function render(answers: string[], bonus: string[] = []) {
  act(() =>
    root.render(
      <FoundWords
        answersHeading="Answers"
        answers={answers}
        bonus={bonus}
        pointsFor={(w) => w.length}
        empty="None yet."
      />,
    ),
  );
}

function shownIn(label: string): string[] {
  return [...container.querySelectorAll(`[aria-label="${label}"] .words__item span:first-child`)].map(
    (el) => el.textContent ?? "",
  );
}

const shownAnswers = () => shownIn("Answers you have found");
const shownBonus = () => shownIn("Bonus Words you have found");

function toggle(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(".words__sort")!;
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the found words", () => {
  it("starts alphabetical, in both lists", () => {
    render(["late", "eight", "abate"], ["skate", "aviate"]);
    expect(shownAnswers()).toEqual(["abate", "eight", "late"]);
    expect(shownBonus()).toEqual(["★ aviate", "★ skate"]);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
  });

  it("switches both lists to the order found with one toggle, and back again", () => {
    render(["late", "eight", "abate"], ["skate", "aviate"]);
    expect(container.querySelectorAll(".words__sort")).toHaveLength(1);
    act(() => toggle().click());
    expect(shownAnswers()).toEqual(["late", "eight", "abate"]);
    expect(shownBonus()).toEqual(["★ skate", "★ aviate"]);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    act(() => toggle().click());
    expect(shownAnswers()).toEqual(["abate", "eight", "late"]);
    expect(shownBonus()).toEqual(["★ aviate", "★ skate"]);
  });

  it("puts a word found while alphabetical in its place", () => {
    render(["late", "eight", "abate"], ["skate"]);
    render(["late", "eight", "abate", "crate"], ["skate", "aviate"]);
    expect(shownAnswers()).toEqual(["abate", "crate", "eight", "late"]);
    expect(shownBonus()).toEqual(["★ aviate", "★ skate"]);
  });

  it("offers the toggle when only Bonus Words have been found", () => {
    render([], ["skate", "aviate"]);
    expect(toggle()).not.toBeNull();
    act(() => toggle().click());
    expect(shownBonus()).toEqual(["★ skate", "★ aviate"]);
  });

  it("offers no toggle while there is nothing to sort", () => {
    render([]);
    expect(toggle()).toBeNull();
    expect(container.textContent).toContain("None yet.");
  });
});
