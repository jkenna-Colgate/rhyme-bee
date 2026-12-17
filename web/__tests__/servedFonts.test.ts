/**
 * Which of a build's files the shared Rank pages are set in (#329). The pages are
 * written outside the bundle, so nothing but this keeps the names they use and
 * the files that ship the same.
 */

import { describe, expect, it } from "vitest";
import { pageFonts } from "../servedFonts.ts";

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
