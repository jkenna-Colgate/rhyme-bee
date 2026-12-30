import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface Answered {
  status: number;
  headers: Record<string, string>;
  body: string;
  nexted: boolean;
}

export type RouteUnderTest = (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => void;

export interface CallOptions {
  method?: string;
  // `server.middlewares.use(PATH, fn)` strips the mounted prefix first, so this is
  // what survives that: `/`, with any query still attached.
  url?: string;
  body?: string;
  headers?: Record<string, string>;
}

export function callRoute(
  route: RouteUnderTest,
  options: CallOptions = {},
): Promise<Answered> {
  const body = options.body ?? "";
  const req = Readable.from(body.length > 0 ? [Buffer.from(body)] : []) as IncomingMessage;
  req.method = options.method ?? "GET";
  req.url = options.url ?? "/";
  req.headers = options.headers ?? {};

  const answered: Answered = { status: 0, headers: {}, body: "", nexted: false };
  let ended = false;
  let finish: () => void;
  const done = new Promise<void>((settle) => (finish = settle));
  const res = {
    set statusCode(value: number) {
      answered.status = value;
    },
    get statusCode() {
      return answered.status;
    },
    setHeader(name: string, value: string) {
      answered.headers[name] = value;
    },
    get writableEnded() {
      return ended;
    },
    end(payload?: string) {
      answered.body = payload ?? "";
      ended = true;
      finish();
    },
  } as unknown as ServerResponse;

  route(req, res, () => {
    answered.nexted = true;
    finish();
  });
  return done.then(() => answered);
}
