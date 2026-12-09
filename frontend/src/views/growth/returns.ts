import type { ContentPost, DemoStoreState, PaidAdCampaign, Project } from '../../types/domain';
import { addDays } from '../../data/dates';
import { cairoDay } from '../../lib/format';

export const BOOST_MIN = 1.8;
export const BOOST_DAYS = 4;
export const REST_DAYS = 30;
/** A baseline from fewer posts than this is noise. */
const MIN_PEERS = 3;

export function estimateReturns({ spend, leads, dealValue, closeRatePct }: { spend: number; leads: number; dealValue: number; closeRatePct: number }) {
  const value = Number.isFinite(dealValue) && dealValue > 0 ? dealValue : 0;
  const perLead = value * (closeRatePct / 100);
  // Rounded to what the screen shows, so deals x value always equals the revenue beside it.
  const deals = Math.round(leads * closeRatePct / 10) / 10;
  const revenue = deals * value;
  return {
    deals,
    revenue,
    net: revenue - spend,
    roas: spend > 0 && value > 0 ? revenue / spend : null,
    costPerLead: spend > 0 && leads > 0 ? spend / leads : null,
    breakEvenLeads: perLead > 0 ? Math.ceil(spend / perLead) : null,
  };
}

/**
 * What the ads cost and brought back in the last `days` days. Spend and leads are recorded; the rest is
 * an estimate from the value of one sale and how many leads buy (recorded share, or 20%).
 */
export function adMoney(state: DemoStoreState, brand: Project, days: number, deal = brand.avgDealValueEgp ?? 0, pickedRate?: number) {
  const today = cairoDay();
  const from = addDays(today, 1 - days);
  const inRange = (day: string) => day >= from && day <= today;
  const spend = state.snapshots.filter((s) => s.projectId === brand.id && inRange(s.snapshotDate)).reduce((n, s) => n + s.spendEgp, 0);
  const leads = state.leads.filter((l) => l.projectId === brand.id && inRange(cairoDay(l.createdAt)));
  const won = leads.filter((l) => l.status === 'won').length;
  const recorded = leads.length ? Math.round((won / leads.length) * 100) : 0;
  const rate = pickedRate ?? (recorded > 0 ? Math.min(60, recorded) : 20);
  return { spend, leads: leads.length, won, rate, deal, ...estimateReturns({ spend, leads: leads.length, dealValue: deal, closeRatePct: rate }) };
}

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / (values.length || 1);
const publishedOf = (posts: ContentPost[], projectId: string) => posts.filter((p) => p.projectId === projectId && p.status === 'published' && p.views > 0);

/**
 * Each unpaid post is compared with the average of the OTHER unpaid posts: boosted posts carry paid
 * views, and counting the post itself would raise the bar it has to clear.
 */
export function findWinners(posts: ContentPost[], campaigns: PaidAdCampaign[], projectId: string) {
  const unpaid = publishedOf(posts, projectId).filter((p) => !p.isBoosted);
  const enough = unpaid.length > MIN_PEERS;
  const budgets = campaigns.filter((c) => c.projectId === projectId && c.dailyBudgetEgp > 0).map((c) => c.dailyBudgetEgp);
  // Half the usual daily budget, in tens, as a test.
  const dailyEgp = budgets.length ? Math.max(100, Math.round(mean(budgets) / 20) * 10) : 150;
  const ranked = unpaid
    .map((post) => {
      const baseline = mean(unpaid.filter((p) => p.id !== post.id).map((p) => p.views));
      return { post, baseline, ratio: baseline > 0 ? post.views / baseline : 0, dailyEgp, fromCampaigns: budgets.length > 0 };
    })
    .sort((a, b) => b.ratio - a.ratio);
  return { winners: enough ? ranked.filter((r) => r.ratio >= BOOST_MIN) : [], best: ranked[0], enough };
}

/** Posts above the brand's average views, rested for REST_DAYS. Ready ones first, then by date. */
export function findEvergreen(posts: ContentPost[], projectId: string, today: string) {
  const published = publishedOf(posts, projectId);
  if (published.length < MIN_PEERS) return [];
  const avg = mean(published.map((p) => p.views));
  return published
    .filter((p) => p.views > avg)
    .map((post) => {
      const readyOn = addDays(cairoDay(post.publishedAt ?? post.scheduledFor), REST_DAYS);
      return { post, readyOn, ready: readyOn <= today };
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (a.ready ? b.post.views - a.post.views : a.readyOn.localeCompare(b.readyOn)))
    .slice(0, 5);
}
