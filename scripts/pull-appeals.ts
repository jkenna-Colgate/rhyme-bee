/**
 * Pull the Appealed words from R2 into `data/supplement-candidates.jsonl`.
 *
 *   npm run appeals:pull
 *
 * Run it as often as you like: a record's object key is derived from the record,
 * so a second run lists the bucket, fetches nothing and appends nothing. Reads
 * with the scoped read-only R2 token (see `appealPull.ts`), and never deletes
 * from the bucket.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CANDIDATE_KEY_PREFIX } from "../src/supplementCandidate.ts";
import {
  candidateKeysIn,
  parseEnvFile,
  readCredentials,
  selectNewCandidates,
  type AppealObject,
} from "./appealPull.ts";
import { getObject, listObjects } from "./r2Bucket.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = resolve(root, "data");
const queuePath = resolve(dataDir, "supplement-candidates.jsonl");
const credentialsPath = resolve(root, "credentials.env");

function readIfPresent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** Environment first, then the gitignored `credentials.env`, so the file never overrides a deliberate export. */
const settings: Record<string, string | undefined> = {
  ...parseEnvFile(readIfPresent(credentialsPath)),
  ...process.env,
};

async function main(): Promise<void> {
  const credentials = readCredentials(settings);

  console.log(`Listing ${CANDIDATE_KEY_PREFIX} in ${credentials.bucket}…`);
  const keys = await listObjects(credentials, CANDIDATE_KEY_PREFIX);

  if (keys.length === 0) {
    console.log("No Appealed words in the bucket. Nothing to pull.");
    return;
  }

  // The append-only queue holds every record ever pulled, so it alone says which objects to skip.
  const held = candidateKeysIn(readIfPresent(queuePath));
  const fresh = keys.filter((key) => !held.has(key));

  console.log(
    `${keys.length} Appealed word(s) in the bucket; ${fresh.length} not yet in the queue.`,
  );
  if (fresh.length === 0) {
    console.log("Everything in the bucket has been pulled already. Queue unchanged.");
    return;
  }

  const objects: AppealObject[] = [];
  for (const key of fresh) {
    objects.push({ key, body: await getObject(credentials, key) });
  }

  const selection = selectNewCandidates(objects, held);

  for (const key of selection.unreadable) {
    console.warn(`  ! ${key} holds no readable candidate — left in the bucket, not queued.`);
  }
  for (const key of selection.misfiled) {
    console.warn(
      `  ! ${key} is not the key its own record derives — the writing end and this\n` +
        "    one may have drifted apart. The record was queued anyway; check #119.",
    );
  }

  if (selection.added.length === 0) {
    console.log("Nothing new to append. Queue unchanged.");
    return;
  }

  mkdirSync(dataDir, { recursive: true });
  appendFileSync(queuePath, selection.append, "utf8");

  console.log(`\nAppended ${selection.added.length} candidate(s) to ${queuePath}:`);
  for (const candidate of selection.added) {
    console.log(`  ${candidate.word}   (against seed "${candidate.seedWord}", ${candidate.reason})`);
  }
  console.log("\nNext: start the dev server and judge these on the Editor's Pass's Candidate Queue.");
}

try {
  await main();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
