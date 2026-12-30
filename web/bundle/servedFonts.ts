import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

const FONTS_DIR = resolve(repoRoot, "web/fonts");

/** Root-relative URLs, for the shared Rank pages: written outside the bundle, they need the hashed file names. */
export interface PageFonts {
  title: string;
  text: string;
}

const PAGE_FONT_FILES: PageFonts = {
  title: "caprasimo-latin-400-normal.woff2",
  text: "old-standard-tt-latin-400-normal.woff2",
};

/**
 * The same faces as TrueType, for the pictures the build makes. The rasteriser
 * cannot read WOFF2 and skips a file silently, setting the words in the other face.
 */
export const RASTER_FONT_FILES = [
  resolve(FONTS_DIR, "caprasimo", "Caprasimo-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Regular.ttf"),
  resolve(FONTS_DIR, "old-standard-tt", "OldStandard-Bold.ttf"),
];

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

/** The OFL requires the licence of whoever serves the face. */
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
