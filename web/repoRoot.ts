/**
 * The repository root, from this module's own location rather than
 * `process.cwd()`, which is wherever `npm run dev` happened to be run.
 */

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
