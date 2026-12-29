import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAME_NAME } from "../brand.ts";

function title(page: string): string {
  const html = readFileSync(new URL(`../../${page}`, import.meta.url), "utf8");
  const match = /<title>([^<]*)<\/title>/.exec(html);
  const found = match?.[1];
  if (found === undefined) throw new Error(`${page} has no <title>`);
  return found;
}

describe("the wordmark", () => {
  it("is the gerund compound, like every other -bee", () => {
    expect(GAME_NAME).toBe("Rhyming Bee");
  });

  it("is the player's tab title", () => {
    expect(title("index.html")).toBe(GAME_NAME);
  });

  it("names the Editor's Pass tab too", () => {
    expect(title("editor.html")).toBe(`Editor's Pass — ${GAME_NAME}`);
  });
});
