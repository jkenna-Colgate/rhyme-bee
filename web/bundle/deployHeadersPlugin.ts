/**
 * Copies `web/_headers` to the root of the build, where Cloudflare's static
 * assets read it; Vite's one `publicDir` is already `../dist-data`.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

const HEADERS_FILE = resolve(repoRoot, "web/_headers");

export function deployHeadersPlugin(): Plugin {
  return {
    name: "rhyme-bee-deploy-headers",
    // Dev serves from memory and has no cache to get wrong.
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: readFileSync(HEADERS_FILE, "utf8"),
      });
    },
  };
}
