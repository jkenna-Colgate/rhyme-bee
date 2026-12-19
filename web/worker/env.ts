/**
 * Every binding here is declared in the committed `wrangler.jsonc`: a dashboard
 * binding is silently clobbered by a deploy from a config that lacks it. No
 * access keys: a binding leaves no credential on the write path. The
 * shapes are written out rather than taken from `@cloudflare/workers-types`,
 * whose `Request` and `Response` collide with the DOM lib.
 */

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

/** The R2 bucket an Appealed word is written to, one object per Appeal. */
export interface AppealBucket {
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

/**
 * Counted per Cloudflare location and eventually consistent, so the real ceiling
 * is the configured budget times the locations an attacker reaches. The numbers
 * in `wrangler.jsonc` aim to make abuse pointless, not to meter it.
 */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** `assets.binding` in `wrangler.jsonc`. */
  ASSETS: AssetsBinding;
  /** The `rhyme-bee-flags` bucket. */
  APPEAL_QUEUE: AppealBucket;
  // Separate budgets: a junk Appeal costs an R2 object, a junk note a public issue
  // under the maintainer's token, and neither may starve the other.
  APPEAL_LIMITER: RateLimiter;
  FEEDBACK_LIMITER: RateLimiter;
  /** Its own budget, so a burst of records cannot use up a player's Appeals. */
  SESSION_RECORD_LIMITER: RateLimiter;
  /** `owner/repo` of the tracker, a plain `var` in `wrangler.jsonc`. */
  ISSUE_REPO: string;
  /**
   * A secret, set with `wrangler secret put GITHUB_ISSUE_TOKEN --name bramble-bee`.
   * Optional because that command uploads an empty string and reports success
   * when stdin is closed, so an empty token is a live state the route reports.
   */
  GITHUB_ISSUE_TOKEN?: string;
}
