// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useWordWrite } from "../src/editor/DayReadoutView.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let latest: ReturnType<typeof useWordWrite>;

function Harness() {
  latest = useWordWrite();
  return null;
}

function deferred() {
  let settle!: () => void;
  const promise = new Promise<void>((resolve) => (settle = resolve));
  return { promise, settle };
}

beforeEach(() => {
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness />));
});

afterEach(() => act(() => root.unmount()));

describe("useWordWrite", () => {
  it("holds one word while its write is in flight and clears when it settles", async () => {
    const tier = deferred();
    act(() => latest.write("marx", () => tier.promise));
    expect(latest.writing).toBe("marx");

    await act(async () => tier.settle());
    expect(latest.writing).toBeNull();
  });

  it("refuses a second write, of either act, until the first settles", async () => {
    const tier = deferred();
    let demoted = false;
    act(() => latest.write("marx", () => tier.promise));
    act(() =>
      latest.write("heinz", async () => {
        demoted = true;
      }),
    );
    expect(demoted).toBe(false);
    expect(latest.writing).toBe("marx");

    await act(async () => tier.settle());
    await act(async () =>
      latest.write("heinz", async () => {
        demoted = true;
      }),
    );
    expect(demoted).toBe(true);
    expect(latest.writing).toBeNull();
  });
});
