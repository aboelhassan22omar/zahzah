import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../config/env.js';

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

export function contentTypeFor(fileName: string): string | undefined {
  return CONTENT_TYPES[path.extname(fileName).toLowerCase()];
}

type ByteRange = { start: number; end: number };

/** Single ranges only. `undefined` = send everything, `null` = cannot be satisfied. */
function parseRange(header: string | undefined, size: number): ByteRange | null | undefined {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return undefined;
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size);
    return length > 0 ? { start: size - length, end: size - 1 } : null;
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size) return null;
  return end < start ? undefined : { start, end };
}

function fail(res: ServerResponse, status: number, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end();
}

/**
 * Serves `GET|HEAD /media/<file>` from the media directory. Returns false when the request
 * is not for /media/, so the caller can go on with its own routes.
 */
export async function serveMedia(req: IncomingMessage, res: ServerResponse, urlPath: string): Promise<boolean> {
  if (!urlPath.startsWith('/media/')) return false;
  const method = req.method?.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    fail(res, 405, { Allow: 'GET, HEAD' });
    return true;
  }

  let name: string;
  try {
    name = decodeURIComponent(urlPath.slice('/media/'.length));
  } catch {
    fail(res, 400);
    return true;
  }
  // Flat directory: a plain file name is the only thing that can be valid.
  const contentType = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? contentTypeFor(name) : undefined;
  if (!contentType) {
    fail(res, 404);
    return true;
  }

  let handle: fs.promises.FileHandle | undefined;
  try {
    const filePath = path.join(config.mediaOutputDir, name);
    // lstat first: a symlink must not lead out of the directory.
    if (!(await fs.promises.lstat(filePath)).isFile()) throw new Error('not a file');
    handle = await fs.promises.open(filePath, 'r');
    const { size, mtimeMs } = await handle.stat();

    const etag = `"${size.toString(16)}-${Math.round(mtimeMs).toString(16)}"`;
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      // Generated names are unique, so a file never changes after it was written.
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Last-Modified': new Date(mtimeMs).toUTCString(),
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    if (contentType === 'image/svg+xml') {
      headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
    }

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return true;
    }

    const ifRange = req.headers['if-range'];
    const range = !ifRange || ifRange === etag ? parseRange(req.headers.range, size) : undefined;
    if (range === null) {
      fail(res, 416, { 'Content-Range': `bytes */${size}` });
      return true;
    }
    const { start, end } = range ?? { start: 0, end: size - 1 };
    headers['Content-Length'] = String(Math.max(0, end - start + 1));
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (method === 'HEAD' || size === 0) {
      res.end();
      return true;
    }
    await pipeline(handle.createReadStream({ start, end, autoClose: false }), res);
  } catch {
    // Missing file, or the client went away mid-transfer.
    if (!res.headersSent) fail(res, 404);
    else res.destroy();
  } finally {
    await handle?.close().catch(() => undefined);
  }
  return true;
}
