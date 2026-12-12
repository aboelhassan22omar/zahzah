import { query, type Row } from '../db/pool.js';
import { listLibrary } from './library.js';
import { storeSyncStatus } from '../store/storeCatalog.js';
import { mapStoreOrder } from '../store/storeOrders.js';
import { radarStates } from '../intel/competitorRadar.js';
import type {
  ApprovalStatus,
  AppNotification,
  AutomationWorkflow,
  BootstrapState,
  CompetitorProfile,
  ContentPost,
  DailyAnalyticsSnapshot,
  MediaBuyerAction,
  NotificationType,
  OwnerProfile,
  PaidAdCampaign,
  Project,
  WeeklyReport,
  WhatsAppLead,
  WorkflowRun,
} from './domain.js';
import { addDays, cairoDay } from './time.js';
import { WORKFLOWS } from './workflows.js';

/** TIMESTAMPTZ arrives as a Date. */
const iso = (value: Date | null): string => (value ? value.toISOString() : '');
const orUndefined = <T>(value: T | null): T | undefined => value ?? undefined;

export function mapProject(r: Row): Project {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    nameAr: r.name_ar ?? r.name,
    industry: r.industry,
    country: r.country,
    currency: 'EGP',
    brandColor: r.brand_color,
    whatsappNumber: r.whatsapp_number ?? '',
    dealAlertPhone: r.deal_alert_phone ?? '',
    escalationPhone: r.escalation_phone ?? '',
    typingDelayMinSec: r.typing_delay_min_sec,
    typingDelayMaxSec: r.typing_delay_max_sec,
    dailyPostsTarget: r.daily_posts_target,
    dailyVideosTarget: r.daily_videos_target,
    avgDealValueEgp: r.avg_deal_value_egp,
    publicPriceSummary: orUndefined(r.public_price_summary),
    brandVoiceRules: orUndefined(r.brand_voice_rules),
    weeklyDigestPhone: orUndefined(r.weekly_digest_phone),
    autoLearnedBestHook: orUndefined(r.auto_learned_best_hook),
    fbPageId: r.fb_page_id ?? '',
    fbPageUrl: orUndefined(r.fb_page_url),
    igAccountId: r.ig_account_id ?? '',
    igProfileUrl: orUndefined(r.ig_profile_url),
    tiktokHandle: r.tiktok_handle ?? '',
    tiktokProfileUrl: orUndefined(r.tiktok_profile_url),
    postingCadencePerDay: r.posting_cadence_per_day >= 3 ? 3 : 2,
    status: r.status === 'active' ? 'active' : 'paused',
    createdAt: iso(r.created_at),
    salesFacts: orUndefined(r.sales_facts),
    brandAccent: orUndefined(r.brand_accent),
    brandStyle: r.brand_style ?? 'deep',
    mediaBuyerMode: r.media_buyer_mode ?? 'suggest',
    adMonthlyBudgetEgp: r.ad_monthly_budget_egp ?? 0,
    storeUrl: orUndefined(r.store_url),
  };
}

export function mapBuyerAction(r: Row): MediaBuyerAction {
  return {
    id: r.id,
    projectId: r.project_id,
    campaignId: r.campaign_id,
    postId: r.post_id,
    kind: r.kind,
    status: r.status,
    title: r.title,
    reason: r.reason,
    currentDailyEgp: r.current_daily_egp,
    proposedDailyEgp: r.proposed_daily_egp,
    automatic: r.automatic,
    createdAt: iso(r.created_at),
    decidedAt: r.decided_at ? iso(r.decided_at) : null,
    appliedAt: r.applied_at ? iso(r.applied_at) : null,
    error: r.error,
  };
}

function mapOwner(r: Row): OwnerProfile {
  return {
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    phone: r.phone ?? '',
    preferredLocale: r.preferred_locale === 'ar' ? 'ar' : 'en',
    updatedAt: iso(r.updated_at),
  };
}

function mapSnapshot(r: Row): DailyAnalyticsSnapshot {
  return {
    id: r.id,
    projectId: r.project_id,
    platform: r.platform,
    snapshotDate: r.snapshot_date,
    views: r.views,
    reach: r.reach,
    followers: r.followers,
    followersDelta: r.followers_delta,
    engagement: r.engagement,
    clicks: r.clicks,
    whatsappClicks: r.whatsapp_clicks,
    spendEgp: r.spend_egp,
  };
}

function mapCampaign(r: Row): PaidAdCampaign {
  return {
    id: r.id,
    projectId: r.project_id,
    platform: r.platform,
    campaignName: r.campaign_name,
    objective: r.objective,
    status: r.status,
    isBoostedPost: r.is_boosted_post,
    startDate: r.start_date,
    endDate: r.end_date,
    dailyBudgetEgp: r.daily_budget_egp,
    totalSpendEgp: r.total_spend_egp,
    impressions: r.impressions,
    reach: r.reach,
    clicks: r.clicks,
    whatsappLeads: r.whatsapp_leads,
    performanceNotes: r.performance_notes ?? '',
    updatedAt: iso(r.updated_at),
  };
}

function mapLead(r: Row): WhatsAppLead {
  return {
    id: r.id,
    projectId: r.project_id,
    adCampaignId: r.ad_campaign_id,
    customerName: r.customer_name ?? r.phone,
    phone: r.phone,
    sourceAdName: r.source_ad_name ?? '',
    menuSelection: r.menu_selection,
    lastMessage: r.last_message ?? '',
    aiReplySummary: r.ai_reply_summary ?? '',
    handledBy: r.handled_by === 'claude_ai' ? 'claude_ai' : 'deterministic_bot',
    status: r.status,
    needsHuman: r.needs_human,
    humanReason: orUndefined(r.human_reason),
    dealReady: r.deal_ready,
    dealAlertSentTo: orUndefined(r.deal_alert_sent_to),
    createdAt: iso(r.created_at),
  };
}

function mapApproval(value: string): ApprovalStatus {
  return value === 'approved' || value === 'regenerating' ? value : 'pending_review';
}

function mapPost(r: Row): ContentPost {
  const isVideo = r.media_type === 'short_video';
  return {
    id: r.id,
    projectId: r.project_id,
    platform: r.platform,
    mediaType: isVideo ? 'short_video' : 'image',
    title: r.title,
    caption: r.caption,
    hashtags: r.hashtags,
    ctaText: r.cta_text ?? '',
    generatorStack: isVideo ? 'Claude + FFmpeg' : 'Claude + Gemini',
    // A failed publish goes back to the owner as a draft; revision_note says why.
    status: r.status === 'failed' ? 'draft' : r.status,
    approvalStatus: mapApproval(r.approval_status),
    isBoosted: r.is_boosted,
    scheduledFor: iso(r.scheduled_for ?? r.published_at ?? r.created_at),
    publishedAt: r.published_at ? iso(r.published_at) : null,
    views: r.views,
    reach: r.reach,
    likes: r.likes,
    comments: r.comments,
    shares: r.shares,
    saves: r.saves,
    engagement: r.likes + r.comments + r.shares + r.saves,
    clicks: r.clicks,
    assetUrl: orUndefined(r.asset_url),
    visualHeadline: orUndefined(r.visual_headline),
    visualStyle: orUndefined(r.visual_style),
    videoDurationSec: orUndefined(r.video_duration_sec),
    videoScenes: orUndefined(r.video_scenes),
    platformUrl: orUndefined(r.platform_url),
    revisionNote: orUndefined(r.revision_note),
  };
}

const DEFAULT_TAB: Record<NotificationType, AppNotification['targetTab']> = {
  human_handoff: 'whatsapp-leads',
  deal_closed: 'whatsapp-leads',
  content_regenerated: 'content-monitor',
  buffer_ready: 'content-monitor',
};

function mapNotification(r: Row): AppNotification {
  return {
    id: r.id,
    projectId: r.project_id ?? '',
    type: r.type,
    title: r.title,
    titleAr: r.title_ar ?? r.title,
    message: r.message,
    messageAr: r.message_ar ?? r.message,
    read: r.is_read,
    createdAt: iso(r.created_at),
    targetTab: r.target_tab ?? DEFAULT_TAB[r.type as NotificationType],
  };
}

const lines = (value: string | null): string[] => (value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);

function mapCompetitor(r: Row): CompetitorProfile {
  const profile = r.profile as Partial<CompetitorProfile>;
  const strengths = lines(r.their_strengths);
  const advantages = lines(r.our_advantage);
  const viralTitle = r.top_viral_video_title ?? '';
  const platform = r.platform === 'website' ? 'facebook' : r.platform;
  return {
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    nameAr: r.name_ar ?? r.name,
    category: profile.category ?? '',
    categoryAr: profile.categoryAr ?? profile.category ?? '',
    platform,
    handleOrUrl: r.profile_url ?? '',
    whatTheyHave: profile.whatTheyHave ?? strengths,
    whatTheyHaveAr: profile.whatTheyHaveAr ?? profile.whatTheyHave ?? strengths,
    whatWeHave: profile.whatWeHave ?? advantages,
    whatWeHaveAr: profile.whatWeHaveAr ?? profile.whatWeHave ?? advantages,
    topViralVideo: profile.topViralVideo ?? {
      title: viralTitle,
      titleAr: viralTitle,
      platform,
      views: r.top_viral_views,
      whyItWentViral: '',
      whyItWentViralAr: '',
    },
    source: r.source === 'radar' ? 'radar' : 'owner',
    ...(Array.isArray(r.source_urls) && r.source_urls.length ? { sourceUrls: r.source_urls } : {}),
    ...(Array.isArray(profile.radarPosts) && profile.radarPosts.length ? { radarPosts: profile.radarPosts } : {}),
    aiUpgradeRecommendations:
      profile.aiUpgradeRecommendations ??
      lines(r.recommended_upgrades).map((detail) => ({
        area: 'content' as const,
        title: detail,
        titleAr: detail,
        detail,
        detailAr: detail,
      })),
    analyzedAt: iso(r.analyzed_at),
  };
}

function mapReport(r: Row): WeeklyReport {
  return {
    id: r.id,
    projectId: r.project_id,
    weekStart: r.week_start,
    weekEnd: r.week_end,
    summaryEn: r.summary_en,
    summaryAr: r.summary_ar,
    voiceScriptAr: r.voice_script_ar ?? '',
    topVideoTitle: r.top_video_title ?? '',
    autoLearnedHook: r.auto_learned_hook ?? '',
    competitorSummary: r.competitor_summary ?? '',
    totalViews: r.total_views,
    totalLeads: r.total_leads,
    totalSpendEgp: r.total_spend_egp,
    sentToPhone: r.sent_to_phone,
    sentAt: r.sent_at ? iso(r.sent_at) : null,
    createdAt: iso(r.created_at),
  };
}

function mapRun(r: Row): WorkflowRun {
  return {
    id: r.id,
    workflowId: WORKFLOWS.find((w) => w.filename === r.workflow_name)?.id ?? r.workflow_name,
    workflowFilename: r.workflow_name,
    projectName: r.project_name ?? 'All projects',
    status: r.status === 'demo' ? 'success' : r.status,
    startedAt: iso(r.started_at),
    durationMs: r.duration_ms,
    summary: r.summary ?? r.error_message ?? `Processed ${r.items_processed} items.`,
  };
}

function mapWorkflows(rows: Row[]): AutomationWorkflow[] {
  return WORKFLOWS.map(({ runWebhook: _runWebhook, ...definition }) => {
    const r = rows.find((row) => row.id === definition.id);
    return {
      ...definition,
      status: r && !r.is_active ? 'paused' : 'active',
      lastRunAt: iso(r?.last_run_at ?? null), // '' = never run
      successRate: r?.success_rate ?? 0,
      avgDurationMs: r?.avg_duration_ms ?? 0,
    };
  });
}

/** Distinct Cairo days from today on that already have posts. */
export async function countReadyDays(): Promise<Record<string, number>> {
  const rows = await query(
    `SELECT p.id, COUNT(DISTINCT (c.scheduled_for AT TIME ZONE 'Africa/Cairo')::date) AS days
     FROM projects p
     LEFT JOIN content_posts c
       ON c.project_id = p.id AND c.status <> 'failed'
      AND (c.scheduled_for AT TIME ZONE 'Africa/Cairo')::date >= (NOW() AT TIME ZONE 'Africa/Cairo')::date
     GROUP BY p.id`
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.days]));
}

/** Everything the dashboard shows. Polled every 30 s, so history is bounded. */
export async function loadBootstrapState(): Promise<BootstrapState> {
  const [owners, projects, snapshots, campaigns, leads, posts, notifications, competitors, reports, workflows, runs, readyDays, buyerActions, library, storeSync, storeOrders] =
    await Promise.all([
      query('SELECT * FROM owner_profile ORDER BY created_at LIMIT 1'),
      query('SELECT * FROM projects ORDER BY created_at, id'),
      query('SELECT * FROM daily_analytics_snapshots WHERE snapshot_date >= $1 ORDER BY snapshot_date, project_id, platform', [
        addDays(cairoDay(), -120),
      ]),
      query('SELECT * FROM paid_ad_campaigns ORDER BY start_date DESC, id LIMIT 500'),
      query(
        `SELECT * FROM whatsapp_leads
         WHERE needs_human OR created_at > NOW() - INTERVAL '120 days'
         ORDER BY created_at DESC, id LIMIT 5000`
      ),
      query(
        `SELECT * FROM content_posts
         WHERE status <> 'published' OR published_at > NOW() - INTERVAL '120 days'
         ORDER BY scheduled_for NULLS LAST, id LIMIT 2000`
      ),
      query('SELECT * FROM notifications ORDER BY created_at DESC, id LIMIT 50'),
      query('SELECT * FROM competitors ORDER BY analyzed_at DESC, id LIMIT 200'),
      query('SELECT * FROM weekly_reports ORDER BY week_end DESC, created_at DESC LIMIT 60'),
      query(
        `SELECT w.id, w.is_active, s.last_run_at, s.success_rate, s.avg_duration_ms
         FROM workflow_settings w
         LEFT JOIN (
           SELECT workflow_name, MAX(started_at) AS last_run_at,
                  ROUND(100.0 * COUNT(*) FILTER (WHERE status <> 'failed') / COUNT(*), 1) AS success_rate,
                  COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM finished_at - started_at)) * 1000), 0) AS avg_duration_ms
           FROM automation_runs GROUP BY workflow_name
         ) s ON s.workflow_name = w.filename`
      ),
      query(
        `SELECT r.*, p.name AS project_name,
                COALESCE(ROUND(EXTRACT(EPOCH FROM r.finished_at - r.started_at) * 1000), 0) AS duration_ms
         FROM automation_runs r LEFT JOIN projects p ON p.id = r.project_id
         ORDER BY r.started_at DESC, r.id LIMIT 40`
      ),
      countReadyDays(),
      query(
        `SELECT * FROM media_buyer_actions
         WHERE status IN ('proposed', 'approved') OR created_at > NOW() - INTERVAL '60 days'
         ORDER BY created_at DESC, id LIMIT 200`
      ),
      listLibrary(),
      storeSyncStatus(),
      query(`SELECT * FROM store_orders WHERE received_at > NOW() - INTERVAL '120 days' ORDER BY received_at DESC, id LIMIT 300`),
    ]);
  const competitorRadar = await radarStates();

  return {
    owner: mapOwner(owners[0]),
    projects: projects.map((r) => {
      const sync = storeSync.get(r.id);
      return sync && r.store_url ? { ...mapProject(r), storeSync: sync } : mapProject(r);
    }),
    snapshots: snapshots.map(mapSnapshot),
    campaigns: campaigns.map(mapCampaign),
    leads: leads.map(mapLead),
    posts: posts.map(mapPost),
    workflows: mapWorkflows(workflows),
    workflowRuns: runs.map(mapRun),
    notifications: notifications.map(mapNotification),
    competitors: competitors.map(mapCompetitor),
    weeklyReports: reports.map(mapReport),
    buyerActions: buyerActions.map(mapBuyerAction),
    library,
    rollingBufferDaysReady: readyDays,
    storeOrders: storeOrders.map(mapStoreOrder),
    competitorRadar,
  };
}
