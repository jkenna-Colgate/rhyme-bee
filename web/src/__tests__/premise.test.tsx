/**
 * The game's premise, as a player reads it in the two places that give it (#330).
 *
 * The sentence is written out here rather than imported, so the test says what a
 * player reads and not merely that two surfaces read the same constant.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { DEFAULT_RANK_LADDER } from "../../../src/scoring.ts";
import { renderSharePage } from "../../sharePageRenderer.ts";
import { PuzzleView } from "../PuzzleView.tsx";
import { shareTargets } from "../share/shareTargets.ts";

const PREMISE_AS_READ =
  "You get one word. Find the words that rhyme with it. Go by sound, not spelling.";

afterEach(() => {
  vi.useRealTimers();
});

describe("the premise", () => {
  it("is on every shared Rank page", () => {
    for (const target of shareTargets(DEFAULT_RANK_LADDER, "https://example.test")) {
      expect(renderSharePage(target, { title: "/t", text: "/x" })).toContain(PREMISE_AS_READ);
    }
  });

  it("is on the start gate, the first thing a visit shows", () => {
    // Before the Schedule begins, so the visit opens on Free Play and does not
    // depend on which Seed Words the fixture index happens to hold.
    vi.setSystemTime(new Date(2020, 0, 1));

    const html = renderToStaticMarkup(<PuzzleView index={makeTestIndex()} />);

    expect(html).toContain(PREMISE_AS_READ);
  });
});
