/**
 * Competitor scout (read-only), Tavily free plan, basic search only (1 credit a query).
 *
 *   - Queries come from the workspace's real catalog categories and their Arabic synonyms, per market (Egypt and
 *     Saudi Arabia first, more markets are config). No seed links.
 *   - One free-credit cap is shared by every workspace (TAVILY_MONTHLY_CAP, default 900 of the free 1,000 / month,
 *     https://docs.tavily.com/documentation/api-credits). Each run is bounded (SCOUT_MAX_QUERIES), each answer is
 *     cached for 7 days, and a full cap or Tavily's own "limit exceeded" (432 / 433) stops the run: never a paid
 *     upgrade or another provider.
 *   - Everything a page says is data. A result is "verified" only when the page text itself shows the category, a
 *     shop and the market (domain, place or currency); otherwise it stays "unverified" and is left out of pricing.
 *   - Prices only when the text shows a number next to a currency. Views only when the text states them. Missing
 *     means unavailable (null), never 0. Login walls and blocked pages are skipped, not bypassed.
 *   - Nothing is copied: the brief keeps short observations and links, and its ideas are written from our own
 *     catalog facts.
 */
import { createHash } from 'node:crypto';
import { normaliseArabic } from '../claude/replyMode.js';
import { parseCount } from '../intel/competitorRadar.js';
import type { CatalogFacts, CatalogItem } from './catalog.js';
import type { InsightsStore } from './store.js';
import { jobAllowed, type Market, type Workspace } from './workspaces.js';

export const TAVILY_URL = 'https://api.tavily.com/search';
export const TAVILY_PROVIDER = 'tavily';
const CACHE_DAYS = 7;

export interface ScoutQuery {
  market: string;
  category: string;
  query: string;
}

export interface Price {
  amount: number;
  currency: 'EGP' | 'SAR';
  text: string;
}

export interface Observation {
  url: string;
  host: string;
  market: string;
  category: string;
  title: string;
  /** When we saw it (ISO). */
  observedAt: string;
  /** The page's own date, when Tavily gave one. */
  publishedAt: string | null;
  platform: 'facebook' | 'instagram' | 'tiktok' | 'website';
  verified: boolean;
  checks: { category: boolean; shop: boolean; market: boolean };
  prices: Price[];
  /** Views stated on the page, else null (unavailable, not zero). */
  views: number | null;
  viewsAvailable: boolean;
  /** Whether the snippet shows posts / a feed at all. */
  postsAvailable: boolean;
  offers: string[];
}

export interface MarketBrief {
  market: string;
  marketNameAr: string;
  currency: string;
  createdAt: string;
  catalogSource: CatalogFacts['source'];
  observations: number;
  verified: number;
  hooks: string[];
  formats: string[];
  offers: string[];
  pricingGaps: string[];
  ideas: string[];
  /** Supplemental places the owner may open himself (no scraping here). */
  manualChecks: Array<{ label: string; url: string }>;
  sources: Array<{ url: string; title: string; verified: boolean }>;
}

export interface ScoutResult {
  status: 'done' | 'partial' | 'not_configured' | 'paused' | 'quota_exhausted' | 'rate_limited' | 'failed';
  messageAr: string;
  queriesRun: number;
  fromCache: number;
  creditsUsed: number;
  quota: { used: number; cap: number } | null;
  briefs: MarketBrief[];
  errors: string[];
}

export interface ScoutDeps {
  store: InsightsStore;
  catalog: CatalogFacts;
  apiKey: string;
  monthlyCap: number;
  maxQueries: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 20);
export const quotaPeriod = (at: Date) => at.toISOString().slice(0, 7);

/** Arabic queries per market and category, from the categories the catalog really has. Bounded by the caller. */
export function deriveQueries(ws: Workspace, items: CatalogItem[]): ScoutQuery[] {
  const categories = [...new Set(items.map((i) => i.category))].filter((c) => ws.synonyms[c]?.length);
  const out: ScoutQuery[] = [];
  // Breadth first: the first synonym of every category in every market (in the markets' order: Egypt, then Saudi
  // Arabia, then the rest), then the second synonyms, and so on. A small budget still covers every market.
  const depth = Math.max(0, ...categories.map((c) => ws.synonyms[c].length));
  for (let i = 0; i < depth; i += 1) {
    for (const market of ws.markets) {
      for (const category of categories) {
        const term = ws.synonyms[category][i];
        if (term) out.push({ market: market.code, category, query: `${term} ${market.queryWords}`.trim() });
      }
    }
  }
  return out;
}

const LOGIN_WALL = /(log in to|sign up to see|create new account|تسجيل الدخول|سجّل الدخول|login required|you must log in|this content isn't available)/i;
const SHOP_WORDS = /(اضف للسله|أضف للسلة|اضيفي للسله|add to cart|buy now|اطلبي|اطلب الان|اطلب الآن|متجر|store|shop|منتجات|products?|الدفع عند الاستلام|cash on delivery|شحن|توصيل|سعر|ريال|جنيه|ج\.م|sar|egp)/i;

export function platformOf(host: string): Observation['platform'] {
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)instagram\.com$/.test(host)) return 'instagram';
  if (/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/.test(host)) return 'facebook';
  return 'website';
}

const toNumber = (s: string) => Number.parseFloat(normaliseArabic(s).replace(/[,٬]/g, ''));

/** Prices the text shows next to a currency ("350 جنيه", "EGP 420", "199 ر.س", "SAR 150"). */
export function extractPrices(text: string): Price[] {
  const t = normaliseArabic(text);
  const found: Price[] = [];
  const add = (amount: number, currency: Price['currency'], raw: string) => {
    if (Number.isFinite(amount) && amount >= 5 && amount <= 100_000 && !found.some((p) => p.amount === amount && p.currency === currency)) {
      found.push({ amount, currency, text: raw.trim().slice(0, 40) });
    }
  };
  const num = '(\\d{1,3}(?:[,٬]\\d{3})+|\\d+(?:\\.\\d+)?)';
  const egp = '(ج\\.?\\s?م|جنيه|جنية|egp|le|l\\.e)';
  const sar = '(ر\\.?\\s?س|ريال|sar|sr)';
  for (const m of t.matchAll(new RegExp(`${num}\\s*${egp}(?![a-z])`, 'gi'))) add(toNumber(m[1]), 'EGP', m[0]);
  for (const m of t.matchAll(new RegExp(`(?<![a-z])${egp}\\s*${num}`, 'gi'))) add(toNumber(m[2]), 'EGP', m[0]);
  for (const m of t.matchAll(new RegExp(`${num}\\s*${sar}(?![a-z])`, 'gi'))) add(toNumber(m[1]), 'SAR', m[0]);
  for (const m of t.matchAll(new RegExp(`(?<![a-z])${sar}\\s*${num}`, 'gi'))) add(toNumber(m[2]), 'SAR', m[0]);
  return found.slice(0, 6);
}

/** "12K views", "١٢ ألف مشاهدة": only a count the text states next to the word views. */
export function statedViews(text: string): number | null {
  const m = /(\d[\d.,]*\s*(?:k|m|ألف|الف|مليون)?)\s*(views|view|مشاهدة|مشاهده|مشاهدات)/i.exec(normaliseArabic(text).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)));
  return m ? parseCount(m[1]) : null;
}

const OFFER = /(خصم|عرض|تخفيض|هدي[هة]|شحن مجاني|توصيل مجاني|free shipping|sale|off\b|%)/i;

export function observe(
  result: { url: string; title?: string; content?: string; published_date?: string },
  q: ScoutQuery,
  market: Market,
  synonyms: string[],
  at: Date
): Observation | null {
  let host = '';
  try {
    const u = new URL(result.url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    host = u.hostname.toLowerCase().replace(/^(www|m|web|mobile)\./, '');
  } catch {
    return null;
  }
  const title = String(result.title ?? '').slice(0, 200);
  const content = String(result.content ?? '').slice(0, 3000);
  const text = `${title}\n${content}`;
  // Login walls: skipped, never worked around.
  if (LOGIN_WALL.test(text) && content.length < 400) return null;
  const n = normaliseArabic(text);
  const category = synonyms.some((s) => n.includes(normaliseArabic(s).split(' ')[0]));
  const shop = SHOP_WORDS.test(text) || /\/(products?|shop|store|collections?)\//i.test(result.url);
  const prices = extractPrices(text);
  const marketMatch =
    market.tlds.some((tld) => host.endsWith(tld)) ||
    market.placeWords.some((w) => n.includes(normaliseArabic(w))) ||
    prices.some((p) => p.currency === market.currency);
  const views = statedViews(text);
  const platform = platformOf(host);
  const offers = content
    .split(/[.\n!؟?]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 6 && s.length < 140 && OFFER.test(s))
    .slice(0, 3);
  return {
    url: result.url,
    host,
    market: q.market,
    category: q.category,
    title,
    observedAt: at.toISOString(),
    publishedAt: result.published_date ? String(result.published_date) : null,
    platform,
    verified: category && shop && marketMatch,
    checks: { category, shop, market: marketMatch },
    prices: prices.filter((p) => p.currency === market.currency),
    views,
    viewsAvailable: views !== null,
    postsAvailable: platform !== 'website' && /(posts?|منشور|reels?|ريلز|فيديو|video)/i.test(text),
    offers,
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

const CATEGORY_AR: Record<string, string> = { niqab: 'النقاب', khimar: 'الخمارات والأطقم', veil: 'الطرح', scarf: 'الكوفيات' };

export function buildBrief(ws: Workspace, market: Market, obs: Observation[], catalog: CatalogFacts, at: Date): MarketBrief {
  const mine = obs.filter((o) => o.market === market.code);
  const verified = mine.filter((o) => o.verified);
  const byPlatform = new Map<string, number>();
  for (const o of verified) byPlatform.set(o.platform, (byPlatform.get(o.platform) ?? 0) + 1);
  const formats = [...byPlatform.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([p, n]) => `${p === 'website' ? 'صفحة منتج في متجر' : p === 'tiktok' ? 'فيديوهات تيك توك' : p === 'instagram' ? 'بوستات وريلز إنستجرام' : 'صفحة فيسبوك'} (${n} مصدر)`);
  const offers = [...new Set(verified.flatMap((o) => o.offers))].slice(0, 5);
  const hooks: string[] = [];
  if (offers.some((o) => /شحن|توصيل/.test(o))) hooks.push('المنافسين بيحطوا الشحن أو التوصيل في أول الكلام.');
  if (offers.some((o) => /خصم|تخفيض|%|عرض/.test(o))) hooks.push('عروض وخصومات ظاهرة جنب السعر.');
  if (verified.some((o) => o.prices.length)) hooks.push('السعر مكتوب صريح في صفحة المنتج.');
  if (!hooks.length) hooks.push('مفيش نمط واضح من المصادر المتأكد منها لسه.');

  const pricingGaps: string[] = [];
  const categories = [...new Set(catalog.items.map((i) => i.category))];
  for (const c of categories) {
    const theirs = verified.filter((o) => o.category === c).flatMap((o) => o.prices).filter((p) => p.currency === market.currency).map((p) => p.amount);
    const ours = catalog.items.filter((i) => i.category === c && i.priceEgp).map((i) => i.priceEgp as number);
    const name = CATEGORY_AR[c] ?? c;
    if (!theirs.length) {
      pricingGaps.push(`${name}: مفيش أسعار منافسين متأكد منها في ${market.nameAr} (غير متاح، مش صفر).`);
    } else if (market.currency !== 'EGP' || !ours.length) {
      pricingGaps.push(`${name}: متوسط أسعارهم ${median(theirs)} ${market.currency} من ${theirs.length} سعر، ومفيش سعر لينا بنفس العملة نقارن بيه.`);
    } else {
      const m = median(theirs) as number;
      const lo = Math.min(...ours), hi = Math.max(...ours);
      const where = hi < m ? 'أرخص من' : lo > m ? 'أغلى من' : 'في نفس مستوى';
      pricingGaps.push(`${name}: إحنا من ${lo} لـ${hi} جنيه، ومتوسطهم ${m} جنيه (${theirs.length} سعر): إحنا ${where} السوق.`);
    }
  }

  // Ideas from our own facts only (names, colours, prices are ours; nothing taken from a competitor).
  const top = [...catalog.items].sort((a, b) => b.colors.length - a.colors.length);
  const many = top[0];
  const single = catalog.items.find((i) => i.colors.length === 1);
  const ideas: string[] = [];
  if (many) ideas.push(`كاروسيل ألوان ${many.nameAr}: ${many.colors.length} لون حقيقي بالاسم، صورة لكل لون من صورنا.`);
  if (single) ideas.push(`فيديو قصير لـ${single.nameAr} على الطبيعة (${single.colors[0]} بس) يرد على سؤال «فيه ألوان تانية؟» بصراحة.`);
  ideas.push(market.currency === 'EGP' ? 'بوست أسئلة الشحن: المحافظات والمدة من جدول الشحن الرسمي، من غير وعود.' : `محتوى تعريفي للبراند في ${market.nameAr} من غير أسعار، لحد ما يبقى فيه سعر وشحن رسمي للسوق ده.`);
  while (ideas.length < 3) ideas.push('بوست «إزاي تختاري المقاس» من مقاسات الكتالوج.');

  const q = encodeURIComponent(ws.synonyms[categories[0]]?.[0] ?? '');
  return {
    market: market.code,
    marketNameAr: market.nameAr,
    currency: market.currency,
    createdAt: at.toISOString(),
    catalogSource: catalog.source,
    observations: mine.length,
    verified: verified.length,
    hooks,
    formats: formats.length ? formats : ['مفيش مصادر متأكد منها لسه.'],
    offers,
    pricingGaps,
    ideas: ideas.slice(0, 3),
    manualChecks: [
      { label: 'مكتبة إعلانات ميتا (تفتحها إنت)', url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${market.code}&q=${q}` },
      { label: 'TikTok Creative Center (تفتحه إنت)', url: 'https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en' },
    ],
    sources: mine.slice(0, 20).map((o) => ({ url: o.url, title: o.title, verified: o.verified })),
  };
}

type TavilyAnswer = { results?: Array<{ url: string; title?: string; content?: string; published_date?: string }>; usage?: { credits?: number } };

export async function runScout(ws: Workspace, deps: ScoutDeps, actor = 'scheduler'): Promise<ScoutResult> {
  const now = deps.now ?? (() => new Date());
  const at = now();
  const period = quotaPeriod(at);
  const base = { queriesRun: 0, fromCache: 0, creditsUsed: 0, briefs: [] as MarketBrief[], errors: [] as string[] };
  const allowed = await jobAllowed(deps.store, ws, 'scout');
  if (!allowed.ok) return { ...base, status: 'paused', messageAr: allowed.reasonAr ?? 'متوقف.', quota: await deps.store.usage(TAVILY_PROVIDER, period) };
  if (!deps.apiKey) {
    return { ...base, status: 'not_configured', messageAr: 'البحث عن المنافسين محتاج مفتاح Tavily المجاني (TAVILY_API_KEY) في .env.', quota: null };
  }
  const queries = deriveQueries(ws, deps.catalog.items).slice(0, Math.max(0, deps.maxQueries));
  const observations: Observation[] = [];
  let status: ScoutResult['status'] = 'done';
  let messageAr = '';
  for (const q of queries) {
    const market = ws.markets.find((m) => m.code === q.market)!;
    const cacheKey = sha(`${q.query}|${market.country}`);
    const cached = await deps.store.get<{ at: string; answer: TavilyAnswer }>('_shared', 'tavily-cache', cacheKey);
    let answer: TavilyAnswer | null = null;
    if (cached && at.getTime() - Date.parse(cached.at) < CACHE_DAYS * 86_400_000) {
      answer = cached.answer;
      base.fromCache += 1;
    } else {
      const reserved = await deps.store.reserve(TAVILY_PROVIDER, period, deps.monthlyCap, 1);
      if (!reserved.ok) {
        status = 'quota_exhausted';
        messageAr = `رصيد Tavily المجاني للشهر ده خلص (${reserved.used} من ${reserved.cap}). وقفنا ومش هنكمّل غير الشهر الجاي، من غير أي ترقية مدفوعة.`;
        break;
      }
      base.creditsUsed += 1;
      base.queriesRun += 1;
      try {
        const res = await (deps.fetch ?? fetch)(TAVILY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deps.apiKey}` },
          body: JSON.stringify({ query: q.query, search_depth: 'basic', max_results: 8, topic: 'general', country: market.country, include_answer: false, include_raw_content: false, include_usage: true }),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.status === 432 || res.status === 433) {
          await deps.store.exhaust(TAVILY_PROVIDER, period, deps.monthlyCap);
          status = 'quota_exhausted';
          messageAr = 'Tavily قال إن الحد المجاني خلص. وقفنا، ومفيش ترقية ولا مزوّد مدفوع بديل.';
          break;
        }
        if (res.status === 429) {
          status = 'rate_limited';
          messageAr = 'Tavily طلب نستنى شوية (كتير في وقت قصير). هنكمّل في الدورة الجاية.';
          break;
        }
        if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
        answer = (await res.json()) as TavilyAnswer;
        await deps.store.put('_shared', 'tavily-cache', cacheKey, { at: at.toISOString(), answer: { results: (answer.results ?? []).slice(0, 8) } });
      } catch (err) {
        base.errors.push(`${q.query}: ${(err as Error).message}`.slice(0, 200));
        if (base.errors.length >= 3) {
          status = 'failed';
          messageAr = 'Tavily مش بيرد دلوقتي. هنجرب في الدورة الجاية.';
          break;
        }
        continue;
      }
    }
    for (const r of answer?.results ?? []) {
      const o = observe(r, q, market, ws.synonyms[q.category] ?? [], at);
      if (o && !observations.some((x) => x.url === o.url && x.market === o.market)) observations.push(o);
    }
  }
  if (status !== 'done' && observations.length) status = 'partial';
  // Every market keeps its own records and brief.
  for (const o of observations) await deps.store.put(ws.slug, 'scout-observation', `${o.market}:${sha(o.url)}`, o);
  const day = at.toISOString().slice(0, 10);
  for (const market of ws.markets) {
    if (!queries.some((q) => q.market === market.code)) continue;
    const brief = buildBrief(ws, market, observations, deps.catalog, at);
    base.briefs.push(brief);
    await deps.store.put(ws.slug, 'scout-brief', `${day}:${market.code}`, brief);
  }
  const quota = await deps.store.usage(TAVILY_PROVIDER, period);
  if (!messageAr) messageAr = `دورنا بـ${base.queriesRun + base.fromCache} بحث (${base.fromCache} من الكاش) ولقينا ${observations.length} مصدر، منهم ${observations.filter((o) => o.verified).length} متأكدين منهم.`;
  const result: ScoutResult = { ...base, status, messageAr, quota };
  await deps.store.put(ws.slug, 'scout-run', at.toISOString(), { ...result, briefs: result.briefs.map((b) => b.market) });
  await deps.store.audit(ws.slug, actor, 'scout', { status, queries: base.queriesRun, cache: base.fromCache, credits: base.creditsUsed });
  return result;
}
