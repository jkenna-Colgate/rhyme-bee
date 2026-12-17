/**
 * What the front page gives to anything that links to it or files it away: a
 * link preview, a browser tab and a phone's home screen (#331).
 *
 * This builds the real `index.html`, because the tags are worth nothing in any
 * other form. A missing picture or a relative address has no symptom on the site
 * itself. It shows up in somebody else's message thread, and stays there, since
 * previews are cached. How the pictures look is judged by opening them.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { build, type Rollup } from "vite";
import { beforeAll, describe, expect, it } from "vitest";
import { frontPagePlugin } from "../frontPagePlugin.ts";
import { RASTER_FONT_FILES } from "../servedFonts.ts";

const ORIGIN = "https://example.test";
const webDir = fileURLToPath(new URL("..", import.meta.url));

let files: Map<string, Buffer>;
let html: string;

beforeAll(async () => {
  const built = (await build({
    configFile: false,
    root: webDir,
    publicDir: false,
    logLevel: "silent",
    plugins: [frontPagePlugin(ORIGIN)],
    build: { write: false, rollupOptions: { input: resolve(webDir, "index.html") } },
  })) as Rollup.RollupOutput;
  files = new Map(
    built.output.map((file) => [
      `/${file.fileName}`,
      Buffer.from(file.type === "asset" ? file.source : file.code),
    ]),
  );
  html = files.get("/index.html")!.toString("utf8");
}, 60_000);

/** The content of one meta tag, by whichever attribute names it. */
function meta(name: string): string | undefined {
  return new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(html)?.[1];
}

/** The file a `<link>` of this kind points at. */
function linked(rel: string): string | undefined {
  return new RegExp(`<link rel="${rel}"[^>]* href="([^"]*)"`).exec(html)?.[1];
}

/** Width and height as a PNG header states them. */
function pngSize(png: Buffer): [number, number] {
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

/** How solid each pixel of a picture is, from 0 for see-through to 255. */
function alphas(png: Buffer): number[] {
  const [width, height] = pngSize(png);
  const picture =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<image width="${width}" height="${height}" href="data:image/png;base64,${png.toString("base64")}"/></svg>`;
  return [...new Resvg(picture).render().pixels].filter((_, at) => at % 4 === 3);
}

describe("the front page's link preview", () => {
  it("names the page and the picture by absolute address", () => {
    expect(meta("og:url")).toBe("https://example.test/");
    expect(meta("og:image")).toMatch(/^https:\/\/example\.test\/[^/]+\.png$/);
  });

  it("points at a picture that ships, at the size a link card crops to", () => {
    const picture = files.get(new URL(meta("og:image")!).pathname);

    expect(pngSize(picture!)).toEqual([1200, 630]);
    expect(meta("twitter:card")).toBe("summary_large_image");
  });

  it("is set in faces the rasteriser can read", () => {
    // It skips a missing file or a WOFF2 without a word, and sets the title in
    // the other face. These four bytes open every TrueType file.
    for (const file of RASTER_FONT_FILES) {
      expect(readFileSync(file).readUInt32BE(0)).toBe(0x00010000);
    }
  });

  it("is titled with the game's name and says what the picture says", () => {
    expect(meta("og:title")).toBe("Rhyming Bee");
    expect(meta("og:image:alt")).toContain("How many rhymes can you find for one word?");
  });
});

describe("the icons", () => {
  it("answers a browser's own request for /favicon.ico, at tab sizes", () => {
    expect(linked("icon")).toBe("/favicon.ico");
    const ico = files.get("/favicon.ico")!;

    // The ICO directory: its type, a count, then sixteen bytes per picture.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
      const entry = 6 + 16 * i;
      const start = ico.readUInt32LE(entry + 12);
      const picture = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
      expect(pngSize(picture)).toEqual([ico[entry], ico[entry + 1]]);
      return ico[entry];
    });
    expect(sizes).toEqual(expect.arrayContaining([16, 32]));
  });

  it("gives a phone's home screen a picture with nothing see-through, which iOS would fill in with black", () => {
    const icon = files.get(linked("apple-touch-icon")!)!;

    expect(pngSize(icon)).toEqual([180, 180]);
    expect(alphas(icon).every((alpha) => alpha === 255)).toBe(true);
  });
});

describe("the caching of the pictures", () => {
  it("lets every one of them change, since their names do not", () => {
    const headers = readFileSync(resolve(webDir, "_headers"), "utf8").replace(/\r/g, "");

    for (const path of [
      new URL(meta("og:image")!).pathname,
      linked("icon")!,
      linked("apple-touch-icon")!,
    ]) {
      expect(headers).toContain(`\n${path}\n  Cache-Control: public, max-age=0, must-revalidate\n`);
    }
  });
});
