// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnswerList } from "../AnswerList.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;

function render(words: string[]) {
  act(() =>
    root.render(
      <AnswerList heading="Answers" words={words} pointsFor={(w) => w.length} empty="None yet." />,
    ),
  );
}

function shown(): string[] {
  return [...container.querySelectorAll(".words__item span:first-child")].map((el) => el.textContent ?? "");
}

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

describe("the answer list", () => {
  it("starts in the order the Answers were found", () => {
    render(["late", "eight", "abate"]);
    expect(shown()).toEqual(["late", "eight", "abate"]);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
  });

  it("sorts alphabetically when toggled, and back again", () => {
    render(["late", "eight", "abate"]);
    act(() => toggle().click());
    expect(shown()).toEqual(["abate", "eight", "late"]);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    act(() => toggle().click());
    expect(shown()).toEqual(["late", "eight", "abate"]);
  });

  it("puts an Answer found in alphabetical mode in its place", () => {
    render(["late", "eight", "abate"]);
    act(() => toggle().click());
    render(["late", "eight", "abate", "crate"]);
    expect(shown()).toEqual(["abate", "crate", "eight", "late"]);
  });

  it("offers no toggle while there is nothing to sort", () => {
    render([]);
    expect(toggle()).toBeNull();
    expect(container.textContent).toContain("None yet.");
  });
});
