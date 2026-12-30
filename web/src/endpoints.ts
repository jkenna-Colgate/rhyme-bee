/**
 * Every path the game's endpoints answer on, shared by caller and router so the
 * two cannot drift. The first three are deployed; the `EDITOR_*` paths are
 * dev-only, built on `web/dev/editorRoute.ts`.
 */

/**
 * Where a should-have-counted Appeal is sent (ADR-0013). The Editor's Pass also
 * records its disagreements here, as Candidates in the same queue, but no
 * sentence an editor reads may say "Appeal": the editor's act is an add, not a
 * report on a rejected Submission.
 */
export const APPEAL_PATH = "/api/supplement-candidate";

/** Where a general note is filed as an issue. A report, never a request for a verdict. */
export const FEEDBACK_PATH = "/api/feedback";

/** Where a Session Record is sent (ADR-0019). A dev build sends none, so no plugin answers it. */
export const SESSION_RECORD_PATH = "/api/session-record";

/** One scheduled day's readout: `GET`, `?date=YYYY-MM-DD`, tomorrow when unnamed. */
export const EDITOR_DAY_PATH = "/api/editor/day";

/** The Tier picker: `GET` for a day's state, `POST` to append to `data/tier-overrides.csv`. */
export const EDITOR_TIER_PATH = "/api/editor/tier";

/** Demotions: `GET` for `data/demotions.txt`, `POST` to append. No date: wordhood belongs to the word. */
export const EDITOR_DEMOTION_PATH = "/api/editor/demotion";

/** Submits queued adds: `POST` only, since the queue lives in the browser until Submit. */
export const EDITOR_ADD_PATH = "/api/editor/add";

/** The Candidate Queue: `GET`, naming nothing; most Candidates belong to no scheduled day. */
export const EDITOR_CANDIDATES_PATH = "/api/editor/candidates";

/** Declines a Candidate: `POST` only, appending to `data/declines.txt`. */
export const EDITOR_DECLINE_PATH = "/api/editor/decline";

/** Corrects a reading: `POST` only, a proposal without a reading and an approval with one. */
export const EDITOR_CORRECTION_PATH = "/api/editor/correction";

/** The pass's own state: `GET`, with no parameter of any kind. */
export const EDITOR_STATUS_PATH = "/api/editor/status";

/** What is true of a list of words against one Rhyme Key: `POST`, and still a read. */
export const EDITOR_EVIDENCE_PATH = "/api/editor/evidence";
