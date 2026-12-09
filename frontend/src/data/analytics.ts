import type {
  ComparisonPreset,
  ContentPost,
  DailyAnalyticsSnapshot,
  DateRange,
  DateRangeComparison,
  NavTab,
  PaidAdCampaign,
  Platform,
  PlatformFilter,
  Project,
  WhatsAppLead,
} from '../types/domain';
import { addDays, getTodayIsoDate, toCairoDate } from './dates';

export interface PeriodAggregate {
  views: number;
  reach: number;
  followers: number;
  followersDelta: number;
  engagement: number;
  clicks: number;
  whatsappClicks: number;
  spendEgp: number;
  leadsCount: number;
  costPerLeadEgp: number;
}

export interface MetricDelta {
  periodA: number;
  periodB: number;
  percentChange: number;
}

export interface SparklinePoint {
  label: string;
  value: number;
}

export interface TrendSeriesPoint {
  dayLabel: string;
  dateA: string;
  dateB: string;
  viewsA: number;
  viewsB: number;
  reachA: number;
  reachB: number;
  leadsA: number;
  leadsB: number;
  spendA: number;
  spendB: number;
}

export interface OverviewComparisonResult {
  views: MetricDelta;
  reach: MetricDelta;
  followers: MetricDelta;
  followersDelta: MetricDelta;
  engagement: MetricDelta;
  whatsappClicks: MetricDelta;
  spendEgp: MetricDelta;
  leadsCount: MetricDelta;
  costPerLeadEgp: MetricDelta;
  trendSeries: TrendSeriesPoint[];
  viewsSparkline: SparklinePoint[];
  reachSparkline: SparklinePoint[];
  leadsSparkline: SparklinePoint[];
  spendSparkline: SparklinePoint[];
  platformBreakdown: Array<{
    platform: Platform;
    label: string;
    views: number;
    reach: number;
    engagement: number;
    spendEgp: number;
  }>;
  projectBreakdown: Array<{
    project: Project;
    periodA: PeriodAggregate;
    viewsChangePct: number;
  }>;
}

export interface GrowthInsight {
  id: string;
  severity: 'positive' | 'info' | 'warning';
  badgeEn: string;
  badgeAr: string;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
  metricHighlight: string;
  targetTab: NavTab;
}

export interface FunnelStage {
  id: 'reach' | 'engagement' | 'clicks' | 'whatsapp_clicks' | 'whatsapp_leads' | 'demo_won';
  labelEn: string;
  labelAr: string;
  count: number;
  conversionFromPrevPct: number | null;
  shareOfTopPct: number;
}

export interface FormatPerformanceMetrics {
  mediaType: 'short_video' | 'image';
  totalPosts: number;
  publishedPosts: number;
  avgViews: number;
  avgReach: number;
  avgEngagementRate: number;
  avgSaves: number;
  avgClicks: number;
}

export interface ContentFormatComparison {
  shortVideo: FormatPerformanceMetrics;
  image: FormatPerformanceMetrics;
  /** Short video average divided by image average. 0 when either side has no views to compare. */
  viewsMultiplier: number;
  reachMultiplier: number;
  winningFormat: 'short_video' | 'image';
}

export function getPresetDateRanges(preset: ComparisonPreset, anchorEndDate?: string): DateRangeComparison {
  const endA = anchorEndDate ?? getTodayIsoDate();
  const days = preset === 'wow' ? 7 : preset === '14d' ? 14 : preset === '30d' ? 30 : 7;

  const startA = addDays(endA, -(days - 1));
  const endB = addDays(startA, -1);
  const startB = addDays(endB, -(days - 1));

  return {
    preset,
    periodA: { from: startA, to: endA },
    periodB: { from: startB, to: endB },
  };
}

export function safePercentChange(current: number, previous: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return 0;
  if (previous === 0) return Math.sign(current) * 100;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function enumerateDates(range: DateRange): string[] {
  if (!range.from || !range.to || range.from > range.to) {
    return [];
  }
  const result: string[] = [];
  let cursor = range.from;
  let guard = 0;
  while (cursor <= range.to && guard < 1100) {
    result.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return result;
}

/**
 * Leads are counted from real CRM rows, dated in Cairo time. A platform filter keeps only leads whose ad
 * campaign ran on that platform, so it needs `campaigns`; leads with no campaign belong to no platform.
 */
function selectLeads(
  leads: WhatsAppLead[],
  projectIds: string[],
  platformFilter: PlatformFilter,
  campaigns: PaidAdCampaign[],
): Array<{ lead: WhatsAppLead; date: string }> {
  const projectSet = new Set(projectIds);
  const platformByCampaign = new Map(campaigns.map((c) => [c.id, c.platform]));
  return leads
    .filter(
      (l) =>
        projectSet.has(l.projectId) &&
        (platformFilter === 'all' ||
          (l.adCampaignId !== null && platformByCampaign.get(l.adCampaignId) === platformFilter)),
    )
    .map((lead) => ({ lead, date: toCairoDate(lead.createdAt) }));
}

function toSevenPointSparkline(points: SparklinePoint[]): SparklinePoint[] {
  if (points.length <= 7) {
    return points;
  }
  const sampled: SparklinePoint[] = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < 7; i += 1) {
    const idx = Math.round((i * lastIdx) / 6);
    sampled.push(points[idx]);
  }
  return sampled;
}

export function computePeriodAggregate(
  snapshots: DailyAnalyticsSnapshot[],
  leads: WhatsAppLead[],
  range: DateRange,
  projectIds: string[],
  platformFilter: PlatformFilter,
  campaigns: PaidAdCampaign[] = [],
): PeriodAggregate {
  const projectSet = new Set(projectIds);
  const matching = snapshots.filter(
    (s) =>
      projectSet.has(s.projectId) &&
      (platformFilter === 'all' || s.platform === platformFilter) &&
      s.snapshotDate >= range.from &&
      s.snapshotDate <= range.to,
  );

  let views = 0;
  let reach = 0;
  let followersDelta = 0;
  let engagement = 0;
  let clicks = 0;
  let whatsappClicks = 0;
  let spendEgp = 0;

  // Track latest followers snapshot per (projectId, platform) up to range.to
  const latestFollowersMap = new Map<string, { date: string; followers: number }>();

  for (const s of snapshots) {
    if (!projectSet.has(s.projectId)) continue;
    if (platformFilter !== 'all' && s.platform !== platformFilter) continue;
    if (s.snapshotDate > range.to) continue;
    const key = `${s.projectId}:${s.platform}`;
    const existing = latestFollowersMap.get(key);
    if (!existing || s.snapshotDate > existing.date) {
      latestFollowersMap.set(key, { date: s.snapshotDate, followers: s.followers });
    }
  }

  for (const s of matching) {
    views += s.views;
    reach += s.reach;
    followersDelta += s.followersDelta;
    engagement += s.engagement;
    clicks += s.clicks;
    whatsappClicks += s.whatsappClicks;
    spendEgp += s.spendEgp;
  }

  let followers = 0;
  for (const entry of latestFollowersMap.values()) {
    followers += entry.followers;
  }

  const leadsCount = selectLeads(leads, projectIds, platformFilter, campaigns).filter(
    ({ date }) => date >= range.from && date <= range.to,
  ).length;
  const costPerLeadEgp = leadsCount > 0 ? spendEgp / leadsCount : 0;

  return {
    views,
    reach,
    followers,
    followersDelta,
    engagement,
    clicks,
    whatsappClicks,
    spendEgp,
    leadsCount,
    costPerLeadEgp,
  };
}

export function buildOverviewComparison(
  snapshots: DailyAnalyticsSnapshot[],
  leads: WhatsAppLead[],
  projects: Project[],
  activeProjectId: string,
  platformFilter: PlatformFilter,
  comparison: DateRangeComparison,
  campaigns: PaidAdCampaign[] = [],
): OverviewComparisonResult {
  const selectedProjects =
    activeProjectId === 'all' ? projects : projects.filter((p) => p.id === activeProjectId);
  const projectIds = selectedProjects.map((p) => p.id);
  const projectSet = new Set(projectIds);

  const aggA = computePeriodAggregate(snapshots, leads, comparison.periodA, projectIds, platformFilter, campaigns);
  const aggB = computePeriodAggregate(snapshots, leads, comparison.periodB, projectIds, platformFilter, campaigns);

  const makeDelta = (a: number, b: number): MetricDelta => ({
    periodA: a,
    periodB: b,
    percentChange: safePercentChange(a, b),
  });

  const datesA = enumerateDates(comparison.periodA);
  const datesB = enumerateDates(comparison.periodB);
  const maxLen = Math.max(datesA.length, datesB.length);

  interface DayBucket {
    views: number;
    reach: number;
    spendEgp: number;
  }

  const byDateA = new Map<string, DayBucket>();
  const byDateB = new Map<string, DayBucket>();

  for (const s of snapshots) {
    if (!projectSet.has(s.projectId)) continue;
    if (platformFilter !== 'all' && s.platform !== platformFilter) continue;

    if (s.snapshotDate >= comparison.periodA.from && s.snapshotDate <= comparison.periodA.to) {
      const curr = byDateA.get(s.snapshotDate) ?? { views: 0, reach: 0, spendEgp: 0 };
      curr.views += s.views;
      curr.reach += s.reach;
      curr.spendEgp += s.spendEgp;
      byDateA.set(s.snapshotDate, curr);
    }
    if (s.snapshotDate >= comparison.periodB.from && s.snapshotDate <= comparison.periodB.to) {
      const curr = byDateB.get(s.snapshotDate) ?? { views: 0, reach: 0, spendEgp: 0 };
      curr.views += s.views;
      curr.reach += s.reach;
      curr.spendEgp += s.spendEgp;
      byDateB.set(s.snapshotDate, curr);
    }
  }

  const crmLeadsByDate = new Map<string, number>();
  for (const { date } of selectLeads(leads, projectIds, platformFilter, campaigns)) {
    crmLeadsByDate.set(date, (crmLeadsByDate.get(date) ?? 0) + 1);
  }

  const emptyBucket: DayBucket = { views: 0, reach: 0, spendEgp: 0 };

  const trendSeries: TrendSeriesPoint[] = Array.from({ length: maxLen }, (_, idx) => {
    const dA = datesA[idx] ?? '';
    const dB = datesB[idx] ?? '';
    const metricsA = dA ? byDateA.get(dA) ?? emptyBucket : emptyBucket;
    const metricsB = dB ? byDateB.get(dB) ?? emptyBucket : emptyBucket;

    const leadsA = crmLeadsByDate.get(dA) ?? 0;
    const leadsB = crmLeadsByDate.get(dB) ?? 0;

    return {
      dayLabel: dA ? dA.slice(5) : `D${idx + 1}`,
      dateA: dA || '-',
      dateB: dB || '-',
      viewsA: metricsA.views,
      viewsB: metricsB.views,
      reachA: metricsA.reach,
      reachB: metricsB.reach,
      leadsA,
      leadsB,
      spendA: Number(metricsA.spendEgp.toFixed(2)),
      spendB: Number(metricsB.spendEgp.toFixed(2)),
    };
  });

  const viewsSparkline = toSevenPointSparkline(
    trendSeries.map((pt) => ({ label: pt.dayLabel, value: pt.viewsA })),
  );
  const reachSparkline = toSevenPointSparkline(
    trendSeries.map((pt) => ({ label: pt.dayLabel, value: pt.reachA })),
  );
  const leadsSparkline = toSevenPointSparkline(
    trendSeries.map((pt) => ({ label: pt.dayLabel, value: pt.leadsA })),
  );
  const spendSparkline = toSevenPointSparkline(
    trendSeries.map((pt) => ({ label: pt.dayLabel, value: pt.spendA })),
  );

  const platforms: Platform[] = ['facebook', 'instagram', 'tiktok'];
  const platformLabels: Record<Platform, string> = {
    facebook: 'Facebook',
    instagram: 'Instagram',
    tiktok: 'TikTok',
  };

  const platformBreakdown = platforms
    .filter((p) => platformFilter === 'all' || platformFilter === p)
    .map((p) => {
      const agg = computePeriodAggregate(snapshots, leads, comparison.periodA, projectIds, p, campaigns);
      return {
        platform: p,
        label: platformLabels[p],
        views: agg.views,
        reach: agg.reach,
        engagement: agg.engagement,
        spendEgp: agg.spendEgp,
      };
    });

  const projectBreakdown = projects.map((project) => {
    const pAggA = computePeriodAggregate(snapshots, leads, comparison.periodA, [project.id], platformFilter, campaigns);
    const pAggB = computePeriodAggregate(snapshots, leads, comparison.periodB, [project.id], platformFilter, campaigns);
    return {
      project,
      periodA: pAggA,
      viewsChangePct: safePercentChange(pAggA.views, pAggB.views),
    };
  });

  return {
    views: makeDelta(aggA.views, aggB.views),
    reach: makeDelta(aggA.reach, aggB.reach),
    followers: makeDelta(aggA.followers, aggB.followers),
    followersDelta: makeDelta(aggA.followersDelta, aggB.followersDelta),
    engagement: makeDelta(aggA.engagement, aggB.engagement),
    whatsappClicks: makeDelta(aggA.whatsappClicks, aggB.whatsappClicks),
    spendEgp: makeDelta(aggA.spendEgp, aggB.spendEgp),
    leadsCount: makeDelta(aggA.leadsCount, aggB.leadsCount),
    // With no leads in a period there is no cost per lead, so there is nothing to compare against.
    costPerLeadEgp: {
      ...makeDelta(aggA.costPerLeadEgp, aggB.costPerLeadEgp),
      ...(aggA.leadsCount === 0 || aggB.leadsCount === 0 ? { percentChange: 0 } : {}),
    },
    trendSeries,
    viewsSparkline,
    reachSparkline,
    leadsSparkline,
    spendSparkline,
    platformBreakdown,
    projectBreakdown,
  };
}

export function buildContentFormatComparison(
  posts: ContentPost[],
  activeProjectId: string,
): ContentFormatComparison {
  const scoped =
    activeProjectId === 'all' ? posts : posts.filter((p) => p.projectId === activeProjectId);

  const summarize = (mediaType: 'short_video' | 'image'): FormatPerformanceMetrics => {
    const allOfType = scoped.filter((p) => p.mediaType === mediaType);
    const published = allOfType.filter((p) => p.status === 'published');
    const count = published.length;

    if (count === 0) {
      return {
        mediaType,
        totalPosts: allOfType.length,
        publishedPosts: 0,
        avgViews: 0,
        avgReach: 0,
        avgEngagementRate: 0,
        avgSaves: 0,
        avgClicks: 0,
      };
    }

    const totalViews = published.reduce((sum, p) => sum + p.views, 0);
    const totalReach = published.reduce((sum, p) => sum + p.reach, 0);
    const totalEngagement = published.reduce((sum, p) => sum + p.engagement, 0);
    const totalSaves = published.reduce((sum, p) => sum + p.saves, 0);
    const totalClicks = published.reduce((sum, p) => sum + p.clicks, 0);

    const avgViews = Math.round(totalViews / count);
    const avgReach = Math.round(totalReach / count);
    const avgEngagementRate =
      totalReach > 0 ? Number(((totalEngagement / totalReach) * 100).toFixed(1)) : 0;

    return {
      mediaType,
      totalPosts: allOfType.length,
      publishedPosts: count,
      avgViews,
      avgReach,
      avgEngagementRate,
      avgSaves: Math.round(totalSaves / count),
      avgClicks: Math.round(totalClicks / count),
    };
  };

  const shortVideo = summarize('short_video');
  const image = summarize('image');

  const viewsMultiplier =
    image.avgViews > 0 ? Number((shortVideo.avgViews / image.avgViews).toFixed(1)) : 0;
  const reachMultiplier =
    image.avgReach > 0 ? Number((shortVideo.avgReach / image.avgReach).toFixed(1)) : 0;

  const winningFormat: 'short_video' | 'image' =
    shortVideo.avgViews >= image.avgViews ? 'short_video' : 'image';

  return {
    shortVideo,
    image,
    viewsMultiplier,
    reachMultiplier,
    winningFormat,
  };
}

export function buildConversionFunnel(params: {
  snapshots: DailyAnalyticsSnapshot[];
  leads: WhatsAppLead[];
  range: DateRange;
  projectIds: string[];
  platformFilter: PlatformFilter;
  campaigns?: PaidAdCampaign[];
}): FunnelStage[] {
  const { snapshots, leads, range, projectIds, platformFilter, campaigns = [] } = params;
  const agg = computePeriodAggregate(snapshots, leads, range, projectIds, platformFilter, campaigns);

  const demoWonCount = selectLeads(leads, projectIds, platformFilter, campaigns).filter(
    ({ lead, date }) =>
      date >= range.from && date <= range.to && (lead.status === 'demo_booked' || lead.status === 'won'),
  ).length;

  const top = Math.max(agg.reach, 1);

  const stageCounts: Array<{
    id: FunnelStage['id'];
    labelEn: string;
    labelAr: string;
    count: number;
  }> = [
    { id: 'reach', labelEn: 'Reach', labelAr: 'الوصول', count: agg.reach },
    { id: 'engagement', labelEn: 'Engagement', labelAr: 'التفاعل', count: agg.engagement },
    { id: 'clicks', labelEn: 'Clicks', labelAr: 'النقرات', count: agg.clicks },
    // Ad platforms may count WhatsApp taps apart from link clicks. Only show the step when it narrows the funnel.
    ...(agg.whatsappClicks <= agg.clicks && agg.whatsappClicks >= agg.leadsCount && agg.whatsappClicks > 0
      ? [{ id: 'whatsapp_clicks' as const, labelEn: 'WhatsApp taps', labelAr: 'ضغطات واتساب', count: agg.whatsappClicks }]
      : []),
    { id: 'whatsapp_leads', labelEn: 'WhatsApp Leads', labelAr: 'عملاء واتساب', count: agg.leadsCount },
    { id: 'demo_won', labelEn: 'Demo / Won', labelAr: 'عرض / تعاقد', count: demoWonCount },
  ];

  return stageCounts.map((stage, idx) => {
    const prevCount = idx > 0 ? stageCounts[idx - 1].count : null;
    const conversionFromPrevPct =
      prevCount === null
        ? null
        : prevCount > 0
          ? Number(Math.min(100, (stage.count / prevCount) * 100).toFixed(1))
          : 0;
    const shareOfTopPct = Number(Math.min(100, (stage.count / top) * 100).toFixed(2));
    return {
      ...stage,
      conversionFromPrevPct,
      shareOfTopPct,
    };
  });
}

export function buildGrowthInsights(params: {
  campaigns: PaidAdCampaign[];
  posts: ContentPost[];
  leads: WhatsAppLead[];
  activeProjectId: string;
  rollingBufferDaysReady: Record<string, number>;
}): GrowthInsight[] {
  const { campaigns, posts, leads, activeProjectId, rollingBufferDaysReady } = params;

  const scopedCampaigns =
    activeProjectId === 'all' ? campaigns : campaigns.filter((c) => c.projectId === activeProjectId);
  const scopedLeads =
    activeProjectId === 'all' ? leads : leads.filter((l) => l.projectId === activeProjectId);

  // 1. Best CPL Platform insight
  const platformStats = new Map<Platform, { spend: number; leads: number }>();
  for (const c of scopedCampaigns) {
    const curr = platformStats.get(c.platform) ?? { spend: 0, leads: 0 };
    curr.spend += c.totalSpendEgp;
    curr.leads += c.whatsappLeads;
    platformStats.set(c.platform, curr);
  }

  let bestPlatform: Platform | null = null;
  let bestCpl = Number.POSITIVE_INFINITY;
  for (const [platform, stats] of platformStats.entries()) {
    if (stats.leads === 0) continue;
    const cpl = stats.spend / stats.leads;
    if (cpl < bestCpl) {
      bestCpl = cpl;
      bestPlatform = platform;
    }
  }

  const platformNames: Record<Platform, { en: string; ar: string }> = {
    facebook: { en: 'Facebook', ar: 'فيسبوك' },
    instagram: { en: 'Instagram', ar: 'إنستغرام' },
    tiktok: { en: 'TikTok', ar: 'تيك توك' },
  };
  const resolvedCpl = Math.round(bestCpl);

  const cplInsight: GrowthInsight | null = bestPlatform && {
    id: 'insight-best-cpl',
    severity: 'positive',
    badgeEn: 'Lowest CPL',
    badgeAr: 'أقل تكلفة عميل',
    titleEn: `${platformNames[bestPlatform].en} delivers your lowest Cost / Lead`,
    titleAr: `${platformNames[bestPlatform].ar} يحقق أقل تكلفة لكل عميل`,
    detailEn: `Averaging ${resolvedCpl} EGP per WhatsApp lead. Consider shifting 15% of test budget here.`,
    detailAr: `بمتوسط ${resolvedCpl} ج.م لكل عميل واتساب. يُنصح بتوجيه 15% إضافية من الميزانية هنا.`,
    metricHighlight: `${resolvedCpl} EGP`,
    targetTab: 'paid-ads',
  };

  // 2. Short Video vs Image multiplier insight
  const formatComp = buildContentFormatComparison(posts, activeProjectId);
  const { shortVideo, image } = formatComp;
  // A format only wins once both have published posts to compare.
  const comparable = shortVideo.avgViews > 0 && image.avgViews > 0;
  const videoWins = shortVideo.avgViews >= image.avgViews;
  const [winner, loser] = videoWins ? [shortVideo, image] : [image, shortVideo];
  const multiplierText = comparable ? `${(winner.avgViews / loser.avgViews).toFixed(1)}x` : '';
  const formatInsight: GrowthInsight | null = comparable
    ? {
        id: 'insight-format-roi',
        severity: 'positive',
        badgeEn: 'Best format',
        badgeAr: 'أفضل نوع محتوى',
        titleEn: videoWins
          ? `Short videos get ${multiplierText} the views of images`
          : `Images get ${multiplierText} the views of short videos`,
        titleAr: videoWins
          ? `الفيديو القصير بيحقق ${multiplierText} مشاهدات الصور`
          : `الصور بتحقق ${multiplierText} مشاهدات الفيديو القصير`,
        detailEn: `${winner.avgViews.toLocaleString('en-US')} average views and a ${winner.avgEngagementRate}% engagement rate.`,
        detailAr: `متوسط ${winner.avgViews.toLocaleString('ar-EG-u-nu-latn')} مشاهدة ومعدل تفاعل ${winner.avgEngagementRate}%.`,
        metricHighlight: multiplierText,
        targetTab: 'content-monitor',
      }
    : null;

  // 3. Human Handoff & Deal Ready insight
  const humanCount = scopedLeads.filter((l) => l.needsHuman).length;
  const dealCount = scopedLeads.filter((l) => l.dealReady).length;
  const handoffInsight: GrowthInsight =
    humanCount > 0
      ? {
          id: 'insight-human-handoff',
          severity: 'warning',
          badgeEn: 'Human Handoff',
          badgeAr: 'تدخل بشري',
          titleEn: `${humanCount} WhatsApp lead${humanCount > 1 ? 's' : ''} awaiting human takeover`,
          titleAr: `${humanCount} عميل واتساب بانتظار التدخل البشري`,
          detailEn: `${dealCount} deal-ready lead${dealCount === 1 ? '' : 's'} already alerted via dedicated project deal phone.`,
          detailAr: `${dealCount} عميل جاهز للتعاقد تم إرسال إشعار فوري عنهم لرقم الصفقات المخصص.`,
          metricHighlight: `${humanCount} Alert${humanCount > 1 ? 's' : ''}`,
          targetTab: 'whatsapp-leads',
        }
      : {
          id: 'insight-human-handoff',
          severity: 'positive',
          badgeEn: 'CRM Clear',
          badgeAr: 'لا تصعيد معلق',
          titleEn: `All WhatsApp leads handled cleanly (${dealCount} deals alerted)`,
          titleAr: `جميع رسائل واتساب مُعالجة بنجاح (${dealCount} صفقات)`,
          detailEn: 'Human-paced auto-responder is running smoothly with zero pending escalations.',
          detailAr: 'الرد التلقائي يعمل بسلاسة وتأخير بشري طبيعي بدون أي تصعيدات معلقة.',
          metricHighlight: `${dealCount} Deals`,
          targetTab: 'whatsapp-leads',
        };

  // 4. Rolling 7-Day Buffer status insight
  const bufferValues =
    activeProjectId === 'all'
      ? Object.values(rollingBufferDaysReady)
      : [rollingBufferDaysReady[activeProjectId] ?? 0];
  const minDaysReady = bufferValues.length > 0 ? Math.min(...bufferValues) : 0;
  const cappedReady = Math.min(7, minDaysReady);
  const isFull = cappedReady >= 7;

  const bufferInsight: GrowthInsight = {
    id: 'insight-rolling-buffer',
    severity: isFull ? 'positive' : 'info',
    badgeEn: '7-Day Queue',
    badgeAr: 'جدول 7 أيام',
    titleEn: isFull
      ? 'The next 7 days are ready'
      : `Rolling content buffer at ${cappedReady}/7 days ready`,
    titleAr: isFull
      ? 'جدول الـ 7 أيام مكتمل بالكامل وجاهز للنشر التلقائي'
      : `جدول المحتوى المتجدد جاهز لـ ${cappedReady} من 7 أيام`,
    detailEn: isFull
      ? 'Today and the next 6 days are queued. Review or edit any post.'
      : 'Open Content Studio and click Generate Day +7 to keep your weekly buffer full.',
    detailAr: isFull
      ? 'اليوم والـ 6 أيام القادمة مجدولة وجاهزة للمراجعة.'
      : 'افتح استوديو المحتوى واضغط توليد اليوم +7 لإكمال جدول الأسبوع القادم.',
    metricHighlight: `${cappedReady}/7 Days`,
    targetTab: 'content-monitor',
  };

  return [cplInsight, formatInsight, handoffInsight, bufferInsight].filter((i) => i !== null);
}
