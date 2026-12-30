/** Plain JavaScript, so that an agent editing before `npm ci` gets silence and not an error per edit. */

import module from "node:module";

try {
  module.enableCompileCache?.();
  const { tsImport } = await import("tsx/esm/api");
  await tsImport("./checkComments.ts", import.meta.url);
} catch {}
