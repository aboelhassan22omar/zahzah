import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { createProject } from './mutations.js';

/**
 * The first real brand (owner, 2026-12-09): the production database starts empty, so it is made
 * once on start. Only with DEMO_MODE=false, and only once: deleted from the dashboard, it stays deleted.
 * Its English name gives the slug dar-al-amira, which is the bot's brain file brain/dar-al-amira.md.
 * Price, phones, pages and links are left empty on purpose: the owner fills them in the dashboard.
 */
const MARKER = 'first-project-dar-al-amira';

export async function ensureFirstProject(): Promise<void> {
  if (config.demoMode) return;
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [MARKER]);
  if (done) return;
  const [existing] = await query(`SELECT id FROM projects WHERE slug = 'dar-al-amira'`);
  if (!existing) {
    await createProject({
      name: 'Dar Al-Amira',
      nameAr: 'دار الأميرة للحجاب والنقاب',
      industry: 'حجاب ونقاب ولبس محجبات',
      brandColor: '#6b1e3a',
      brandAccent: '#d9b77e',
      brandStyle: 'deep',
    });
    console.log('[projects] created the first project: دار الأميرة للحجاب والنقاب');
  }
  await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [MARKER]);
}
