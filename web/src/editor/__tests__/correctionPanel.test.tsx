// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CorrectionPanel } from "../CorrectionView.tsx";
import { honestReading } from "../correction.ts";
import { useCorrector } from "../useCorrector.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const send = vi.fn<typeof fetch>();

let root: Root;

const CARDS = [
  { id: "cat-late", word: "cat", rhymeKey: "EY T" },
  { id: "cat-bee", word: "cat", rhymeKey: "IY" },
  { id: "dog-late", word: "dog", rhymeKey: "EY T" },
];

function Cards() {
  const corrector = useCorrector();
  return CARDS.map(({ id, word, rhymeKey }) => (
    <div key={id} id={id}>
      <CorrectionPanel word={word} rhymeKey={rhymeKey} current={[]} corrector={corrector} ask="Ask" />
    </div>
  ));
}

const failureOn = (card: string) =>
  document.querySelector(`#${card} .editor-write-failed`)?.textContent ?? null;

const press = (card: string, label: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>(`#${card} button`)]
      .find((button) => button.textContent === label)!
      .click(),
  );

async function openProposalOnCatLate() {
  send.mockResolvedValueOnce(Response.json(honestReading("cat", "EY T", ["K", "EY1", "T"])));
  await press("cat-late", "Ask");
}

beforeEach(() => {
  vi.stubGlobal("fetch", send);
  const container = document.createElement("main");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Cards />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  send.mockReset();
  vi.unstubAllGlobals();
});

it("shows a failed approval on the card it was pressed on, beside the open proposal, and on no other", async () => {
  await openProposalOnCatLate();

  send.mockResolvedValueOnce(Response.json({ error: "Malformed request body." }, { status: 400 }));
  await press("cat-late", "Replace the engine's reading");

  expect(failureOn("cat-late")).toBe("Malformed request body.");
  expect(document.querySelector("#cat-late .editor-correction-proposal")).not.toBeNull();
  expect(failureOn("cat-bee")).toBeNull();
  expect(failureOn("dog-late")).toBeNull();
});

const CHECK_THE_SUPPLEMENT =
  "The reading may have been written: check data/supplement.csv before approving again.";

it("says the reading may have been written when the connection is lost while approving", async () => {
  await openProposalOnCatLate();

  send.mockRejectedValueOnce(new Error("Failed to fetch"));
  await press("cat-late", "Replace the engine's reading");

  expect(failureOn("cat-late")).toContain(CHECK_THE_SUPPLEMENT);
  expect(failureOn("cat-late")).not.toMatch(/nothing was written/i);
});

it("says nothing was written when the connection is lost while asking for a reading", async () => {
  send.mockRejectedValueOnce(new Error("Failed to fetch"));
  await press("cat-late", "Ask");

  expect(failureOn("cat-late")).toContain("Nothing was written.");
});

it("says the reading may have been written when the route breaks partway through an approval", async () => {
  await openProposalOnCatLate();

  const broken = "Could not approve that correction: the index would not open.";
  send.mockResolvedValueOnce(Response.json({ error: broken }, { status: 500 }));
  await press("cat-late", "Replace the engine's reading");

  expect(failureOn("cat-late")).toBe(`${broken} ${CHECK_THE_SUPPLEMENT}`);
});
