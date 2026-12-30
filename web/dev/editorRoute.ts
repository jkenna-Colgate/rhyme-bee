/**
 * A route never calls `next()`: falling through would hand a bad request the static shell's HTML
 * with a 200, a failure that reads as a success on a path that writes to `data/`.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { readCappedBody, sendJson } from "./editorTransport.ts";

export type EditorMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  _next?: () => void,
) => void;

export interface EditorRouteSpec {
  path: string;

  verbs: readonly [string, ...string[]];

  /** The 405 sentence, saying what the route is for. */
  refusal: string;

  /** In bytes. Held on a `GET` too, which carries no body: it bounds one that arrives anyway. */
  cap: number;

  handle: (req: IncomingMessage, res: ServerResponse, body: string) => Promise<void> | void;
}

export function editorMiddleware(spec: EditorRouteSpec): EditorMiddleware {
  return (req: IncomingMessage, res: ServerResponse, _next?: () => void): void => {
    const method = req.method ?? "GET";
    if (!spec.verbs.includes(method)) {
      res.setHeader("Allow", spec.verbs.join(", "));
      sendJson(res, 405, { error: spec.refusal });
      return;
    }

    void (async () => {
      try {
        const body = await readCappedBody(req, res, spec.cap);
        if (body === null) return;

        await spec.handle(req, res, body);
      } catch (error) {
        // A last resort for a route bug: without it the socket hangs. It relays nothing, because it
        // cannot know which route it serves, and some causes quote absolute paths.
        console.error(`[rhyme-bee] ${spec.path} threw past its own catches:`, error);
        if (!res.writableEnded) {
          sendJson(res, 500, {
            error:
              "That request could not be answered. The dev server's console has the reason.",
          });
        }
      }
    })();
  };
}

/**
 * Dev-only (ADR-0016): `apply: "serve"` keeps `configureServer` out of every production build. A
 * surviving editor route would be a write path from the public internet into `data/`.
 */
export function editorRoute(spec: EditorRouteSpec): Plugin {
  return {
    name: pluginName(spec.path),
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(spec.path, editorMiddleware(spec));
    },
  };
}

/** `/api/editor/day` becomes `rhyme-bee-editor-day`. */
function pluginName(path: string): string {
  return `rhyme-bee-${path.replace(/^\/api\//, "").replaceAll("/", "-")}`;
}
