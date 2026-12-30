/**
 * Every binding here is declared in the committed `wrangler.jsonc`, which also says
 * why each limit is what it is: a dashboard binding is silently clobbered by a
 * deploy from a config that lacks it. The shapes are written out rather than taken
 * from `@cloudflare/workers-types`, whose `Request` and `Response` collide with
 * the DOM lib.
 */

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface AppealBucket {
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

/** Eventually consistent as well as counted per Cloudflare location, so a limit deters and does not meter. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: AssetsBinding;
  APPEAL_QUEUE: AppealBucket;
  APPEAL_LIMITER: RateLimiter;
  FEEDBACK_LIMITER: RateLimiter;
  SESSION_RECORD_LIMITER: RateLimiter;
  ISSUE_REPO: string;
  /**
   * A secret, set with `wrangler secret put GITHUB_ISSUE_TOKEN --name bramble-bee`.
   * Optional because that command uploads an empty string and reports success
   * when stdin is closed, so an empty token is a live state the route reports.
   */
  GITHUB_ISSUE_TOKEN?: string;
}
