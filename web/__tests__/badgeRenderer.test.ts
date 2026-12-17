/**
 * The Rank badge, judged where a test can judge it: its size, that the name
 * stays inside the flower's centre, and the ways a badge could ship empty or in
 * the wrong colours without anybody seeing it. How it looks is judged by eye.
 */

import { Resvg } from "@resvg/resvg-js";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderBadge } from "../badgeRenderer.tsx";
import { SKY, YOLK } from "../src/palette.ts";

/** Width and height as a PNG header states them, big-endian after the IHDR. */
function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** A decoded picture, read one pixel at a time as `#rrggbb`. */
function decode(png: Buffer) {
  const { width, height } = pngSize(png);
  const pixels = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<image width="${width}" height="${height}" href="data:image/png;base64,${png.toString("base64")}"/></svg>`,
  ).render().pixels;
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return {
    width,
    height,
    at(x: number, y: number): string {
      const i = 4 * (y * width + x);
      return `#${hex(pixels[i]!)}${hex(pixels[i + 1]!)}${hex(pixels[i + 2]!)}`;
    },
  };
}

/** Where the flower's centre is drawn, and the radius of the thin rule inside its rim. */
const CENTRE = { x: 592, y: 328, rule: 195 };

/** How far from the centre each pixel of the name lies, and how big the name is. */
function nameInk(label: string) {
  const badge = decode(renderBadge(label));
  const distances: number[] = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (let y = CENTRE.y - CENTRE.rule; y <= CENTRE.y + CENTRE.rule; y++) {
    for (let x = CENTRE.x - CENTRE.rule; x <= CENTRE.x + CENTRE.rule; x++) {
      const distance = Math.hypot(x - CENTRE.x, y - CENTRE.y);
      if (distance < CENTRE.rule - 5 && badge.at(x, y) !== YOLK) {
        distances.push(distance);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return { farthest: Math.max(...distances), height: bottom - top };
}

describe("renderBadge", () => {
  it("returns a PNG at the size a link card crops to", () => {
    const png = renderBadge("Shakespeare");

    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(pngSize(png)).toEqual({ width: 1200, height: 630 });
  });

  it("is the shared page's panel colour to every edge, so the page shows it uncut", () => {
    const badge = decode(renderBadge("Bard"));
    const edge: string[] = [];
    for (let x = 0; x < badge.width; x++) edge.push(badge.at(x, 0), badge.at(x, badge.height - 1));
    for (let y = 0; y < badge.height; y++) edge.push(badge.at(0, y), badge.at(badge.width - 1, y));

    expect(new Set(edge)).toEqual(new Set([SKY]));
  });

  it("fits the longest Rank names inside the centre, well clear of its rule", () => {
    for (const label of ["Shakespeare", "Silver Tongue", "Troubadour"]) {
      const ink = nameInk(label);
      expect(ink.farthest, label).toBeLessThan(CENTRE.rule - 12);
      expect(ink.farthest, label).toBeGreaterThan(CENTRE.rule - 40);
    }
  });

  it("sets the shortest Rank name larger, and stops short of filling the centre with it", () => {
    const bard = nameInk("Bard");

    expect(bard.height).toBeGreaterThan(nameInk("Shakespeare").height * 1.3);
    expect(bard.farthest).toBeLessThan(CENTRE.rule - 40);
    expect(nameInk("I").height).toBeLessThan(bard.height * 1.1);
  });

  it("draws the game's one bee, so a change to it reaches every badge", async () => {
    vi.resetModules();
    vi.doMock("../src/bee/Bee.tsx", () => ({
      BeeDrawing: () => createElement("rect", { x: -40, y: -40, width: 40, height: 40, fill: "#ff0000" }),
    }));
    const { renderBadge: withStandIn } = await import("../badgeRenderer.tsx");
    vi.doUnmock("../src/bee/Bee.tsx");

    const badge = decode(withStandIn("Bard"));
    const seen = new Set<string>();
    for (let y = 0; y < badge.height; y += 2) {
      for (let x = 0; x < badge.width; x += 2) seen.add(badge.at(x, y));
    }
    expect(seen).toContain("#ff0000");
  });

  it("refuses a Rank that would leave the badge with no name on it", () => {
    expect(() => renderBadge("")).toThrow(/no name/);
    expect(() => renderBadge("   ")).toThrow(/no name/);
  });

  it("still sets a Rank the face has no glyphs for, rather than refusing", () => {
    // Tofu is a badge somebody can look at and fix; a blank one is not, and
    // only the second is worth failing a build over.
    expect(pngSize(renderBadge("段"))).toEqual({ width: 1200, height: 630 });
  });
});
