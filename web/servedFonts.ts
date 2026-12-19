/**
 * The two faces the game is set in, vendored under `fonts/` so no page asks an
 * outside host for a font. The shared Rank pages, written outside the bundle,
 * need the hashed file names, and each face's licence ships with it.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const FONTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "fonts");

/** The root-relative URL of each face a page outside the bundle sets its text in. */
export interface PageFonts {
  title: string;
  text: string;
}

const PAGE_FONT_FILES: PageFonts = {
  title: "caprasimo-latin-400-normal.woff2",
  text: "old-standard-tt-latin-400-normal.woff2",
};

/**
 * The same faces as TrueType, for the pictures the build makes; never served.
 * The rasteriser cannot read WOFF2 and skips a file silently, setting the words
 * in the other face, so a test checks that both can be read.
 */
export const RASTER_FONT_FILES = [
  resolve(FONTS_DIR, "caprasimo", "Caprasimo-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Bold.ttf"),
];

/** What `pageFonts` reads off a build's output: a file, and what it was made from. */
export type BundledFile = { fileName: string; originalFileNames?: readonly string[] };

/** A missing face stops the build: a page would otherwise fall back to a system serif silently. */
export function pageFonts(bundle: Readonly<Record<string, BundledFile>>): PageFonts {
  const url = (source: string) => {
    const file = Object.values(bundle).find((output) =>
      output.originalFileNames?.some((name) => name.endsWith(`/${source}`)),
    );
    if (file === undefined) {
      throw new Error(`The build holds no ${source}, which the shared Rank pages are set in.`);
    }
    return `/${file.fileName}`;
  };
  return { title: url(PAGE_FONT_FILES.title), text: url(PAGE_FONT_FILES.text) };
}

/** Publish each face's licence, which the OFL requires of whoever serves the face. */
export function fontLicencePlugin(): Plugin {
  return {
    name: "rhyme-bee-font-licences",
    apply: "build",
    generateBundle() {
      for (const face of ["caprasimo", "old-standard-tt"]) {
        this.emitFile({
          type: "asset",
          fileName: `fonts/${face}/OFL.txt`,
          source: readFileSync(resolve(FONTS_DIR, face, "OFL.txt"), "utf8"),
        });
      }
    },
  };
}
