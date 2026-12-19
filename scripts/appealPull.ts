/**
 * The pure half of the Appeal pull: what counts as a credential, and which of
 * the bucket's objects are new to `data/supplement-candidates.jsonl`. Each object
 * body is already `serialiseCandidate` output, so appending bodies yields lines
 * `parseCandidates` reads unchanged.
 *
 * A record's identity is its object key, derived from the record itself
 * (`candidateKey`), so the queue says what has been pulled with no ledger to
 * drift. The queue is append-only, so a second pull appends nothing.
 */

import {
  candidateKey,
  parseCandidates,
  serialiseCandidate,
  type SupplementCandidate,
} from "../src/supplementCandidate.ts";

/** The bucket the Appealed words land in. */
export const APPEAL_BUCKET = "rhyme-bee-flags";

/**
 * A scoped, read-only R2 API token, not the account login: `wrangler login`'s
 * OAuth scopes include no R2 scope, and the Worker's binding exists only inside
 * the Worker.
 */
export interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

const REQUIRED = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;

/**
 * The account id and bucket are interpolated into the signed request URL, so a
 * `/`, `@` or `:` would point a credentialed request at another host. Checked so
 * a typo is a named error rather than `SignatureDoesNotMatch`. Not pinned to
 * Cloudflare's current id format.
 */
const URL_SAFE = /^[A-Za-z0-9-]+$/;

/**
 * `KEY=value` lines; blank lines, `#` comments and lines without `=` are skipped,
 * so a file half prose still reads. `export ` and quotes are tolerated so the
 * file can be `source`d.
 */
export function parseEnvFile(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;

    const eq = line.indexOf("=");
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eq + 1).trim();
    const quoted = value.length >= 2 && (value[0] === '"' || value[0] === "'");
    if (quoted && value[value.length - 1] === value[0]) value = value.slice(1, -1);

    settings[key] = value;
  }
  return settings;
}

/**
 * Refuses loudly, saying where to get each missing piece: a maintainer who cannot
 * tell "no credential" from "no Appeals today" reads an empty pull as good news.
 */
export function readCredentials(settings: Record<string, string | undefined>): R2Credentials {
  const value = (name: string): string => (settings[name] ?? "").trim();
  const missing = REQUIRED.filter((name) => value(name) === "");

  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}.\n\n` +
        "The pull reads the bucket with the scoped read-only R2 API token from\n" +
        "issue #114, Step 8 — the account login has no R2 scope and cannot do it.\n" +
        "All three values are on that token's page in the Cloudflare dashboard\n" +
        "(R2 -> API -> Manage API tokens): the account id, the Access Key ID and\n" +
        "the Secret Access Key.\n\n" +
        "Put them in `credentials.env` at the repository root, one per line:\n\n" +
        "    R2_ACCOUNT_ID=...\n" +
        "    R2_ACCESS_KEY_ID=...\n" +
        "    R2_SECRET_ACCESS_KEY=...\n\n" +
        "That file is git-ignored and must stay that way. Exported environment\n" +
        "variables of the same names work too, and win over the file.",
    );
  }

  const accountId = value("R2_ACCOUNT_ID");
  const bucket = value("R2_BUCKET") || APPEAL_BUCKET;

  for (const [name, setting] of [
    ["R2_ACCOUNT_ID", accountId],
    ["R2_BUCKET", bucket],
  ] as const) {
    if (!URL_SAFE.test(setting)) {
      throw new Error(
        `${name} is ${JSON.stringify(setting)}, which is not letters, digits and hyphens.\n` +
          "That value goes into the URL the pull signs and requests, so a stray\n" +
          "punctuation mark in it would address a different host entirely. Check it\n" +
          "against the token's page in the Cloudflare dashboard.",
      );
    }
  }

  return {
    accountId,
    accessKeyId: value("R2_ACCESS_KEY_ID"),
    secretAccessKey: value("R2_SECRET_ACCESS_KEY"),
    bucket,
  };
}

/** One object as it came out of the bucket. */
export interface AppealObject {
  /** The key it was listed under. */
  key: string;
  /** Its body: `serialiseCandidate` output, trailing newline and all. */
  body: string;
}

export interface PullSelection {
  /** The candidates new to the queue, in listing order, which is chronological. */
  added: SupplementCandidate[];
  /** Precisely what to append: JSON Lines the existing queue reader accepts. */
  append: string;
  /** Keys whose body held no readable candidate. */
  unreadable: string[];
  /** Keys no record in their own body derives: format drift between the two ends. */
  misfiled: string[];
}

/**
 * Objects already in `held`, and duplicates within one pull, are passed over. A
 * key its own body does not derive is reported but its record kept: if the two
 * ends drift, a pull would otherwise look exactly like a quiet day.
 */
export function selectNewCandidates(
  objects: readonly AppealObject[],
  held: ReadonlySet<string>,
): PullSelection {
  const added: SupplementCandidate[] = [];
  const unreadable: string[] = [];
  const misfiled: string[] = [];
  const seen = new Set(held);

  for (const object of objects) {
    const candidates = parseCandidates(object.body);
    if (candidates.length === 0) {
      unreadable.push(object.key);
      continue;
    }
    if (!candidates.some((candidate) => candidateKey(candidate) === object.key)) {
      misfiled.push(object.key);
    }

    for (const candidate of candidates) {
      const key = candidateKey(candidate);
      if (seen.has(key)) continue;
      seen.add(key);
      added.push(candidate);
    }
  }

  return {
    added,
    append: added.map(serialiseCandidate).join(""),
    unreadable,
    misfiled,
  };
}

/** Every record ever pulled is still in the append-only queue, so a key it derives is not fetched again. */
export function candidateKeysIn(queue: string): Set<string> {
  const keys = new Set<string>();
  for (const candidate of parseCandidates(queue)) keys.add(candidateKey(candidate));
  return keys;
}
