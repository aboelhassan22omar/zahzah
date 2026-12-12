import { query, withTransaction, type Db, type Row } from '../db/pool.js';
import { HttpError } from '../routes/http.js';
import { mapProject } from './bootstrap.js';
import type { AppNotification, LeadStatus, NewProjectInput, Project, WhatsAppLead } from './domain.js';

/** Column and table names below always come from this codebase, never from a request. */
type ColumnValues = Record<string, unknown>;

const definedOnly = (values: ColumnValues) => Object.entries(values).filter(([, value]) => value !== undefined);

async function insertRow(db: Db, table: string, values: ColumnValues): Promise<string> {
  const entries = definedOnly(values);
  const result = await db.query(
    `INSERT INTO ${table} (${entries.map(([column]) => column).join(', ')})
     VALUES (${entries.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    entries.map(([, value]) => value)
  );
  return result.rows[0].id;
}

async function updateRow(db: Db, table: string, id: string, values: ColumnValues): Promise<void> {
  const entries = definedOnly(values);
  if (entries.length === 0) return;
  await db.query(
    `UPDATE ${table} SET ${entries.map(([column], i) => `${column} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [id, ...entries.map(([, value]) => value)]
  );
}

const GONE_AR: Record<string, string> = {
  Project: 'المشروع ده مبقاش موجود.',
  Post: 'البوست ده مبقاش موجود.',
};

async function lockRow(db: Db, table: string, id: string, what: string): Promise<Row> {
  const result = await db.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
  if (!result.rows[0]) throw new HttpError(404, `${what} not found.`, { ar: GONE_AR[what] });
  return result.rows[0];
}

/** '' clears an optional column, undefined leaves it alone. */
const clearable = (value: string | undefined): string | null | undefined => (value === '' ? null : value);

// --- Owner -------------------------------------------------------------------

export async function updateOwnerProfile(patch: {
  fullName?: string;
  email?: string;
  phone?: string;
  preferredLocale?: string;
}): Promise<void> {
  await withTransaction(async (tx) => {
    const { rows } = await tx.query('SELECT id FROM owner_profile ORDER BY created_at LIMIT 1');
    await updateRow(tx, 'owner_profile', rows[0].id, {
      full_name: patch.fullName,
      email: patch.email,
      phone: clearable(patch.phone),
      preferred_locale: patch.preferredLocale,
      updated_at: new Date(),
    });
  });
}

// --- Projects ----------------------------------------------------------------

/** Accepts a UUID or a slug. */
export async function findProject(idOrSlug: string): Promise<Project> {
  const [row] = await query('SELECT * FROM projects WHERE id::text = lower($1) OR slug = lower($1)', [idOrSlug]);
  if (!row) throw new HttpError(404, 'Project not found.', { ar: 'المشروع ده مبقاش موجود.' });
  return mapProject(row);
}

export type ProjectFields = Partial<
  Omit<NewProjectInput, 'postingCadencePerDay'> &
    Pick<Project, 'fbPageUrl' | 'igProfileUrl' | 'tiktokProfileUrl' | 'brandAccent' | 'brandStyle' | 'salesFacts' | 'storeUrl'> & { postingCadencePerDay: number }
>;

function projectColumns(fields: ProjectFields): ColumnValues {
  return {
    name: fields.name,
    name_ar: clearable(fields.nameAr),
    industry: fields.industry,
    brand_color: fields.brandColor,
    brand_accent: fields.brandAccent,
    brand_style: fields.brandStyle,
    sales_facts: clearable(fields.salesFacts),
    whatsapp_number: clearable(fields.whatsappNumber),
    deal_alert_phone: clearable(fields.dealAlertPhone),
    escalation_phone: clearable(fields.escalationPhone),
    weekly_digest_phone: clearable(fields.weeklyDigestPhone),
    typing_delay_min_sec: fields.typingDelayMinSec,
    typing_delay_max_sec: fields.typingDelayMaxSec,
    daily_posts_target: fields.dailyPostsTarget,
    daily_videos_target: fields.dailyVideosTarget,
    avg_deal_value_egp: fields.avgDealValueEgp,
    public_price_summary: clearable(fields.publicPriceSummary),
    brand_voice_rules: clearable(fields.brandVoiceRules),
    auto_learned_best_hook: clearable(fields.autoLearnedBestHook),
    fb_page_id: clearable(fields.fbPageId),
    fb_page_url: clearable(fields.fbPageUrl),
    ig_account_id: clearable(fields.igAccountId),
    ig_profile_url: clearable(fields.igProfileUrl),
    tiktok_handle: clearable(fields.tiktokHandle),
    tiktok_profile_url: clearable(fields.tiktokProfileUrl),
    store_url: clearable(fields.storeUrl),
    posting_cadence_per_day: fields.postingCadencePerDay,
  };
}

export async function createProject(fields: ProjectFields & { name: string }): Promise<string> {
  const baseSlug =
    fields.name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'project';

  return withTransaction(async (tx) => {
    // Locking the single owner row also serialises slug picking.
    const owner = (await tx.query('SELECT id, phone FROM owner_profile ORDER BY created_at LIMIT 1 FOR UPDATE')).rows[0];
    const similar = await tx.query(`SELECT slug FROM projects WHERE slug = $1 OR slug LIKE $1 || '-%'`, [baseSlug]);
    const taken = new Set<string>(['all', ...similar.rows.map((r) => r.slug)]); // "all" is reserved by the next-day route
    let slug = baseSlug;
    for (let n = 2; taken.has(slug); n += 1) slug = `${baseSlug}-${n}`;

    const minDelay = fields.typingDelayMinSec ?? 4;
    return insertRow(tx, 'projects', {
      ...projectColumns({
        ...fields,
        industry: fields.industry || 'Food & Beverage',
        dealAlertPhone: fields.dealAlertPhone || fields.whatsappNumber,
        escalationPhone: fields.escalationPhone || owner.phone || undefined,
        weeklyDigestPhone: fields.weeklyDigestPhone || fields.dealAlertPhone || fields.whatsappNumber,
        typingDelayMinSec: minDelay,
        typingDelayMaxSec: Math.max(minDelay, fields.typingDelayMaxSec ?? 11),
      }),
      owner_id: owner.id,
      slug,
      country: 'EG',
    });
  });
}

/** Returns true when the brand kit changed: the waiting posts must then be drawn again. */
export async function updateProject(projectId: string, fields: ProjectFields): Promise<boolean> {
  return withTransaction(async (tx) => {
    const current = await lockRow(tx, 'projects', projectId, 'Project');
    const minDelay = fields.typingDelayMinSec ?? current.typing_delay_min_sec;
    await updateRow(tx, 'projects', projectId, {
      ...projectColumns(fields),
      typing_delay_max_sec: Math.max(minDelay, fields.typingDelayMaxSec ?? current.typing_delay_max_sec),
    });
    const changed = (field: string | undefined, column: string) => field !== undefined && field.toLowerCase() !== String(current[column] ?? '').toLowerCase();
    const rebrand = changed(fields.brandColor, 'brand_color') || changed(fields.brandAccent, 'brand_accent') || changed(fields.brandStyle, 'brand_style');
    if (rebrand) {
      await tx.query(`UPDATE content_posts SET asset_url = NULL WHERE project_id = $1 AND status <> 'published'`, [projectId]);
    }
    return rebrand;
  });
}

// --- Content posts -----------------------------------------------------------

export async function updatePostCopy(
  postId: string,
  patch: { title?: string; caption?: string; hashtags?: string[]; ctaText?: string }
): Promise<void> {
  await withTransaction(async (tx) => {
    const post = await lockRow(tx, 'content_posts', postId, 'Post');
    if (post.status === 'published') {
      throw new HttpError(409, 'This post is already published, so its text can no longer change here.', { ar: 'البوست ده نزل خلاص، مينفعش تغيّر كلامه من هنا.' });
    }
    if (post.approval_status === 'regenerating') {
      throw new HttpError(409, 'This post is being regenerated. Wait a moment and edit the new version.', { ar: 'البوست ده بيتعمل من جديد. استنى شوية وعدّل النسخة الجديدة.' });
    }
    await updateRow(tx, 'content_posts', postId, {
      title: patch.title,
      caption: patch.caption,
      hashtags: patch.hashtags,
      cta_text: patch.ctaText,
    });
  });
}

/** Returns true when the post still has no image or video. */
export async function approvePost(postId: string): Promise<boolean> {
  return withTransaction(async (tx) => {
    const post = await lockRow(tx, 'content_posts', postId, 'Post');
    if (post.status === 'published') return false;
    if (post.approval_status === 'regenerating') {
      throw new HttpError(409, 'This post is being regenerated. Review the new version first.', { ar: 'البوست ده بيتعمل من جديد. شوف النسخة الجديدة الأول.' });
    }
    await updateRow(tx, 'content_posts', postId, {
      approval_status: 'approved',
      status: post.status === 'scheduled' ? undefined : 'scheduled',
    });
    return !post.asset_url;
  });
}

// --- Campaigns, leads, notifications -----------------------------------------

export async function updateCampaignNotes(campaignId: string, notes: string): Promise<void> {
  const rows = await query(
    'UPDATE paid_ad_campaigns SET performance_notes = $2, updated_at = NOW() WHERE id = $1 RETURNING id',
    [campaignId, notes]
  );
  if (rows.length === 0) throw new HttpError(404, 'Campaign not found.', { ar: 'الإعلان ده مبقاش موجود.' });
}

export async function createLead(lead: Omit<WhatsAppLead, 'id' | 'createdAt'>): Promise<void> {
  await withTransaction(async (tx) => {
    await lockRow(tx, 'projects', lead.projectId, 'Project');
    if (lead.adCampaignId) {
      const campaign = await tx.query('SELECT 1 FROM paid_ad_campaigns WHERE id = $1 AND project_id = $2', [
        lead.adCampaignId,
        lead.projectId,
      ]);
      if (campaign.rows.length === 0) throw new HttpError(404, 'Campaign not found in this project.', { ar: 'الإعلان ده مش في المشروع ده.' });
    }
    await insertRow(tx, 'whatsapp_leads', {
      project_id: lead.projectId,
      ad_campaign_id: lead.adCampaignId,
      customer_name: lead.customerName,
      phone: lead.phone,
      source_ad_name: lead.sourceAdName,
      menu_selection: lead.menuSelection,
      last_message: lead.lastMessage,
      ai_reply_summary: lead.aiReplySummary,
      handled_by: lead.handledBy === 'claude_ai' ? 'claude_ai' : 'menu_bot',
      status: lead.status,
      needs_human: lead.needsHuman ?? false,
      human_reason: lead.humanReason,
      deal_ready: lead.dealReady ?? false,
      deal_alert_sent_to: lead.dealAlertSentTo,
    });
  });
}

export async function updateLeadStatus(leadId: string, status: LeadStatus): Promise<void> {
  const rows = await query(
    `UPDATE whatsapp_leads
     SET status = $2::text, updated_at = NOW(),
         needs_human = needs_human AND $2::text NOT IN ('contacted', 'demo_booked', 'won', 'lost')
     WHERE id = $1 RETURNING id`,
    [leadId, status]
  );
  if (rows.length === 0) throw new HttpError(404, 'Lead not found.', { ar: 'العميل ده مبقاش موجود.' });
}

export type NewNotification = Omit<AppNotification, 'id' | 'createdAt' | 'read'>;

export async function insertNotification(db: Db, n: NewNotification): Promise<void> {
  await insertRow(db, 'notifications', {
    project_id: n.projectId,
    type: n.type,
    title: n.title,
    title_ar: n.titleAr,
    message: n.message,
    message_ar: n.messageAr,
    target_tab: n.targetTab,
  });
}

export async function createNotification(n: NewNotification): Promise<void> {
  await withTransaction(async (tx) => {
    await lockRow(tx, 'projects', n.projectId, 'Project');
    await insertNotification(tx, n);
  });
}

export async function markNotificationRead(id: string): Promise<void> {
  const rows = await query('UPDATE notifications SET is_read = TRUE WHERE id = $1 RETURNING id', [id]);
  if (rows.length === 0) throw new HttpError(404, 'Notification not found.', { ar: 'التنبيه ده مبقاش موجود.' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await query('UPDATE notifications SET is_read = TRUE WHERE NOT is_read');
}

export async function deleteCompetitor(id: string): Promise<void> {
  const rows = await query('DELETE FROM competitors WHERE id = $1 RETURNING id', [id]);
  if (rows.length === 0) throw new HttpError(404, 'Competitor not found.', { ar: 'المنافس ده مبقاش موجود.' });
}
