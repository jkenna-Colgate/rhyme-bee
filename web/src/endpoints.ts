/**
 * The Editor's Pass records its disagreements here too, as Candidates in the same
 * queue, but no sentence an editor reads may say "Appeal": the editor's act is an
 * add, not a report on a rejected Submission.
 */
export const APPEAL_PATH = "/api/supplement-candidate";

export const FEEDBACK_PATH = "/api/feedback";

/** A dev build sends no Session Records, so no plugin answers this (ADR-0019). */
export const SESSION_RECORD_PATH = "/api/session-record";

// The `EDITOR_*` paths are dev-only, built on `web/dev/editorRoute.ts`.

export const EDITOR_DAY_PATH = "/api/editor/day";

export const EDITOR_TIER_PATH = "/api/editor/tier";

/** Takes no date: wordhood belongs to the word. */
export const EDITOR_DEMOTION_PATH = "/api/editor/demotion";

/** `POST` only, since the queue lives in the browser until Submit. */
export const EDITOR_ADD_PATH = "/api/editor/add";

/** Takes no date: most Candidates belong to no scheduled day. */
export const EDITOR_CANDIDATES_PATH = "/api/editor/candidates";

export const EDITOR_DECLINE_PATH = "/api/editor/decline";

/** A `POST` without a reading asks for a proposal, and one with a reading approves it. */
export const EDITOR_CORRECTION_PATH = "/api/editor/correction";

export const EDITOR_STATUS_PATH = "/api/editor/status";

/** `POST`, and still a read. */
export const EDITOR_EVIDENCE_PATH = "/api/editor/evidence";
