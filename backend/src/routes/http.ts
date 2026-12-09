import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzip } from 'node:zlib';

export const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_DRAIN_BYTES = 10 * MAX_BODY_BYTES;

/** Below this size the gzip header and CPU cost more than they save. */
const GZIP_MIN_BYTES = 2048;

const ERROR_LABELS: Record<number, string> = {
  400: 'Validation error',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

/**
 * An error whose message is safe and useful to show to the owner.
 * `ar` is the same sentence in Egyptian Arabic (the dashboard is Arabic only); without it the
 * dashboard shows a general Arabic sentence for the status instead of the English one.
 */
export class HttpError extends Error {
  readonly headers: Record<string, string>;
  readonly messageAr?: string;

  constructor(
    readonly status: number,
    message: string,
    options: { ar?: string; headers?: Record<string, string> } = {}
  ) {
    super(message);
    this.headers = options.headers ?? {};
    this.messageAr = options.ar;
  }
}

export function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  headers: Record<string, string> = {}
): void {
  const json = Buffer.from(JSON.stringify(payload));
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Accept-Encoding',
    ...headers,
  };
  const send = (body: Buffer, encoding: Record<string, string> = {}) => {
    res.writeHead(status, { ...baseHeaders, ...encoding, 'Content-Length': body.length });
    res.end(body);
  };
  const acceptsGzip = /gzip/.test(String(res.req.headers['accept-encoding'] ?? ''));
  if (!acceptsGzip || json.length < GZIP_MIN_BYTES) {
    send(json);
    return;
  }
  gzip(json, (err, zipped) => (err ? send(json) : send(zipped, { 'Content-Encoding': 'gzip' })));
}

export function sendError(res: ServerResponse, err: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  // Media errors (bad image path, full render queue) say which answer they deserve.
  if (err instanceof Error && !(err instanceof HttpError)) {
    const { statusCode } = err as { statusCode?: unknown };
    if (statusCode === 400 || statusCode === 429) err = new HttpError(statusCode, err.message);
  }
  if (err instanceof HttpError) {
    const payload: Record<string, string> = { error: ERROR_LABELS[err.status] ?? 'Error', message: err.message };
    if (err.messageAr) payload.messageAr = err.messageAr;
    sendJson(res, err.status, payload, err.headers);
    return;
  }
  // Details (SQL, stack, provider responses) go to the log only.
  console.error('[server] unexpected error:', err);
  const code = (err as { code?: string } | null)?.code ?? '';
  if (['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', '57P01', '57P03', '53300'].includes(code)) {
    sendError(res, new HttpError(503, 'The database is not reachable right now. Try again in a moment.', {
      ar: 'قاعدة البيانات مش شغالة دلوقتي. جرّب تاني بعد شوية.',
    }));
    return;
  }
  sendError(res, new HttpError(500, 'Something went wrong on the server. The details are in the backend log.', {
    ar: 'حصلت مشكلة في السيرفر. جرّب تاني بعد شوية.',
  }));
}

export type JsonBody = Record<string, unknown>;

export async function readJsonBody(req: IncomingMessage): Promise<JsonBody> {
  // An oversized body is read to its end but not kept: answering while the client is still sending
  // resets the connection, and it would never see the 413. Past MAX_DRAIN_BYTES it is cut off anyway.
  const raw = await new Promise<string>((resolve, reject) => {
    const tooLarge = () => reject(new HttpError(413, 'Request body exceeds the 1 MB limit.', { ar: 'الكلام طويل جداً.', headers: { Connection: 'close' } }));
    let chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total <= MAX_BODY_BYTES) {
        chunks.push(chunk);
        return;
      }
      chunks = [];
      if (total > MAX_DRAIN_BYTES) {
        req.removeAllListeners('data');
        req.pause();
        tooLarge();
      }
    });
    req.on('end', () => (total > MAX_BODY_BYTES ? tooLarge() : resolve(Buffer.concat(chunks).toString('utf8').trim())));
    req.on('error', reject);
  });

  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON request body.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'JSON body must be an object.');
  }
  return parsed as JsonBody;
}

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  body: JsonBody;
}

/** Returns the JSON payload for a 200 response. */
export type RouteHandler = (ctx: RouteContext) => Promise<unknown>;

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Pattern such as /api/projects/:id/channels */
  path: string;
  handler: RouteHandler;
  /** The handler reads the request body itself (file uploads); no JSON parsing. */
  rawBody?: boolean;
}

export function matchRoute(
  routes: Route[],
  method: string,
  urlPath: string
): { route: Route; params: Record<string, string> } | 'method-mismatch' | null {
  const parts = urlPath.split('/');
  let pathExists = false;
  for (const route of routes) {
    const pattern = route.path.split('/');
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const matches = pattern.every((segment, i) => {
      if (!segment.startsWith(':')) return segment === parts[i];
      try {
        params[segment.slice(1)] = decodeURIComponent(parts[i]);
      } catch {
        return false;
      }
      return parts[i] !== '';
    });
    if (!matches) continue;
    if (route.method === method) return { route, params };
    pathExists = true;
  }
  return pathExists ? 'method-mismatch' : null;
}
