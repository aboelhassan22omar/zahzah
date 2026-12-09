import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { arabizeDemoData } from '../repo/arabizeDemo.js';
import { getPool } from './pool.js';

/** backend/sql, reachable from both src/db (tsx) and dist/db (node). */
export const sqlDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../sql');

const MIGRATION_LOCK_KEY = 482_026;

/**
 * Applies the idempotent schema.sql on every start, then the one-time demo seed.
 * Demo rows are never added once DEMO_MODE=false.
 */
export async function migrate(): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    const files = config.demoMode ? ['schema.sql', 'seed.sql'] : ['schema.sql'];
    for (const file of files) {
      await client.query(await fs.readFile(path.join(sqlDir, file), 'utf8'));
    }
    // Demo rows in Arabic, once (owner, 2026-12-08). Real data is never touched: demo mode only.
    if (config.demoMode) await arabizeDemoData(client);
    // Brand kit (2026-12-08): pictures drawn before it had a random look; the waiting ones are drawn again, once.
    const rebranded = await client.query(`INSERT INTO data_migrations (id) VALUES ('brand-kit-v1') ON CONFLICT (id) DO NOTHING RETURNING id`);
    if (rebranded.rows.length) await client.query(`UPDATE content_posts SET asset_url = NULL WHERE status <> 'published'`);
    // A regeneration interrupted by a restart must not stay locked forever.
    await client.query(
      `UPDATE content_posts SET approval_status = 'pending_review' WHERE approval_status = 'regenerating'`
    );
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

/** Postgres may still be starting (docker compose, laptop wake-up): retry for about a minute. */
export async function migrateWithRetry(attempts = 12, delayMs = 5_000): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await migrate();
      return;
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      const retryable =
        ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', '57P03'].includes(code) ||
        /timeout/i.test((err as Error).message);
      if (!retryable || attempt >= attempts) throw err;
      console.warn(`[db] not reachable yet (attempt ${attempt}/${attempts}), retrying...`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
