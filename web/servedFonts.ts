/**
 * The two faces the game is set in, as a build ships them (#329): Caprasimo for
 * the wordmark and Old Standard TT for everything else, vendored under `fonts/`
 * so that no page asks an outside host for a font.
 *
 * Two things in a build need to know about them besides the stylesheet. The
 * shared Rank pages are written outside the bundle and have to name the hashed
 * files it holds, and each face's licence has to be published with it.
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
 * The same two faces as TrueType files, for the pictures the build makes (#331, #334).
 * The rasteriser cannot read WOFF2. It says nothing when it skips a file, and
 * sets the words in the other face, so a test checks that both can be read.
 * These are never served.
 */
export const RASTER_FONT_FILES = [
  resolve(FONTS_DIR, "caprasimo", "Caprasimo-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Bold.ttf"),
];

/** What `pageFonts` reads off a build's output: a file, and what it was made from. */
export type BundledFile = { fileName: string; originalFileNames?: readonly string[] };

/**
 * Where this build put the page fonts.
 *
 * A face the bundle does not hold stops the build. A page naming a font that is
 * not there would fall back to a system serif, with no other symptom anywhere.
 */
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
