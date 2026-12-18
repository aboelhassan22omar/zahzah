/**
 * Real videos of the products (owner, 2026-12-13): the owner's own footage of a model wearing the piece, cleaned
 * of every caption, logo and watermark and without sound. Like the real photos they are only for the bot (sent to
 * a customer inside the 24-hour window), never for posts, reels or ads.
 *
 * Where they live: backend/assets/brands/<project-slug>/real-videos/<product-slug>/<product-slug>-<n>.mp4
 * (unmatched/ holds footage whose product the owner has not named yet: never imported). On start every new file
 * is copied into the library (kind product, media type video, note real-video:<product-slug>) and served from
 * /media like the real photos, so the WhatsApp Cloud API and Messenger fetch it by its public address.
 * The folder is the source of truth: a file removed from it is removed from the library.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { BRANDS_DIR } from './realPhotos.js';

const VIDEO = /\.mp4$/i;
/** WhatsApp Cloud API refuses videos over 16 MB. */
export const MAX_REAL_VIDEO_BYTES = 16 * 1024 * 1024;
export const UNMATCHED = 'unmatched';
export const REAL_VIDEO_CAPTION = 'فيديو حقيقي للقطعة على الطبيعة 🎥';

export interface RealVideo {
  id: string;
  label: string;
  fileName: string;
  slug: string;
}

const importedName = (projectSlug: string, slug: string, file: string) =>
  `real-${projectSlug}-video-${slug}-${file.toLowerCase().replace(/[^a-z0-9.-]+/g, '-')}`;

/** The video files of a brand folder, per product (unmatched/ and oversized files left out). */
export function realVideoFiles(projectSlug: string): Array<{ slug: string; file: string; full: string }> {
  const root = path.join(BRANDS_DIR, projectSlug, 'real-videos');
  if (!fs.existsSync(root)) return [];
  const out: Array<{ slug: string; file: string; full: string }> = [];
  for (const slug of fs.readdirSync(root).sort()) {
    const dir = path.join(root, slug);
    if (slug === UNMATCHED || !fs.statSync(dir).isDirectory()) continue;
    for (const file of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, file);
      if (VIDEO.test(file) && fs.statSync(full).size <= MAX_REAL_VIDEO_BYTES) out.push({ slug, file, full });
    }
  }
  return out;
}

/** Copies new videos into the library (once per file) and removes those gone from the folder. */
export async function importRealVideos(): Promise<number> {
  let added = 0;
  const projects = await query(`SELECT id, slug FROM projects`).catch(() => []);
  for (const project of projects) {
    const files = realVideoFiles(project.slug);
    const root = path.join(BRANDS_DIR, project.slug, 'real-videos');
    if (!fs.existsSync(root)) continue;
    let names: Record<string, string> = {};
    try {
      names = JSON.parse(fs.readFileSync(path.join(BRANDS_DIR, project.slug, 'real-photos', 'products.json'), 'utf8'));
    } catch {
      /* the folder name is used */
    }
    await fs.promises.mkdir(config.mediaOutputDir, { recursive: true });
    const wanted = new Set(files.map((f) => importedName(project.slug, f.slug, f.file)));
    const rows = await query(
      `SELECT id, file_name FROM library_items WHERE project_id = $1 AND note LIKE 'real-video:%'`,
      [project.id]
    ).catch(() => []);
    for (const r of rows) {
      if (wanted.has(String(r.file_name))) continue;
      await query(`DELETE FROM library_items WHERE id = $1`, [r.id]);
      await fs.promises.rm(path.join(config.mediaOutputDir, String(r.file_name)), { force: true });
      console.log(`[library] removed real video ${r.file_name}: it is no longer in the real-videos folder`);
    }
    const have = new Set(rows.map((r) => String(r.file_name)));
    for (const f of files) {
      const fileName = importedName(project.slug, f.slug, f.file);
      const target = path.join(config.mediaOutputDir, fileName);
      const size = fs.statSync(f.full).size;
      // Each file joins the library once: a video the owner deletes from the library stays deleted.
      const marker = `real-video:${fileName}`;
      const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [marker]);
      if (have.has(fileName)) {
        // Re-copied when the media volume lost it or the owner replaced the file with a new cut.
        if (!fs.existsSync(target) || fs.statSync(target).size !== size) await fs.promises.copyFile(f.full, target);
        continue;
      }
      if (done) continue;
      await fs.promises.copyFile(f.full, target);
      const label = `${names[f.slug] ?? f.slug} - فيديو على الطبيعة`.slice(0, 120);
      await query(
        `INSERT INTO library_items (project_id, kind, media_type, file_name, label, note, size_bytes)
         VALUES ($1, 'product', 'video', $2, $3, $4, $5) ON CONFLICT (file_name) DO NOTHING`,
        [project.id, fileName, label, `real-video:${f.slug}`, size]
      );
      await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [marker]);
      added += 1;
    }
  }
  if (added) console.log(`[library] added ${added} real product videos`);
  return added;
}

/** The real videos of a project, per product (best first: the file order, -1 before -2). */
export async function realVideosFor(projectId: string): Promise<RealVideo[]> {
  if (!projectId) return [];
  const rows = await query(
    `SELECT id, label, note, file_name FROM library_items
     WHERE project_id = $1 AND kind = 'product' AND media_type = 'video' AND note LIKE 'real-video:%'
     ORDER BY file_name LIMIT 100`,
    [projectId]
  ).catch(() => []);
  return rows.map((r) => ({ id: r.id, label: String(r.label ?? ''), fileName: r.file_name, slug: String(r.note).slice('real-video:'.length) }));
}
