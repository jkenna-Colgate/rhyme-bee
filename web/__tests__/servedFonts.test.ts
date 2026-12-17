/**
 * Which of a build's files the shared Rank pages are set in (#329). The pages are
 * written outside the bundle, so nothing but this keeps the names they use and
 * the files that ship the same.
 */

import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import { pageFonts, RASTER_FONT_FILES } from "../servedFonts.ts";

const TITLE = {
  fileName: "assets/caprasimo-latin-400-normal-Ab12.woff2",
  originalFileNames: ["fonts/caprasimo/caprasimo-latin-400-normal.woff2"],
};
const TEXT = {
  fileName: "assets/old-standard-tt-latin-400-normal-Cd34.woff2",
  originalFileNames: ["fonts/old-standard-tt/old-standard-tt-latin-400-normal.woff2"],
};
const SCRIPT = { fileName: "assets/index-Ef56.js" };

describe("pageFonts", () => {
  it("names each face at the address this build serves it from", () => {
    expect(pageFonts({ a: SCRIPT, b: TITLE, c: TEXT })).toEqual({
      title: "/assets/caprasimo-latin-400-normal-Ab12.woff2",
      text: "/assets/old-standard-tt-latin-400-normal-Cd34.woff2",
    });
  });

  it("stops the build when a face did not ship", () => {
    expect(() => pageFonts({ a: SCRIPT, b: TITLE })).toThrow(/old-standard-tt/);
  });
});

describe("RASTER_FONT_FILES", () => {
  it("gives the rasteriser Old Standard TT in bold as well as regular", () => {
    // Asked for a weight it does not hold, the rasteriser sets the other one
    // without a word, and both would leave the same amount of ink.
    const ink = (weight: number) => {
      const pixels = new Resvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="200">` +
          `<text x="10" y="150" font-family="Old Standard TT" font-weight="${weight}" font-size="100">Shakespeare</text></svg>`,
        { font: { fontFiles: RASTER_FONT_FILES, loadSystemFonts: false } },
      ).render().pixels;
      return pixels.filter((_, at) => at % 4 === 3).reduce((sum, alpha) => sum + alpha, 0);
    };

    expect(ink(700)).toBeGreaterThan(ink(400) * 1.2);
  });
});
