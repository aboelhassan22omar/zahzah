/**
 * One-time pass (owner, 2026-12-08: "everything 100% Arabic") over the demo rows: the seed and the old
 * post templates wrote titles, names, ads and summaries in English. Runs once per database, in demo
 * mode only, right after the seed; rows written later are Arabic at the source.
 * The rules and the dictionary are the dashboard's own (arabicDemo.ts, demoArabic.json).
 */
import type { Db } from '../db/pool.js';
import {
  arabizePost,
  arCampaignName,
  arInline,
  arName,
  arSummary,
  arText,
  arTitle,
} from './arabicDemo.js';
import dict from './demoArabic.json' with { type: 'json' };
import type { Platform } from './domain.js';

// v2: also the Arabic half of mixed lines and competitor names inside reports.
const MARKER = 'demo-arabic-v3';
const lookup = (table: Record<string, string>, text: string | null) =>
  text !== null && Object.hasOwn(table, text) ? table[text] : null;

/** Each changed column only; untouched rows are not written. */
async function update(db: Db, table: string, id: string, before: Record<string, unknown>, after: Record<string, unknown>) {
  const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  if (!changed.length) return;
  await db.query(
    `UPDATE ${table} SET ${changed.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [id, ...changed.map((k) => after[k])]
  );
}

/** Applies every *Ar field of a stored competitor profile through the inline dictionary. */
function arabizeProfile(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(arabizeProfile);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k.endsWith('Ar') ? (typeof v === 'string' ? arText(v) : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? arText(x) : x)) : v) : arabizeProfile(v),
    ])
  );
}

export async function arabizeDemoData(db: Db): Promise<void> {
  const done = await db.query('SELECT 1 FROM data_migrations WHERE id = $1', [MARKER]);
  if (done.rows.length) return;

  const { rows: projects } = await db.query('SELECT id, slug, name, name_ar, public_price_summary, auto_learned_best_hook, brand_voice_rules FROM projects');
  const projectOf = new Map(projects.map((p) => [p.id, { slug: p.slug, name: p.name, nameAr: p.name_ar ?? p.name }]));
  for (const p of projects) {
    await update(db, 'projects', p.id, p, {
      public_price_summary: p.public_price_summary && arInline(p.public_price_summary),
      auto_learned_best_hook: p.auto_learned_best_hook && arInline(p.auto_learned_best_hook),
      brand_voice_rules: p.brand_voice_rules && arInline(p.brand_voice_rules),
    });
  }

  const { rows: owners } = await db.query('SELECT id, full_name FROM owner_profile');
  for (const o of owners) await update(db, 'owner_profile', o.id, o, { full_name: lookup(dict.owner, o.full_name) ?? o.full_name });

  const { rows: posts } = await db.query(
    'SELECT id, project_id, platform, media_type, title, caption, hashtags, cta_text, visual_headline, visual_style, video_scenes FROM content_posts'
  );
  for (const r of posts) {
    const project = projectOf.get(r.project_id);
    if (!project) continue;
    const post = arabizePost(
      {
        title: r.title, caption: r.caption ?? '', hashtags: r.hashtags ?? [], ctaText: r.cta_text ?? '', mediaType: r.media_type,
        visualHeadline: r.visual_headline ?? undefined, visualStyle: r.visual_style ?? undefined, videoScenes: r.video_scenes ?? undefined,
        platform: r.platform as Platform,
      },
      project
    );
    // Its picture still shows the English text: drawn again after start (renderMissingAssets).
    if (post.title !== r.title || post.visualHeadline !== (r.visual_headline ?? undefined)) {
      await db.query(`UPDATE content_posts SET asset_url = NULL WHERE id = $1 AND status <> 'published'`, [r.id]);
    }
    await update(db, 'content_posts', r.id, r, {
      title: post.title, caption: post.caption, hashtags: post.hashtags, cta_text: post.ctaText,
      visual_headline: post.visualHeadline ?? r.visual_headline, visual_style: post.visualStyle ?? r.visual_style,
      video_scenes: post.videoScenes ?? r.video_scenes,
    });
  }

  const { rows: leads } = await db.query('SELECT id, customer_name, source_ad_name, last_message, ai_reply_summary, human_reason FROM whatsapp_leads');
  for (const l of leads) {
    await update(db, 'whatsapp_leads', l.id, l, {
      customer_name: arName(l.customer_name),
      source_ad_name: l.source_ad_name && arCampaignName(l.source_ad_name),
      last_message: lookup(dict.messages, l.last_message) ?? l.last_message,
      ai_reply_summary: l.ai_reply_summary && arSummary(l.ai_reply_summary),
      human_reason: l.human_reason && (lookup(dict.reasons, l.human_reason) ?? arInline(l.human_reason)),
    });
  }

  const { rows: ads } = await db.query('SELECT id, campaign_name, performance_notes FROM paid_ad_campaigns');
  for (const a of ads) {
    await update(db, 'paid_ad_campaigns', a.id, a, {
      campaign_name: arCampaignName(a.campaign_name),
      performance_notes: a.performance_notes && (lookup(dict.notes, a.performance_notes) ?? arInline(a.performance_notes)),
    });
  }

  const { rows: notes } = await db.query('SELECT id, title_ar, message_ar FROM notifications');
  for (const n of notes) {
    await update(db, 'notifications', n.id, n, { title_ar: n.title_ar && arText(n.title_ar), message_ar: n.message_ar && arText(n.message_ar) });
  }

  // Reports quote the leading competitor's video in English: rebuilt from its Arabic profile.
  const { rows: rivals } = await db.query(
    `SELECT DISTINCT ON (project_id) project_id, COALESCE(NULLIF(name_ar, ''), name) AS name,
            COALESCE(NULLIF(profile->'topViralVideo'->>'titleAr', ''), top_viral_video_title) AS title, top_viral_views
     FROM competitors ORDER BY project_id, top_viral_views DESC`
  );
  const rivalOf = new Map(rivals.map((c) => [c.project_id, `${c.name}: "${c.title}" (${Number(c.top_viral_views).toLocaleString('en-US')} مشاهدة).`]));
  const fixRival = (text: string | null, projectId: string) => {
    if (!text) return text;
    const rival = rivalOf.get(projectId);
    const swapped = rival ? text.replace(/((?:ال|لل)منافسين: )[^\n]*?\([\d,]+ views\)\.?/g, `$1${rival}`) : text;
    return arText(swapped);
  };
  const { rows: reports } = await db.query('SELECT id, project_id, summary_ar, voice_script_ar, top_video_title, auto_learned_hook FROM weekly_reports');
  for (const r of reports) {
    await update(db, 'weekly_reports', r.id, r, {
      summary_ar: fixRival(r.summary_ar, r.project_id),
      voice_script_ar: fixRival(r.voice_script_ar, r.project_id),
      top_video_title: r.top_video_title && arTitle(r.top_video_title),
      auto_learned_hook: r.auto_learned_hook && arInline(r.auto_learned_hook),
    });
  }

  const { rows: competitors } = await db.query('SELECT id, name_ar, profile FROM competitors');
  for (const c of competitors) {
    await update(db, 'competitors', c.id, c, { name_ar: c.name_ar && arText(c.name_ar), profile: arabizeProfile(c.profile) });
  }

  // The media buyer quotes ad names inside its sentences.
  const { rows: actions } = await db.query('SELECT id, title, reason FROM media_buyer_actions');
  for (const a of actions) await update(db, 'media_buyer_actions', a.id, a, { title: arText(a.title), reason: arText(a.reason) });

  await db.query('INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [MARKER]);
}
