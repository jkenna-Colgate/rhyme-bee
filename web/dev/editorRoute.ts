/**
 * The socket handling every dev-only Editor's Pass route shares: the verb check,
 * the body cap, and an answer that is always JSON. Parsing, and each route's own
 * catches and the sentences they write, stay with the route.
 *
 * A route never calls `next()`: falling through would hand a bad request the
 * static shell's HTML with a 200, a failure that reads as a success on a path
 * that writes to `data/`.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { readCappedBody, sendJson } from "./editorTransport.ts";

/** `next` is optional because the tests drive the middleware directly. */
export type EditorMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  _next?: () => void,
) => void;

/** One editor route, as everything but its own work. */
export interface EditorRouteSpec {
  /** The path the plugin mounts on, from `web/src/endpoints.ts`. */
  path: string;

  /** In the order the `Allow` header lists them. */
  verbs: readonly [string, ...string[]];

  /** The 405 sentence, saying what the route is for. */
  refusal: string;

  /** Sized to what this route carries; see `web/dev/editorTransport.ts`. */
  cap: number;

  /** Reached only once the verb and the cap have both passed. */
  handle: (req: IncomingMessage, res: ServerResponse, body: string) => Promise<void> | void;
}

/**
 * Exposed so a test can drive a route without a dev server. The body is read
 * even on a `GET`, to enforce the cap on the live stream connect hands over.
 */
export function editorMiddleware(spec: EditorRouteSpec): EditorMiddleware {
  return (req: IncomingMessage, res: ServerResponse, _next?: () => void): void => {
    const method = req.method ?? "GET";
    if (!spec.verbs.includes(method)) {
      res.setHeader("Allow", spec.verbs.join(", "));
      sendJson(res, 405, { error: spec.refusal });
      return;
    }

    void (async () => {
      // Inside the `try` so that a throwing read still gets an answer; `null`
      // means the 413 is already sent.
      try {
        const body = await readCappedBody(req, res, spec.cap);
        if (body === null) return;

        await spec.handle(req, res, body);
      } catch (error) {
        // A last resort for a route bug that threw past the route's own
        // catches; without it the socket hangs. It must relay nothing: it cannot
        // know which route it serves, and status's uncaught `porcelain` read
        // lands here quoting absolute paths that route withholds.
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
 * Dev-only by construction (ADR-0016): `apply: "serve"` keeps `configureServer`
 * out of every production build, `vite.config.ts` never bundles `editor.html`,
 * and no Worker route answers these paths. A surviving editor route would be a
 * write path from the public internet into `data/`.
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

/** `/api/editor/day` becomes `rhyme-bee-editor-day`, so a stack trace names the path. */
function pluginName(path: string): string {
  return `rhyme-bee-${path.replace(/^\/api\//, "").replaceAll("/", "-")}`;
}
