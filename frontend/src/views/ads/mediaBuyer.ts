/**
 * The media buyer: reads every running ad of one project and decides what to change.
 * Pure and shared: the backend runs the same file (copied to backend/src/repo/mediaBuyer.engine.ts by sql/sync.mjs).
 *
 * The rule of thumb a good media buyer follows:
 *   1. Know what one customer may cost: a share of what a customer brings (deal value x how many buy).
 *   2. Let a new ad learn: judge it only after it spent about twice that.
 *   3. Feed what works (+20%), starve what costs too much (-30%), stop what brings nobody.
 *   4. Change an ad at most once every 3 days, so Facebook's delivery can settle.
 *   5. Never pass the monthly budget.
 *   6. A post that does great for free is the best ad you can buy: boost it.
 */
import type { BuyerActionKind, ContentPost, DailyAnalyticsSnapshot, MediaBuyerAction, MediaBuyerMode, PaidAdCampaign, Project, WhatsAppLead } from '../../types/domain';

export const BUYER = {
  /** Meta refuses most daily budgets under about 1 USD. */
  minDailyEgp: 50,
  stepUp: 0.2,
  stepDown: 0.3,
  restDays: 3,
  /** A customer may cost at most this share of what it earns, so ads pay back 3x. */
  profitShare: 1 / 3,
  /** Used until enough customers were recorded to know how many buy. */
  defaultCloseRatePct: 20,
  boostRatio: 1.8,
  boostDays: 4,
  staleDays: 21,
} as const;

export interface BuyerDecision {
  /** One open action per key, so the daily run updates instead of repeating. */
  key: string;
  kind: BuyerActionKind;
  campaignId: string | null;
  postId: string | null;
  currentDailyEgp: number | null;
  proposedDailyEgp: number | null;
  automatic: boolean;
  title: string;
  reason: string;
}

export interface BuyerPlan {
  /** Most one customer may cost, in EGP. null = not enough data yet. */
  target: number | null;
  /** How `target` was found: from the value of a sale, or from what customers usually cost. */
  targetFrom: 'profit' | 'usual' | null;
  /** What the running ads will spend this month at their (new) budgets, in EGP. */
  monthForecastEgp: number;
  decisions: BuyerDecision[];
}

export interface BuyerInput {
  project: Project;
  campaigns: PaidAdCampaign[];
  posts: ContentPost[];
  leads: WhatsAppLead[];
  /** YYYY-MM-DD, Cairo. */
  today: string;
  spentThisMonthEgp: number;
  /** Campaigns changed in the last BUYER.restDays days. */
  recentlyChanged: ReadonlySet<string>;
}

const egp = (n: number) => `${Math.round(n).toLocaleString('en-US')} ج.م`;
const money = (n: number) => Math.max(BUYER.minDailyEgp, Math.round(n / 10) * 10);
const dayNumber = (isoDate: string) => Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const daysInMonthLeft = (today: string) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate() - d + 1;
};
/** Names are often English inside an Arabic sentence: isolate them so the line reads in the right order. */
const quote = (name: string) => `⁨"${name.length > 48 ? `${name.slice(0, 47)}…` : name}"⁩`;

/** Share of customers that bought, from the project's own record when there is one. */
export function closeRatePct(leads: WhatsAppLead[]): number {
  if (leads.length < 10) return BUYER.defaultCloseRatePct;
  const won = leads.filter((l) => l.status === 'won' || l.dealReady).length;
  return won > 0 ? Math.min(60, Math.round((won / leads.length) * 100)) : BUYER.defaultCloseRatePct;
}

export function targetCostPerCustomer(project: Project, campaigns: PaidAdCampaign[], leads: WhatsAppLead[]): Pick<BuyerPlan, 'target' | 'targetFrom'> {
  const deal = project.avgDealValueEgp ?? 0;
  if (deal > 0) return { target: Math.max(10, Math.round(deal * (closeRatePct(leads) / 100) * BUYER.profitShare)), targetFrom: 'profit' };
  const spend = campaigns.reduce((n, c) => n + c.totalSpendEgp, 0);
  const customers = campaigns.reduce((n, c) => n + c.whatsappLeads, 0);
  return customers >= 5 ? { target: Math.round(spend / customers), targetFrom: 'usual' } : { target: null, targetFrom: null };
}

export function planMediaBuys(input: BuyerInput): BuyerPlan {
  const { project, today, recentlyChanged } = input;
  const campaigns = input.campaigns.filter((c) => c.projectId === project.id);
  const leads = input.leads.filter((l) => l.projectId === project.id);
  const { target, targetFrom } = targetCostPerCustomer(project, campaigns, leads);
  const active = campaigns.filter((c) => c.status === 'active');
  const decisions = new Map<string, BuyerDecision>();
  const add = (d: Omit<BuyerDecision, 'key' | 'postId'> & { postId?: string | null }) => {
    const key = `${d.campaignId ? 'ad' : 'post'}:${d.campaignId ?? d.postId}`;
    decisions.set(key, { postId: null, ...d, key });
  };

  // 1-4: judge each ad that brings WhatsApp customers.
  if (target !== null) {
    for (const c of active) {
      if (c.objective !== 'whatsapp_leads' || recentlyChanged.has(c.id)) continue;
      const spend = c.totalSpendEgp;
      const customers = c.whatsappLeads;
      if (spend < target * 2) continue; // still learning
      const cost = customers > 0 ? spend / customers : null;
      const base = { campaignId: c.id, currentDailyEgp: c.dailyBudgetEgp };
      if (cost === null || cost > target * 2.5) {
        add({
          ...base, kind: 'pause', proposedDailyEgp: 0, automatic: true,
          title: `وقّف إعلان ${quote(c.campaignName)}`,
          reason: cost === null
            ? `صرف ${egp(spend)} ومجابش ولا عميل.`
            : `العميل منه بيكلفك ${egp(cost)}، أغلى بكتير من ${egp(target)} اللي تكسب منها.`,
        });
      } else if (cost > target * 1.5) {
        add({
          ...base, kind: 'scale_down', proposedDailyEgp: money(c.dailyBudgetEgp * (1 - BUYER.stepDown)), automatic: true,
          title: `قلّل الصرف على ${quote(c.campaignName)}`,
          reason: `العميل منه بيكلفك ${egp(cost)}، أغلى من ${egp(target)}. نقلل لحد ما يتحسن.`,
        });
      } else if (cost <= target * 0.7 && customers >= 5) {
        add({
          ...base, kind: 'scale_up', proposedDailyEgp: money(c.dailyBudgetEgp * (1 + BUYER.stepUp)), automatic: true,
          title: `زوّد الصرف على ${quote(c.campaignName)}`,
          reason: `العميل منه بيكلفك ${egp(cost)} بس، أرخص من ${egp(target)}. نزود عشان يجيب عملاء أكتر.`,
        });
      } else if (dayNumber(today) - dayNumber(c.startDate) >= BUYER.staleDays && cost > target * 0.9) {
        add({
          ...base, kind: 'new_creative', proposedDailyEgp: null, automatic: false,
          title: `جهّز صورة أو فيديو جديد لـ ${quote(c.campaignName)}`,
          reason: `شغال بقاله ${Math.round(dayNumber(today) - dayNumber(c.startDate))} يوم، والناس بدأت تزهق من نفس الشكل.`,
        });
      }
    }
  }

  // 6: the post that did best for free this week.
  const published = input.posts.filter((p) => p.projectId === project.id && p.status === 'published' && !p.isBoosted && p.views > 0);
  if (published.length > 4) {
    const recent = published.filter((p) => p.publishedAt && dayNumber(today) - dayNumber(p.publishedAt) <= 7);
    const ranked = recent
      .map((p) => {
        const others = published.filter((x) => x.id !== p.id);
        const usual = others.reduce((n, x) => n + x.views, 0) / others.length;
        return { post: p, ratio: usual > 0 ? p.views / usual : 0 };
      })
      .sort((a, b) => b.ratio - a.ratio);
    const best = ranked[0];
    if (best && best.ratio >= BUYER.boostRatio) {
      const budgets = active.map((c) => c.dailyBudgetEgp);
      const daily = money(budgets.length ? budgets.reduce((n, b) => n + b, 0) / budgets.length / 2 : 150);
      add({
        kind: 'boost_post', campaignId: null, postId: best.post.id, currentDailyEgp: null, proposedDailyEgp: daily, automatic: false,
        title: `موّل بوست ${quote(best.post.title)}`,
        reason: `جاب ${best.ratio.toFixed(1)} أضعاف مشاهداتك العادية من غير فلوس. ${BUYER.boostDays} أيام بـ ${egp(daily)} في اليوم هيوصّله لناس أكتر.`,
      });
    }
  }

  // 5: the monthly budget wins over everything above.
  const dailyAfter = (list: Map<string, BuyerDecision>) =>
    active.reduce((n, c) => {
      const d = list.get(`ad:${c.id}`);
      return n + (d && d.proposedDailyEgp !== null ? d.proposedDailyEgp : c.dailyBudgetEgp);
    }, 0);
  const left = daysInMonthLeft(today);
  const limit = project.adMonthlyBudgetEgp ?? 0;
  const forecast = () => input.spentThisMonthEgp + dailyAfter(decisions) * left;
  if (limit > 0 && forecast() > limit) {
    for (const [key, d] of decisions) if (d.kind === 'scale_up' || d.kind === 'boost_post') decisions.delete(key);
  }
  if (limit > 0 && forecast() > limit) {
    const allowedDaily = Math.max(0, (limit - input.spentThisMonthEgp) / left);
    const factor = allowedDaily / Math.max(1, dailyAfter(decisions));
    for (const c of active) {
      const current = decisions.get(`ad:${c.id}`);
      if (current?.kind === 'pause') continue;
      const budget = current?.proposedDailyEgp ?? c.dailyBudgetEgp;
      // Rounded down: rounding up could pass the limit.
      const next = Math.floor((budget * factor) / 10) * 10;
      const reason = `عشان متعديش ميزانية الشهر (${egp(limit)}). صرفت ${egp(input.spentThisMonthEgp)} لحد النهارده.`;
      if (next < BUYER.minDailyEgp) {
        add({ kind: 'pause', campaignId: c.id, currentDailyEgp: c.dailyBudgetEgp, proposedDailyEgp: 0, automatic: true, title: `وقّف إعلان ${quote(c.campaignName)}`, reason });
      } else if (next < c.dailyBudgetEgp) {
        add({ kind: 'scale_down', campaignId: c.id, currentDailyEgp: c.dailyBudgetEgp, proposedDailyEgp: next, automatic: true, title: `قلّل الصرف على ${quote(c.campaignName)}`, reason });
      }
    }
  } else if (limit > 0) {
    // A boost has to fit too.
    for (const [key, d] of decisions) {
      if (d.kind === 'boost_post' && forecast() + (d.proposedDailyEgp ?? 0) * BUYER.boostDays > limit) decisions.delete(key);
    }
  }

  return { target, targetFrom, monthForecastEgp: Math.round(forecast()), decisions: [...decisions.values()] };
}

// ---- Shared bookkeeping (the demo repository uses these directly; the backend does the same in SQL) ----


export const monthStart = (today: string) => `${today.slice(0, 7)}-01`;

export function spentThisMonth(snapshots: DailyAnalyticsSnapshot[], projectId: string, today: string): number {
  const from = monthStart(today);
  return snapshots.filter((s) => s.projectId === projectId && s.snapshotDate >= from && s.snapshotDate <= today).reduce((n, s) => n + s.spendEgp, 0);
}

/** Campaigns the buyer changed less than BUYER.restDays days ago. */
export function recentlyChanged(actions: MediaBuyerAction[], now = Date.now()): Set<string> {
  const since = now - BUYER.restDays * 86_400_000;
  return new Set(
    actions.filter((a) => a.status === 'applied' && a.campaignId && a.appliedAt && Date.parse(a.appliedAt) > since).map((a) => a.campaignId!),
  );
}

export const isOpen = (a: MediaBuyerAction) => a.status === 'proposed' || a.status === 'approved';
const keyOf = (a: Pick<MediaBuyerAction, 'campaignId' | 'postId'>) => `${a.campaignId ? 'ad' : 'post'}:${a.campaignId ?? a.postId}`;

/**
 * Today's plan merged into the stored actions of one project: an open action for the same ad or post is
 * updated, suggestions that are no longer right are withdrawn, new ones are added. In 'auto' mode the
 * automatic ones start approved.
 */
export function mergePlan(
  actions: MediaBuyerAction[],
  projectId: string,
  decisions: BuyerDecision[],
  mode: MediaBuyerMode,
  nowIso: string,
  newId: () => string,
): MediaBuyerAction[] {
  const wanted = new Map(decisions.map((d) => [d.key, d]));
  const next: MediaBuyerAction[] = [];
  for (const a of actions) {
    if (a.projectId !== projectId || a.status !== 'proposed') {
      next.push(a);
      continue;
    }
    const d = wanted.get(keyOf(a));
    if (d && d.kind === a.kind) {
      next.push({ ...a, title: d.title, reason: d.reason, currentDailyEgp: d.currentDailyEgp, proposedDailyEgp: d.proposedDailyEgp });
      wanted.delete(d.key);
    } else {
      next.push({ ...a, status: 'dismissed', decidedAt: nowIso, error: 'مبقاش لازم' });
    }
  }
  const stillOpen = new Set(next.filter((a) => a.projectId === projectId && isOpen(a)).map(keyOf));
  for (const d of wanted.values()) {
    if (stillOpen.has(d.key)) continue;
    const auto = mode === 'auto' && d.automatic;
    next.unshift({
      id: newId(), projectId, campaignId: d.campaignId, postId: d.postId, kind: d.kind,
      status: auto ? 'approved' : 'proposed', title: d.title, reason: d.reason,
      currentDailyEgp: d.currentDailyEgp, proposedDailyEgp: d.proposedDailyEgp, automatic: d.automatic,
      createdAt: nowIso, decidedAt: auto ? nowIso : null, appliedAt: null, error: null,
    });
  }
  return next;
}

/** What a budget change or a stop does to the ad itself. */
export function applyToCampaign<C extends { id: string; dailyBudgetEgp: number; status: string }>(campaign: C, action: MediaBuyerAction): C {
  if (action.campaignId !== campaign.id) return campaign;
  if (action.kind === 'pause') return { ...campaign, status: 'paused' };
  if ((action.kind === 'scale_up' || action.kind === 'scale_down') && action.proposedDailyEgp !== null) {
    return { ...campaign, dailyBudgetEgp: action.proposedDailyEgp };
  }
  return campaign;
}
