// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { appealReport } from "../../../src/appeal.ts";
import { APPEAL_PATH } from "../endpoints.ts";
import { PuzzleView } from "../PuzzleView.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("../speech.ts", () => ({ speak: vi.fn(), speechSupported: () => true }));

const index = makeTestIndex();
const send = vi.fn(async () => new Response(null, { status: 201 }));

let root: Root;

const appealButton = () => document.querySelector<HTMLButtonElement>(".feedback button");

function type(word: string) {
  act(() => {
    const input = document.querySelector<HTMLInputElement>(".entry__input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, word);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    document
      .querySelector<HTMLInputElement>(".entry__input")!
      .form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  // A day before the Schedule begins, so the game opens on a Puzzle the test index holds.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2000, 0, 1));
  localStorage.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
  vi.stubGlobal("fetch", send);
  const container = document.createElement("main");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<PuzzleView index={index} />));
  act(() => document.querySelector<HTMLButtonElement>(".start-gate__start")!.click());
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  send.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["a rejection", "bed"],
  ["a Bonus Word", "sate"],
])("sends the built report for %s when the button is pressed", async (_, word) => {
  const seed = index.pinSeed("ate");
  type(word);
  expect(send).not.toHaveBeenCalled();

  await act(async () => appealButton()!.click());

  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    APPEAL_PATH,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify(appealReport(seed, word, index.adjudicate(seed, word))),
    }),
  );
  expect(document.querySelector(".feedback")!.textContent).toContain("thanks, sent");
});

it("offers no button on an Answer", () => {
  type("late");

  expect(document.querySelector(".feedback")!.textContent).toContain("late, 4 points");
  expect(appealButton()).toBeNull();
});
