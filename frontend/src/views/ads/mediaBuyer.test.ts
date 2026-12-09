import { describe, expect, it } from 'vitest';
import type { ContentPost, MediaBuyerAction, PaidAdCampaign, Project, WhatsAppLead } from '../../types/domain';
import { applyToCampaign, BUYER, mergePlan, planMediaBuys, recentlyChanged, type BuyerInput } from './mediaBuyer';

const TODAY = '2026-12-10';
// 1,500 EGP sale, 20% buy (default), a third of it: one customer may cost 100 EGP.
const project = { id: 'p', avgDealValueEgp: 1500, adMonthlyBudgetEgp: 0, mediaBuyerMode: 'suggest' } as Project;
const ad = (over: Partial<PaidAdCampaign>): PaidAdCampaign => ({
  id: 'c', projectId: 'p', platform: 'facebook', campaignName: 'Ad', objective: 'whatsapp_leads', status: 'active', isBoostedPost: false,
  startDate: '2026-12-01', endDate: null, dailyBudgetEgp: 300, totalSpendEgp: 0, impressions: 0, reach: 0, clicks: 0, whatsappLeads: 0,
  performanceNotes: '', updatedAt: '', ...over,
});
const plan = (over: Partial<BuyerInput>) =>
  planMediaBuys({ project, campaigns: [], posts: [], leads: [] as WhatsAppLead[], today: TODAY, spentThisMonthEgp: 0, recentlyChanged: new Set(), ...over });
const kinds = (p: ReturnType<typeof plan>) => p.decisions.map((d) => [d.campaignId ?? d.postId, d.kind, d.proposedDailyEgp]);

describe('media buyer rules', () => {
  it('knows what one customer may cost', () => {
    expect(plan({}).target).toBe(100);
    expect(plan({ project: { ...project, avgDealValueEgp: 0 }, campaigns: [ad({ totalSpendEgp: 700, whatsappLeads: 10 })] }).target).toBe(70);
    expect(plan({ project: { ...project, avgDealValueEgp: 0 } }).target).toBeNull();
  });

  it('lets a new ad learn, then feeds the cheap one, starves the dear one and stops the useless one', () => {
    const p = plan({
      campaigns: [
        ad({ id: 'new', totalSpendEgp: 150, whatsappLeads: 0 }),
        ad({ id: 'cheap', totalSpendEgp: 3000, whatsappLeads: 60 }),
        ad({ id: 'dear', totalSpendEgp: 3000, whatsappLeads: 17 }),
        ad({ id: 'none', totalSpendEgp: 400, whatsappLeads: 0 }),
        ad({ id: 'awful', totalSpendEgp: 3000, whatsappLeads: 10 }),
      ],
    });
    expect(kinds(p)).toEqual([
      ['cheap', 'scale_up', 360],
      ['dear', 'scale_down', 210],
      ['none', 'pause', 0],
      ['awful', 'pause', 0],
    ]);
    expect(p.decisions.every((d) => d.automatic)).toBe(true);
  });

  it('touches an ad at most once every few days', () => {
    expect(plan({ campaigns: [ad({ totalSpendEgp: 400 })], recentlyChanged: new Set(['c']) }).decisions).toEqual([]);
    const applied = { status: 'applied', campaignId: 'c', appliedAt: new Date(Date.now() - (BUYER.restDays - 1) * 86_400_000).toISOString() } as MediaBuyerAction;
    expect(recentlyChanged([applied]).has('c')).toBe(true);
    expect(recentlyChanged([{ ...applied, appliedAt: '2020-01-01T00:00:00Z' }]).size).toBe(0);
  });

  it('never plans past the monthly budget', () => {
    // 22 days left including today: 2 x 300 a day = 13,200 more.
    const campaigns = [ad({ id: 'a', totalSpendEgp: 3000, whatsappLeads: 60 }), ad({ id: 'b', totalSpendEgp: 1000, whatsappLeads: 12 })];
    const roomy = plan({ project: { ...project, adMonthlyBudgetEgp: 30000 }, campaigns, spentThisMonthEgp: 5000 });
    expect(kinds(roomy)).toEqual([['a', 'scale_up', 360]]);
    const tight = plan({ project: { ...project, adMonthlyBudgetEgp: 15000 }, campaigns, spentThisMonthEgp: 5000 });
    expect(kinds(tight)).toEqual([['a', 'scale_down', 220], ['b', 'scale_down', 220]]);
    expect(tight.monthForecastEgp).toBeLessThanOrEqual(15000);
    expect(tight.decisions[0].reason).toContain('ميزانية الشهر');
  });

  it('suggests boosting this week’s free winner, never on its own', () => {
    const post = (id: string, views: number, daysAgo: number) =>
      ({ id, projectId: 'p', status: 'published', isBoosted: false, views, title: id, publishedAt: `2026-12-${String(10 - daysAgo).padStart(2, '0')}T10:00:00Z` }) as ContentPost;
    const posts = [post('w', 9000, 2), post('a', 2000, 20), post('b', 2100, 15), post('c', 1900, 12), post('d', 2000, 9)];
    const p = plan({ posts, campaigns: [ad({ totalSpendEgp: 100 })] });
    expect(kinds(p)).toEqual([['w', 'boost_post', 150]]);
    expect(p.decisions[0].automatic).toBe(false);
  });
});

describe('media buyer bookkeeping', () => {
  const decision = (key: string, kind: 'pause' | 'scale_up') => ({
    key, kind, campaignId: key.slice(3), postId: null, currentDailyEgp: 300, proposedDailyEgp: kind === 'pause' ? 0 : 360, automatic: true, title: key, reason: 'r',
  });
  let n = 0;
  const id = () => `id${++n}`;

  it('updates, withdraws and adds; in auto mode the automatic ones start approved', () => {
    const first = mergePlan([], 'p', [decision('ad:x', 'pause'), decision('ad:y', 'scale_up')], 'suggest', 'now', id);
    expect(first.map((a) => [a.campaignId, a.status])).toEqual([['y', 'proposed'], ['x', 'proposed']]);
    const second = mergePlan(first, 'p', [decision('ad:y', 'scale_up'), decision('ad:z', 'pause')], 'auto', 'later', id);
    expect(second.map((a) => [a.campaignId, a.status])).toEqual([['z', 'approved'], ['y', 'proposed'], ['x', 'dismissed']]);
  });

  it('applies budget changes and stops to the ad', () => {
    const [up] = mergePlan([], 'p', [decision('ad:c', 'scale_up')], 'suggest', 'now', id);
    const c = ad({});
    expect(applyToCampaign(c, up).dailyBudgetEgp).toBe(360);
    expect(applyToCampaign(c, { ...up, kind: 'pause' }).status).toBe('paused');
    expect(applyToCampaign({ ...c, id: 'other' }, up)).toEqual({ ...c, id: 'other' });
  });
});
