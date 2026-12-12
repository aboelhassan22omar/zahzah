import { generateWeeklyDigest, runCompetitorAudit } from '../claude/claudeService.js';
import { query, withTransaction } from '../db/pool.js';
import type { CompetitorProfile, NewCompetitorInput } from './domain.js';
import { findProject } from './mutations.js';
import { addDays, cairoDay } from './time.js';
import { winningPatternsDigest } from '../intel/competitorRadar.js';

const UPGRADE_TITLES = {
  product: { en: 'Product upgrade', ar: 'تطوير المنتج' },
  content: { en: 'Content upgrade', ar: 'تطوير المحتوى' },
};

export async function addCompetitor(input: NewCompetitorInput): Promise<void> {
  const project = await findProject(input.projectId);
  const audit = await runCompetitorAudit({
    projectSlug: project.slug,
    projectName: project.name,
    competitorName: input.name,
    platform: input.platform,
    profileUrl: input.handleOrUrl || undefined,
    competitorFocus: input.notes || undefined,
  });

  const upgrade = (area: 'product' | 'content') => (detail: string, i: number) => ({
    area,
    title: `${UPGRADE_TITLES[area].en} ${i + 1}`,
    titleAr: `${UPGRADE_TITLES[area].ar} ${i + 1}`,
    detail,
    detailAr: detail,
  });
  const upgrades = [
    ...audit.recommendedUpgrades.productUpgrades.map(upgrade('product')),
    ...audit.recommendedUpgrades.contentUpgrades.map(upgrade('content')),
  ];
  const viral = audit.viralVideoInsight;
  const views = Math.round(viral.estimatedViews) || 0;
  const profile: Partial<CompetitorProfile> = {
    category: input.notes || 'Added manually',
    categoryAr: input.notes || 'مضاف يدوياً',
    whatTheyHave: [audit.theirStrengths],
    whatTheyHaveAr: [audit.theirStrengths],
    whatWeHave: [audit.ourAdvantage],
    whatWeHaveAr: [audit.ourAdvantage],
    topViralVideo: {
      title: viral.title,
      titleAr: viral.title,
      platform: input.platform,
      views,
      whyItWentViral: viral.whyItWentViral,
      whyItWentViralAr: viral.whyItWentViral,
    },
    aiUpgradeRecommendations: upgrades,
  };
  await query(
    `INSERT INTO competitors (
       project_id, name, name_ar, platform, profile_url, their_strengths, our_advantage,
       recommended_upgrades, top_viral_video_title, top_viral_views, profile
     ) VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      project.id, input.name, input.platform, input.handleOrUrl || null, audit.theirStrengths, audit.ourAdvantage,
      upgrades.map((u) => u.detail).join('\n'), viral.title, views, JSON.stringify(profile),
    ]
  );
}

/** Seven Cairo days ending today, counted from stored rows only. */
export async function createWeeklyReport(idOrSlug: string): Promise<void> {
  const project = await findProject(idOrSlug);
  const weekEnd = cairoDay();
  const weekStart = addDays(weekEnd, -6);
  const range = [project.id, weekStart, weekEnd];

  const [[metrics], [leads], [topPost], [competitor]] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(spend_egp), 0) AS spend
       FROM daily_analytics_snapshots WHERE project_id = $1 AND snapshot_date BETWEEN $2 AND $3`,
      range
    ),
    query(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'won' OR deal_ready) AS closed
       FROM whatsapp_leads
       WHERE project_id = $1 AND (created_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN $2 AND $3`,
      range
    ),
    query(
      `SELECT title, views FROM content_posts
       WHERE project_id = $1 AND status = 'published'
         AND (published_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN $2 AND $3
       ORDER BY (media_type = 'short_video') DESC, views DESC LIMIT 1`,
      range
    ),
    query(
      `SELECT COALESCE(NULLIF(name_ar, ''), name) AS name,
              COALESCE(NULLIF(profile->'topViralVideo'->>'titleAr', ''), top_viral_video_title) AS top_viral_video_title, top_viral_views
       FROM competitors
       WHERE project_id = $1 ORDER BY top_viral_views DESC LIMIT 1`,
      [project.id]
    ),
  ]);

  // Explicit "nothing happened" texts: the digest service fills missing fields with sample data.
  // Arabic: these sentences go into the owner's report as they are.
  const topVideoTitle = topPost?.title ?? 'مفيش بوست نزل الأسبوع ده';
  const autoLearnedHook = project.autoLearnedBestHook ?? 'لسه مفيش فيديوهات كفاية نتعلم منها';
  // The radar's "winning patterns" (Gemini + Google Search, every Saturday) come first; views only when a source stated them.
  const patterns = await winningPatternsDigest(project.id);
  const best = competitor
    ? `${competitor.name}: "${competitor.top_viral_video_title}"${competitor.top_viral_views > 0 ? ` (${competitor.top_viral_views.toLocaleString('en-US')} مشاهدة)` : ''}.`
    : '';
  const competitorSummary = [patterns, best].filter(Boolean).join(' ') || 'لسه مفيش منافسين بنتابعهم.';

  const digest = await generateWeeklyDigest({
    projectSlug: project.slug,
    projectName: project.name,
    projectNameAr: project.nameAr,
    weeklyDigestPhone: project.weeklyDigestPhone,
    totalViews: metrics.views,
    totalLeads: leads.total,
    closedDeals: leads.closed,
    totalSpendEgp: metrics.spend,
    avgDealValueEgp: project.avgDealValueEgp,
    topVideoTitle,
    topVideoViews: topPost?.views ?? 0,
    autoLearnedBestHook: autoLearnedHook,
    competitorSummary,
  });

  await withTransaction(async (tx) => {
    // Building it twice on one day replaces the draft; a report that was sent is history and stays.
    await tx.query('SELECT 1 FROM projects WHERE id = $1 FOR UPDATE', [project.id]);
    await tx.query('DELETE FROM weekly_reports WHERE project_id = $1 AND week_end = $2 AND sent_at IS NULL', [
      project.id,
      weekEnd,
    ]);
    await tx.query(
      `INSERT INTO weekly_reports (
         project_id, week_start, week_end, summary_en, summary_ar, voice_script_ar, top_video_title,
         auto_learned_hook, competitor_summary, total_views, total_leads, total_spend_egp
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        ...range, digest.summaryEn, digest.summaryAr, digest.voiceNoteScriptAr, topVideoTitle,
        autoLearnedHook, competitorSummary, metrics.views, leads.total, metrics.spend,
      ]
    );
  });
}
