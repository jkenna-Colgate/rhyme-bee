/**
 * The dev-only feedback endpoint (`apply: "serve"`): files a note as a GitHub
 * issue through the `gh` CLI, titled by the `claude` CLI on the maintainer's
 * subscription. All user text goes through stdin and the args are static tokens,
 * which is what keeps `shell: true` (needed on Windows) safe. Deployed, the path
 * is `worker/feedbackRoute.ts`, which has no titler.
 */

import { spawn } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import {
  buildIssueBody,
  cleanGeneratedTitle,
  noteFromReport,
  resolveTitle,
} from "../src/feedback/feedbackIssue.ts";
import { FEEDBACK_PATH } from "../src/endpoints.ts";

const LABEL = "feedback";

/** Rejects on a non-zero exit with stderr, so the caller decides what to do. */
function run(command: string, args: string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
    });
    child.stdin.end(input);
  });
}

/** Titles the note with Haiku through the Claude Code CLI, the prompt on stdin. */
async function generateTitle(text: string): Promise<string> {
  const prompt = [
    "Write a concise GitHub issue title (max ~70 characters) summarising this",
    "play-testing feedback on a word game. No surrounding quotes, no trailing",
    "punctuation. Respond with ONLY the title.",
    "",
    "Feedback:",
    text,
  ].join("\n");
  return cleanGeneratedTitle(await run("claude", ["-p", "--model", "haiku"], prompt));
}

/** Ensure the `feedback` label exists so issue creation can apply it. Best
 *  effort: a 422 when it already exists (or being offline) is swallowed. */
async function ensureLabel(): Promise<void> {
  const body = JSON.stringify({
    name: LABEL,
    color: "BFD4F2",
    description: "Play-testing feedback jotted from the dev feedback button",
  });
  try {
    await run("gh", ["api", "repos/{owner}/{repo}/labels", "--method", "POST", "--input", "-"], body);
  } catch {
    // Already exists, or gh is unavailable: creation of the issue will report
    // any real problem when it runs.
  }
}

/** Create the issue via the GitHub API, everything on stdin as JSON. */
async function createIssue(title: string, body: string): Promise<{ number: number; url: string }> {
  const payload = JSON.stringify({ title, body, labels: [LABEL] });
  const out = await run(
    "gh",
    ["api", "repos/{owner}/{repo}/issues", "--method", "POST", "--input", "-"],
    payload,
  );
  const issue = JSON.parse(out) as { number: number; html_url: string };
  return { number: issue.number, url: issue.html_url };
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Malformed request body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

export function feedbackPlugin(): Plugin {
  return {
    name: "rhyme-bee-feedback",
    apply: "serve",
    configureServer(server) {
      // Started once at startup and awaited by the first submit, which would
      // otherwise race the label into existence.
      const labelReady = ensureLabel();
      server.middlewares.use(FEEDBACK_PATH, (req, res, next) => {
        if (req.method !== "POST") return next();
        void (async () => {
          try {
            // The deployed Worker's validation, so dev is no more forgiving than production.
            const report = noteFromReport(await readJson(req));
            if (!report.ok) {
              console.error(`[rhyme-bee] feedback refused: ${report.error}`);
              return sendJson(res, 400, { error: report.error });
            }

            const { text, context } = report.note;
            const title = await resolveTitle(text, () => generateTitle(text));
            await labelReady;
            const issue = await createIssue(title, buildIssueBody(text, context));
            sendJson(res, 201, issue);
          } catch (error) {
            // The panel shows its own copy rather than this reply, so the
            // terminal running `npm run dev` is the only place the reason shows.
            console.error("[rhyme-bee] feedback not filed:", error);
            sendJson(res, 500, {
              error: error instanceof Error ? error.message : "Failed to file feedback.",
            });
          }
        })();
      });
    },
  };
}
