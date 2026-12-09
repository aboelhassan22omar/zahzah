/**
 * The project library (owner, 2026-12-09): photos and videos the owner uploads from the dashboard.
 *   product  real photos of the products; the bot sends them when a customer asks to see them.
 *   style    references for the look of the posts and videos.
 * Files sit next to the generated media (flat directory, served at /media/<file_name>), so
 * WhatsApp and Messenger can fetch them by their public URL.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { config } from '../config/env.js';
import { query, type Row } from '../db/pool.js';
import { HttpError } from '../routes/http.js';
import type { LibraryItem, LibraryKind } from './domain.js';

const KINDS: LibraryKind[] = ['product', 'style'];
const MB = 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * MB;
export const MAX_VIDEO_BYTES = 150 * MB;
/** Enough for a full catalogue; keeps one project from filling the disk. */
const MAX_ITEMS_PER_PROJECT = 400;

const FORMATS: Record<string, { ext: string; mediaType: 'image' | 'video'; magic: (head: Buffer) => boolean }> = {
  'image/jpeg': { ext: '.jpg', mediaType: 'image', magic: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff },
  'image/png': { ext: '.png', mediaType: 'image', magic: (h) => h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: '.webp', mediaType: 'image', magic: (h) => h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WEBP' },
  'video/mp4': { ext: '.mp4', mediaType: 'video', magic: (h) => h.toString('latin1', 4, 8) === 'ftyp' },
  'video/quicktime': { ext: '.mov', mediaType: 'video', magic: (h) => h.toString('latin1', 4, 8) === 'ftyp' || h.toString('latin1', 4, 8) === 'moov' },
};

const UNSUPPORTED = new HttpError(415, 'Upload a JPG, PNG or WebP photo, or an MP4 or MOV video.', {
  ar: 'ارفع صورة JPG أو PNG أو WebP، أو فيديو MP4 أو MOV.',
});

export function mapLibraryItem(r: Row): LibraryItem {
  return {
    id: r.id,
    projectId: r.project_id,
    kind: r.kind,
    mediaType: r.media_type,
    url: `/media/${r.file_name}`,
    label: r.label ?? '',
    note: r.note ?? null,
    sizeBytes: Number(r.size_bytes),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listLibrary(): Promise<LibraryItem[]> {
  return (await query('SELECT * FROM library_items ORDER BY created_at DESC, id LIMIT 3000')).map(mapLibraryItem);
}

function cleanText(value: string | null | undefined, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Streams one uploaded file (the raw request body) into the library.
 * The kind and label come in the query string, the type in Content-Type.
 */
export async function saveUpload(projectId: string, req: IncomingMessage): Promise<string> {
  const params = new URL(req.url ?? '/', 'http://local').searchParams;
  const kind = params.get('kind') as LibraryKind;
  if (!KINDS.includes(kind)) throw new HttpError(400, 'kind must be product or style.');
  const label = cleanText(params.get('label'), 120);
  const note = cleanText(params.get('note'), 600) || null;

  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  const format = FORMATS[contentType];
  if (!format) throw UNSUPPORTED;
  const limit = format.mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  const tooLarge = new HttpError(413, `The file is larger than ${limit / MB} MB.`, {
    ar: format.mediaType === 'video' ? 'الفيديو أكبر من 150 ميجا. قصّره أو صغّر جودته.' : 'الصورة أكبر من 15 ميجا.',
    headers: { Connection: 'close' },
  });
  if (Number(req.headers['content-length'] ?? 0) > limit) throw tooLarge;

  const [{ n }] = await query('SELECT COUNT(*)::int AS n FROM library_items WHERE project_id = $1', [projectId]);
  if (n >= MAX_ITEMS_PER_PROJECT) {
    throw new HttpError(409, 'The library of this project is full.', { ar: `المكتبة فيها ${MAX_ITEMS_PER_PROJECT} حاجة. امسح القديم الأول.` });
  }

  await fs.promises.mkdir(config.mediaOutputDir, { recursive: true });
  const fileName = `lib-${randomUUID()}${format.ext}`;
  const finalPath = path.join(config.mediaOutputDir, fileName);
  const tmpPath = `${finalPath}.part`;
  const size = await new Promise<number>((resolve, reject) => {
    const out = fs.createWriteStream(tmpPath, { flags: 'wx' });
    let total = 0;
    let head = Buffer.alloc(0);
    let failed = false;
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      req.unpipe(out);
      req.resume(); // read the rest so the client sees the answer
      out.destroy();
      fs.promises.rm(tmpPath, { force: true }).finally(() => reject(err));
    };
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
      if (total > limit) fail(tooLarge);
    });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (failed) return;
      if (total === 0) return fail(new HttpError(400, 'The file is empty.', { ar: 'الملف فاضي.' }));
      if (!format.magic(head)) return fail(UNSUPPORTED);
      resolve(total);
    });
    req.pipe(out);
  });
  await fs.promises.rename(tmpPath, finalPath);

  try {
    const [row] = await query(
      `INSERT INTO library_items (project_id, kind, media_type, file_name, label, note, size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [projectId, kind, format.mediaType, fileName, label, note, size]
    );
    return row.id;
  } catch (err) {
    await fs.promises.rm(finalPath, { force: true });
    throw err;
  }
}

export async function updateLibraryItem(id: string, patch: { label?: string; note?: string | null; kind?: LibraryKind }): Promise<void> {
  if (patch.kind !== undefined && !KINDS.includes(patch.kind)) throw new HttpError(400, 'kind must be product or style.');
  const [row] = await query(
    `UPDATE library_items
     SET label = COALESCE($2, label), note = CASE WHEN $3::boolean THEN $4 ELSE note END, kind = COALESCE($5, kind)
     WHERE id = $1 RETURNING id`,
    [
      id,
      patch.label === undefined ? null : cleanText(patch.label, 120),
      patch.note !== undefined,
      patch.note === undefined ? null : cleanText(patch.note, 600) || null,
      patch.kind ?? null,
    ]
  );
  if (!row) throw new HttpError(404, 'This file is no longer in the library.', { ar: 'الملف ده مبقاش في المكتبة.' });
}

export async function deleteLibraryItem(id: string): Promise<void> {
  const [row] = await query('DELETE FROM library_items WHERE id = $1 RETURNING file_name', [id]);
  if (!row) throw new HttpError(404, 'This file is no longer in the library.', { ar: 'الملف ده مبقاش في المكتبة.' });
  await fs.promises.rm(path.join(config.mediaOutputDir, row.file_name), { force: true });
}

/** Product photos the bot may send, newest first. */
export async function productPhotosFor(projectId: string): Promise<Array<{ id: string; label: string; fileName: string }>> {
  if (!projectId) return [];
  const rows = await query(
    `SELECT id, label, file_name FROM library_items
     WHERE project_id = $1 AND kind = 'product' AND media_type = 'image'
     ORDER BY created_at DESC LIMIT 60`,
    [projectId]
  );
  return rows.map((r) => ({ id: r.id, label: r.label ?? '', fileName: r.file_name }));
}

/** What the owner wrote about the style references: guidance for posts and videos. */
export async function styleNotesFor(projectId: string): Promise<string[]> {
  if (!projectId) return [];
  const rows = await query(
    `SELECT label, note FROM library_items
     WHERE project_id = $1 AND kind = 'style' AND (COALESCE(note, '') <> '' OR label <> '')
     ORDER BY created_at DESC LIMIT 12`,
    [projectId]
  );
  return rows.map((r) => [r.label, r.note].filter(Boolean).join(': ')).filter(Boolean);
}

/** The public address of a library file, for WhatsApp and Messenger. */
export function publicMediaUrl(fileName: string): string {
  return `${config.publicMediaBaseUrl}/media/${fileName}`;
}
