/**
 * The reply bot's "brain": one Markdown file per project (brain/<slug>.md), written by the owner.
 * Read on every message (cached until the file changes), so an edit works from the next reply.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';

const MAX_CHARS = 24_000;
const cache = new Map<string, { mtimeMs: number; text: string }>();

export function brainFor(slug: string | undefined | null): string {
  const safe = String(slug ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!safe) return '';
  const file = path.join(config.brainDir, `${safe}.md`);
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.text;
    const text = fs.readFileSync(file, 'utf8').slice(0, MAX_CHARS);
    cache.set(file, { mtimeMs, text });
    return text;
  } catch {
    return '';
  }
}
