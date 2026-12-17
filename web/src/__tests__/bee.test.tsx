/**
 * One bee (#331). The drawing is judged by looking at it. What is checked here is
 * that both titles show that drawing, and that its colours are the game's. The
 * link preview and the icons are covered in `web/__tests__/frontPage.test.ts`.
 */

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_RANK_LADDER } from "../../../src/scoring.ts";
import { renderSharePage } from "../../sharePageRenderer.ts";
import { Bee } from "../bee/Bee.tsx";
import { Masthead } from "../Masthead.tsx";
import { INK, PAPER, SKY, YOLK } from "../palette.ts";
import { shareTargets } from "../share/shareTargets.ts";

const drawing = /<svg[^>]*>(.*)<\/svg>/s.exec(renderToStaticMarkup(<Bee />))![1]!;
const stylesheet = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

/** What is inside the page's `<h1>`. */
function title(html: string): string {
  return /<h1[^>]*>(.*?)<\/h1>/s.exec(html)![1]!;
}

describe("the bee beside the title", () => {
  const [target] = shareTargets(DEFAULT_RANK_LADDER, "https://example.test");
  const titles = {
    "the game": title(renderToStaticMarkup(<Masthead>Today</Masthead>)),
    "a shared Rank page": title(renderSharePage(target!, { title: "/t", text: "/x" })),
  };

  it.each(Object.entries(titles))("is the one drawing, in %s", (_, html) => {
    expect(html).toContain(drawing);
  });

  it.each(Object.entries(titles))("is not read out, in %s", (_, html) => {
    expect(html).toMatch(/<svg[^>]* aria-hidden="true"/);
    expect(html.replace(/<svg.*<\/svg>/s, "").trim()).toBe("Rhyming Bee");
  });

  it("is no longer an emoji in the stylesheet", () => {
    expect(stylesheet).not.toContain("🐝");
  });
});

describe("the colours a drawing uses", () => {
  it.each(Object.entries({ paper: PAPER, sky: SKY, ink: INK, yolk: YOLK }))(
    "has the stylesheet's %s",
    (name, value) => {
      expect(stylesheet).toContain(`--${name}: ${value};`);
    },
  );
});
