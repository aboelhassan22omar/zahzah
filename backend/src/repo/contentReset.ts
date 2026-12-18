/**
 * One-time content reset (owner, 2026-12-12): everything Zahzah had prepared is deleted once on
 * production, so the 7-day queue is made again by the current code (studio pictures only, the price
 * shown but never said, one call to action).
 *
 * Deleted: every content post (past, published, scheduled and waiting: the content days, posts, reels
 * and stories), the media buyer's proposals tied to them (ON DELETE CASCADE), the dashboard
 * notifications about content days and regenerations, and the generated media files of those posts
 * (only files of the media folder named after a deleted post's picture or video).
 * Kept: projects and their settings, brand, store catalogue, WhatsApp conversations, leads and orders,
 * the Library (real photos and uploads), ads (their post link is cleared by ON DELETE SET NULL),
 * analytics, competitors, automation logs.
 *
 * Runs on start (server.ts) when DEMO_MODE=false, once: the marker row in data_migrations is written
 * in the same transaction as the deletes, so a second start (or a second container) does nothing.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { generateNextDay } from './contentEngine.js';

export const CONTENT_RESET_MARKER = 'content_reset_2026_12_12';
/** Owner, 2026-12-18: posts and videos are off, and every post made so far is deleted once more, the same way. */
export const CONTENT_REMOVED_MARKER = 'content_reset_2026_12_18';

/** A file the renderer made: <slug>-<13-digit ms>-<6 hex>, then -poster / -photo / -reel..., or the extension. */
const GENERATED = /^([a-z0-9_-]+-\d{13}-[0-9a-f]{6})(?=[-.])/i;

/** The stem shared by every file of one render, from a post's asset URL; undefined for anything else. */
export function renderStem(assetUrl: string | null | undefined): string | undefined {
  if (!assetUrl) return undefined;
  const name = decodeURIComponent(String(assetUrl).split(/[?#]/)[0].split('/').pop() ?? '');
  if (/^(lib|real)-/i.test(name)) return undefined;
  return GENERATED.exec(name)?.[1];
}

export interface ContentResetResult {
  ran: boolean;
  posts: number;
  notifications: number;
  files: string[];
}

export async function resetContentOnce(mediaDir = config.mediaOutputDir, marker = CONTENT_RESET_MARKER): Promise<ContentResetResult> {
  const deleted = await withTransaction(async (tx) => {
    // Claimed first: a second process waits on this row and then finds it taken.
    const claimed = await tx.query(
      `INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [marker]
    );
    if (!claimed.rows.length) return undefined;
    const posts = await tx.query(`DELETE FROM content_posts RETURNING asset_url`);
    const notes = await tx.query(`DELETE FROM notifications WHERE type IN ('buffer_ready', 'content_regenerated') RETURNING id`);
    return { assets: posts.rows.map((r) => r.asset_url as string | null), notifications: notes.rowCount ?? 0 };
  });
  if (!deleted) return { ran: false, posts: 0, notifications: 0, files: [] };

  // The files after the commit: a crash in between leaves files, never posts without their picture.
  const stems = new Set(deleted.assets.map(renderStem).filter((s): s is string => Boolean(s)));
  const files: string[] = [];
  if (stems.size) {
    const root = path.resolve(mediaDir);
    const names = await fs.readdir(root).catch(() => [] as string[]);
    for (const name of names) {
      const stem = GENERATED.exec(name)?.[1];
      if (!stem || !stems.has(stem) || /^(lib|real)-/i.test(name)) continue;
      const file = path.join(root, name);
      if (path.dirname(file) !== root) continue;
      await fs.rm(file, { force: true });
      files.push(name);
    }
  }
  console.log(
    `[content] one-time reset ${marker}: ${deleted.assets.length} posts, ${deleted.notifications} content notifications and ${files.length} media files deleted`
  );
  return { ran: true, posts: deleted.assets.length, notifications: deleted.notifications, files };
}

/** After the reset: today to today + 7 are made again right away, one day at a time, not at the next n8n run. */
export async function refillQueue(maxDays = 8): Promise<number> {
  const projects = await query(
    `SELECT id, slug FROM projects WHERE status = 'active' AND daily_posts_target + daily_videos_target > 0 ORDER BY created_at, id`
  );
  let days = 0;
  for (const project of projects) {
    for (let i = 0; i < maxDays; i += 1) {
      try {
        await generateNextDay(project.id);
        days += 1;
      } catch (err) {
        // 409: the week is full (or n8n is filling a day right now); anything else is logged.
        if ((err as { status?: number }).status !== 409) console.error(`[content] refill of ${project.slug}:`, (err as Error).message);
        break;
      }
    }
  }
  console.log(`[content] refill after the reset: ${days} days queued`);
  return days;
}
