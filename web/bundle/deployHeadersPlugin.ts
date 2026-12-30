/** Cloudflare's static assets read `_headers` from the root of the build. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

const HEADERS_FILE = resolve(repoRoot, "web/_headers");

export function deployHeadersPlugin(): Plugin {
  return {
    name: "rhyme-bee-deploy-headers",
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
