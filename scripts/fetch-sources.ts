/**
 * Download the index sources from the private mirror into `data/`.
 *
 *   npm run sources:fetch                          # the sources the build reads
 *   npm run sources:fetch -- wiktionary.tsv        # only the files named
 *   npm run sources:fetch -- --with-wiktionary     # the build's sources and the Batch's extract
 *
 * Run by a fresh clone, and bare by CI, before `npm run build:index`. Refuses and
 * writes nothing if any file fails its checksum. Reads with the scoped read-only
 * R2 token (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) from the
 * environment or the gitignored `credentials.env`, and never prompts.
 *
 * Prints file names and nothing else about the files: the prevalence norms are
 * licensed for academic use, and a CI log is public.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnvFile, readCredentials } from "./appealPull.ts";
import { getObjectBytes } from "./r2Bucket.ts";
import { CHECKSUM_FILE, fetchedFiles, fetchSources, type SourceFault } from "./sourceMirror.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = resolve(root, "data");
const credentialsPath = resolve(root, "credentials.env");

const settings: Record<string, string | undefined> = {
  ...parseEnvFile(existsSync(credentialsPath) ? readFileSync(credentialsPath, "utf8") : ""),
  ...process.env,
};

const PROBLEM: Record<SourceFault["problem"], string> = {
  missing: "is missing",
  mismatch: "in the mirror does not match its committed checksum",
  unpinned: `has no line in data/${CHECKSUM_FILE}`,
};

async function main(): Promise<void> {
  const files = fetchedFiles(process.argv.slice(2));
  const credentials = readCredentials(settings);
  console.log(`Fetching ${files.join(", ")} from ${credentials.bucket}…`);

  const result = await fetchSources(dataDir, async (key) => {
    try {
      return await getObjectBytes(credentials, key);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("NoSuchKey")) throw error;
      throw new Error(
        `${error.message}\nThe mirror has no ${key}. Nothing was written to data/. It is put ` +
          "there by `npm run sources:upload`, from the machine that holds the source.",
      );
    }
  }, files);

  if (result.faults.length > 0) {
    throw new Error(
      "Refusing: nothing was written to data/.\n" +
        result.faults.map((fault) => `  ${fault.file} ${PROBLEM[fault.problem]}.`).join("\n") +
        "\n\nThe mirror and the committed checksums disagree. Whoever changed the source\n" +
        "should run `npm run sources:upload -- <file>` from the machine holding the\n" +
        "right bytes, and commit the checksum it rewrites.",
    );
  }

  for (const file of result.kept) console.log(`  ${file}: already matches, kept.`);
  for (const file of result.fetched) console.log(`  ${file}: fetched and verified.`);
}

try {
  await main();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
