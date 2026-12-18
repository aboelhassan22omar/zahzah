import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { normalizePhone } from '../lib/phone.js';
import { createProject } from './mutations.js';

/**
 * The first real brand (owner, 2026-12-09): the production database starts empty, so it is made
 * once on start. Only with DEMO_MODE=false, and only once: deleted from the dashboard, it stays deleted.
 * Its English name gives the slug dar-al-amira, which is the bot's brain file brain/dar-al-amira.md.
 * Price, phones and Page ids are left empty on purpose: the owner fills them in the dashboard. While the
 * price is empty it is made from the store's catalog (store/storeCatalog.ts).
 */
const MARKER = 'first-project-dar-al-amira';
const STORE_MARKER = 'dar-al-amira-store-v1';
const PHONES_MARKER = 'phones-normalized-v1';

/** The store's own palette (al-amira.aurexis.cc): plum, with gold as the second colour. Velvet #1c0418 has no field. */
export const DAR_AL_AMIRA = {
  storeUrl: 'https://al-amira.aurexis.cc',
  fbPageUrl: 'https://www.facebook.com/profile.php?id=100063897318369',
  /** The owner's alert phone (2026-12-13): store orders, hand-offs, deals and the Friday report. */
  alertPhone: '+201027106957',
  igProfileUrl: 'https://www.instagram.com/mohgabat511',
  tiktokHandle: '@_elmo7gabat_',
  tiktokProfileUrl: 'https://www.tiktok.com/@_elmo7gabat_',
  brandColor: '#4c0640',
  brandAccent: '#e7c48a',
  /** One order: a piece of 270 to 550 EGP, often two. The media buyer reads it. */
  avgDealValueEgp: 400,
} as const;

export async function ensureFirstProject(): Promise<void> {
  await normalizeStoredPhones();
  if (config.demoMode) return;
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [MARKER]);
  if (!done) {
    const [existing] = await query(`SELECT id FROM projects WHERE slug = 'dar-al-amira'`);
    if (!existing) {
      await createProject({
        name: 'Dar Al-Amira',
        nameAr: 'دار الأميرة للحجاب والنقاب',
        industry: 'حجاب ونقاب ولبس محجبات',
        brandColor: DAR_AL_AMIRA.brandColor,
        brandAccent: DAR_AL_AMIRA.brandAccent,
        brandStyle: 'deep',
        avgDealValueEgp: DAR_AL_AMIRA.avgDealValueEgp,
        storeUrl: DAR_AL_AMIRA.storeUrl,
        fbPageUrl: DAR_AL_AMIRA.fbPageUrl,
        igProfileUrl: DAR_AL_AMIRA.igProfileUrl,
        tiktokHandle: DAR_AL_AMIRA.tiktokHandle,
        tiktokProfileUrl: DAR_AL_AMIRA.tiktokProfileUrl,
      });
      console.log('[projects] created the first project: دار الأميرة للحجاب والنقاب');
    }
    await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [MARKER]);
  }
  await upgradeDarAlAmira();
  await setDarAlAmiraContacts();
}

/** v2 adds Instagram (@MOHGABAT511), v3 TikTok (@_elmo7gabat_); every step only fills what is still empty, so a rerun is safe. */
const CONTACTS_MARKER = 'dar-al-amira-contacts-v3';
const OLD_FB_PAGE_URL = 'https://www.facebook.com/share/1CPtoaaukm/';

/**
 * The owner's real Page link, Instagram and TikTok profiles and alert phone (2026-12-13), once. The link replaces only the old share
 * link or an empty one; each phone is set only where it is still empty: what the owner typed stays.
 */
async function setDarAlAmiraContacts(): Promise<void> {
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [CONTACTS_MARKER]);
  if (done) return;
  await query(
    `UPDATE projects SET
       fb_page_url = CASE WHEN fb_page_url IS NULL OR fb_page_url IN ('', $1) THEN $2 ELSE fb_page_url END,
       deal_alert_phone = COALESCE(NULLIF(deal_alert_phone, ''), $3),
       escalation_phone = COALESCE(NULLIF(escalation_phone, ''), $3),
       weekly_digest_phone = COALESCE(NULLIF(weekly_digest_phone, ''), $3),
       ig_profile_url = COALESCE(NULLIF(ig_profile_url, ''), $4),
       tiktok_handle = COALESCE(NULLIF(tiktok_handle, ''), $5),
       tiktok_profile_url = COALESCE(NULLIF(tiktok_profile_url, ''), $6)
     WHERE slug = 'dar-al-amira'`,
    [OLD_FB_PAGE_URL, DAR_AL_AMIRA.fbPageUrl, DAR_AL_AMIRA.alertPhone, DAR_AL_AMIRA.igProfileUrl, DAR_AL_AMIRA.tiktokHandle, DAR_AL_AMIRA.tiktokProfileUrl]
  );
  await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [CONTACTS_MARKER]);
}

/**
 * The row made before the store link (2026-12-09) gets the store defaults once. Only values that are
 * still empty or still the old default change: anything the owner set stays.
 */
async function upgradeDarAlAmira(): Promise<void> {
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [STORE_MARKER]);
  if (done) return;
  const [project] = await query(`SELECT id, brand_color, brand_accent FROM projects WHERE slug = 'dar-al-amira'`);
  if (project) {
    const recolor = String(project.brand_color).toLowerCase() === '#6b1e3a' || String(project.brand_accent ?? '').toLowerCase() === '#d9b77e';
    await query(
      `UPDATE projects SET
         store_url = COALESCE(NULLIF(store_url, ''), $2),
         fb_page_url = COALESCE(NULLIF(fb_page_url, ''), $3),
         brand_color = CASE WHEN lower(brand_color) = '#6b1e3a' THEN $4 ELSE brand_color END,
         brand_accent = CASE WHEN brand_accent IS NULL OR lower(brand_accent) = '#d9b77e' THEN $5 ELSE brand_accent END,
         avg_deal_value_egp = CASE WHEN avg_deal_value_egp = 1500 THEN $6 ELSE avg_deal_value_egp END
       WHERE id = $1`,
      [project.id, DAR_AL_AMIRA.storeUrl, DAR_AL_AMIRA.fbPageUrl, DAR_AL_AMIRA.brandColor, DAR_AL_AMIRA.brandAccent, DAR_AL_AMIRA.avgDealValueEgp]
    );
    // New colours: the waiting posts are drawn again (renderMissingAssets on start).
    if (recolor) await query(`UPDATE content_posts SET asset_url = NULL WHERE project_id = $1 AND status <> 'published'`, [project.id]);
  }
  await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [STORE_MARKER]);
}

/** Phones saved before 2026-12-11 may be 01xxxxxxxxx: stored as +201xxxxxxxxx from now on. Once. */
async function normalizeStoredPhones(): Promise<void> {
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [PHONES_MARKER]);
  if (done) return;
  const columns = ['whatsapp_number', 'deal_alert_phone', 'escalation_phone', 'weekly_digest_phone'] as const;
  for (const row of await query(`SELECT id, ${columns.join(', ')} FROM projects`)) {
    const changes = columns
      .map((column) => [column, row[column], normalizePhone(row[column])] as const)
      .filter(([, before, after]) => before && after && before !== after);
    if (!changes.length) continue;
    await query(
      `UPDATE projects SET ${changes.map(([column], i) => `${column} = $${i + 2}`).join(', ')} WHERE id = $1`,
      [row.id, ...changes.map(([, , after]) => after)]
    );
  }
  for (const owner of await query(`SELECT id, phone FROM owner_profile`)) {
    const phone = normalizePhone(owner.phone);
    if (owner.phone && phone && phone !== owner.phone) await query(`UPDATE owner_profile SET phone = $2 WHERE id = $1`, [owner.id, phone]);
  }
  await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [PHONES_MARKER]);
}
