/**
 * The deployed Worker: serves the game's assets and answers the reporting
 * endpoints on the same origin, so there is no CORS. Cloudflare runs it only for
 * a request no asset matches, so a broken endpoint cannot break the game.
 */

import { FEEDBACK_PATH, APPEAL_PATH, SESSION_RECORD_PATH } from "../src/endpoints.ts";
import { SHARE_PATH_PREFIX, SHARE_PAGE_SUFFIX } from "../src/share/shareTargets.ts";
import { handleFeedback } from "./feedbackRoute.ts";
import { handleAppeal } from "./appealRoute.ts";
import { handleSessionRecord } from "./sessionRecordRoute.ts";
import type { Env } from "./env.ts";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === APPEAL_PATH) return handleAppeal(request, env);
    if (pathname === FEEDBACK_PATH) return handleFeedback(request, env);
    if (pathname === SESSION_RECORD_PATH) return handleSessionRecord(request, env);

    const response = await env.ASSETS.fetch(request);

    /**
     * A share page no build wrote, such as a renamed Rank's, lands on the front
     * page: a link in a message thread cannot be edited. Pages only, never the
     * badge, since scrapers cache what they get on URLs that never change. Not
     * `not_found_handling: "single-page-application"`, which would turn a
     * missing Rhyme Index into a JSON parse error on a page of HTML.
     */
    const isSharePage =
      pathname.startsWith(SHARE_PATH_PREFIX) && pathname.endsWith(SHARE_PAGE_SUFFIX);

    if (response.status === 404 && isSharePage) {
      return env.ASSETS.fetch(new Request(new URL("/", url)));
    }

    return response;
  },
};
