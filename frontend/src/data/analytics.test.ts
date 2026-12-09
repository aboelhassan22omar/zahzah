import { describe, expect, it } from 'vitest';
import type { ContentPost, DailyAnalyticsSnapshot, PaidAdCampaign, Platform, Project, WhatsAppLead } from '../types/domain';
import {
  buildConversionFunnel,
  buildGrowthInsights,
  buildOverviewComparison,
  computePeriodAggregate,
  getPresetDateRanges,
  safePercentChange,
} from './analytics';
import { addDays, cairoTimeToIso, toCairoDate } from './dates';

const project = { id: 'p1', name: 'One' } as Project;
const other = { id: 'p2', name: 'Two' } as Project;

const snap = (date: string, platform: Platform, values: Partial<DailyAnalyticsSnapshot> = {}): DailyAnalyticsSnapshot => ({
  id: `${date}-${platform}-${values.projectId ?? 'p1'}`,
  projectId: 'p1',
  platform,
  snapshotDate: date,
  views: 100,
  reach: 80,
  followers: 1000,
  followersDelta: 5,
  engagement: 10,
  clicks: 4,
  whatsappClicks: 100,
  spendEgp: 50,
  ...values,
});
const lead = (createdAt: string, values: Partial<WhatsAppLead> = {}) =>
  ({ id: createdAt, projectId: 'p1', adCampaignId: null, status: 'new', createdAt, ...values }) as WhatsAppLead;
const campaign = (id: string, platform: Platform, values: Partial<PaidAdCampaign> = {}) =>
  ({ id, projectId: 'p1', platform, totalSpendEgp: 0, whatsappLeads: 0, ...values }) as PaidAdCampaign;

const comparison = {
  preset: 'custom' as const,
  periodA: { from: '2026-03-04', to: '2026-03-06' },
  periodB: { from: '2026-03-01', to: '2026-03-03' },
};

describe('safePercentChange', () => {
  it('handles a zero or negative previous value', () => {
    expect(safePercentChange(0, 0)).toBe(0);
    expect(safePercentChange(5, 0)).toBe(100);
    expect(safePercentChange(-5, 0)).toBe(-100);
    expect(safePercentChange(5, -10)).toBe(150);
    expect(safePercentChange(50, 100)).toBe(-50);
    expect(safePercentChange(Number.NaN, 10)).toBe(0);
  });
});

describe('dates', () => {
  it('buckets by Cairo day and round-trips summer and winter time', () => {
    expect(toCairoDate('2026-01-10T22:30:00.000Z')).toBe('2026-01-11');
    expect(cairoTimeToIso('2026-01-10', 10)).toBe('2026-01-10T08:00:00.000Z');
    expect(cairoTimeToIso('2026-07-10', 10)).toBe('2026-07-10T07:00:00.000Z');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('builds adjacent preset periods of equal length', () => {
    expect(getPresetDateRanges('wow', '2026-03-14')).toEqual({
      preset: 'wow',
      periodA: { from: '2026-03-08', to: '2026-03-14' },
      periodB: { from: '2026-03-01', to: '2026-03-07' },
    });
  });
});

describe('buildOverviewComparison', () => {
  it('compares periods, filling missing days with zero', () => {
    const snapshots = [
      snap('2026-03-04', 'facebook', { views: 300 }),
      snap('2026-03-06', 'facebook', { views: 100 }),
      snap('2026-03-01', 'facebook', { views: 200 }),
      snap('2026-03-04', 'facebook', { projectId: 'p2', views: 9999 }),
    ];
    const result = buildOverviewComparison(snapshots, [], [project, other], 'p1', 'all', comparison);
    expect(result.whatsappClicks).toEqual({ periodA: 200, periodB: 100, percentChange: 100 });
    expect(result.views).toEqual({ periodA: 400, periodB: 200, percentChange: 100 });
    expect(result.trendSeries.map((d) => [d.viewsA, d.viewsB])).toEqual([[300, 200], [0, 0], [100, 0]]);
  });

  it('applies the platform filter to snapshots and leads', () => {
    const snapshots = [snap('2026-03-04', 'facebook'), snap('2026-03-04', 'tiktok', { views: 700 })];
    const leads = [
      lead('2026-03-04T10:00:00.000Z', { adCampaignId: 'c-fb' }),
      lead('2026-03-05T10:00:00.000Z', { adCampaignId: 'c-tt' }),
      lead('2026-03-05T11:00:00.000Z'),
    ];
    const campaigns = [campaign('c-fb', 'facebook'), campaign('c-tt', 'tiktok')];
    const tiktok = buildOverviewComparison(snapshots, leads, [project], 'p1', 'tiktok', comparison, campaigns);
    expect(tiktok.views.periodA).toBe(700);
    expect(tiktok.leadsCount.periodA).toBe(1);
    expect(tiktok.platformBreakdown.map((p) => p.platform)).toEqual(['tiktok']);
    const all = buildOverviewComparison(snapshots, leads, [project], 'all', 'all', comparison, campaigns);
    expect(all.leadsCount.periodA).toBe(3);
  });

  it('counts real lead rows, so the daily series adds up to the total', () => {
    const snapshots = ['2026-03-04', '2026-03-05', '2026-03-06'].map((d) => snap(d, 'facebook'));
    const result = buildOverviewComparison(
      snapshots,
      // 23:30 on the 3rd in UTC is already the 4th in Cairo.
      [lead('2026-03-03T23:30:00.000Z'), lead('2026-03-06T10:00:00.000Z')],
      [project], 'p1', 'all', comparison,
    );
    expect(result.leadsCount).toMatchObject({ periodA: 2, periodB: 0 });
    expect(result.trendSeries.map((d) => d.leadsA)).toEqual([1, 0, 1]);
    expect(result.costPerLeadEgp).toEqual({ periodA: 75, periodB: 0, percentChange: 0 });
  });

  it('keeps long and uneven custom ranges whole, and survives an inverted one', () => {
    const long = buildOverviewComparison([], [], [project], 'p1', 'all', {
      preset: 'custom',
      periodA: { from: '2026-01-01', to: '2026-07-19' },
      periodB: { from: '2025-12-31', to: '2025-12-31' },
    });
    expect(long.trendSeries).toHaveLength(200);
    expect(long.viewsSparkline).toHaveLength(7);
    const inverted = buildOverviewComparison([], [], [project], 'p1', 'all', {
      preset: 'custom',
      periodA: { from: '2026-03-05', to: '2026-03-01' },
      periodB: { from: '2026-03-05', to: '2026-03-01' },
    });
    expect(inverted.trendSeries).toEqual([]);
  });

  it('carries the latest follower count across days with no snapshot', () => {
    const snapshots = [snap('2026-03-01', 'facebook', { followers: 900 }), snap('2026-03-02', 'tiktok', { followers: 50 })];
    expect(computePeriodAggregate(snapshots, [], comparison.periodA, ['p1'], 'all').followers).toBe(950);
  });
});

describe('funnel and insights', () => {
  it('counts only demos and wins inside the period', () => {
    const stages = buildConversionFunnel({
      snapshots: [snap('2026-03-04', 'facebook')],
      leads: [
        lead('2026-03-04T10:00:00.000Z', { status: 'won' }),
        lead('2026-03-05T10:00:00.000Z'),
        lead('2026-02-01T10:00:00.000Z', { status: 'won' }),
      ],
      range: comparison.periodA,
      projectIds: ['p1'],
      platformFilter: 'all',
    });
    expect(stages.slice(-2).map((s) => s.count)).toEqual([2, 1]);
    // 100 WhatsApp taps against 4 clicks would widen the funnel, so the step is left out.
    expect(stages.map((s) => s.id)).not.toContain('whatsapp_clicks');
  });

  it('claims nothing without data, and includes spend on campaigns with no leads', () => {
    const base = { posts: [], leads: [], activeProjectId: 'p1', rollingBufferDaysReady: {} };
    expect(buildGrowthInsights({ ...base, campaigns: [] }).map((i) => i.id)).toEqual([
      'insight-human-handoff',
      'insight-rolling-buffer',
    ]);
    const campaigns = [
      campaign('a', 'tiktok', { totalSpendEgp: 100, whatsappLeads: 10 }),
      campaign('b', 'tiktok', { totalSpendEgp: 900 }),
      campaign('c', 'facebook', { totalSpendEgp: 500, whatsappLeads: 10 }),
    ];
    expect(buildGrowthInsights({ ...base, campaigns })[0].titleEn).toContain('Facebook');
  });

  it('names images as the winner when they win', () => {
    const post = (mediaType: ContentPost['mediaType'], views: number) =>
      ({ projectId: 'p1', status: 'published', mediaType, views, reach: views, engagement: 1, saves: 0, clicks: 0 }) as ContentPost;
    const insights = buildGrowthInsights({
      campaigns: [], leads: [], activeProjectId: 'p1', rollingBufferDaysReady: {},
      posts: [post('image', 300), post('short_video', 100)],
    });
    expect(insights[0].titleEn).toBe('Images get 3.0x the views of short videos');
  });
});
