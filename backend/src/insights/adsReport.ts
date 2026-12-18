/**
 * Media buyer report (read-only, zero spend): a Meta Ads Manager CSV export plus the store's orders CSV.
 *
 * Meta's own purchase count is kept apart from the orders that were really delivered. Cancellations, returns,
 * cash on delivery and the gap between Meta's count and the store's are shown as they are. Contribution and
 * break-even ROAS appear only when every cost input is known and the margin before ads is positive; otherwise
 * the report says what is missing. Nothing here talks to Meta or changes an ad (ads_read at most, never
 * ads_management), and no figure is a promise.
 */
import type { CostInputs } from './workspaces.js';

/** RFC 4180-style CSV (quotes, doubled quotes, commas and new lines inside quotes, a BOM). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = String(text ?? '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '' || v.trim() === '-') return null;
  const n = Number(v.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const pick = (row: Record<string, string>, re: RegExp) => {
  const key = Object.keys(row).find((k) => re.test(k));
  return key === undefined ? undefined : row[key];
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export interface MetaTotals {
  rows: number;
  spendEgp: number;
  currency: string;
  /** Meta's own count and value (its attribution window), null when the export has no such column. */
  metaPurchases: number | null;
  metaPurchaseValueEgp: number | null;
  campaigns: string[];
  ads: Array<{ name: string; spendEgp: number; metaPurchases: number | null }>;
  dateRange: { from: string | null; to: string | null };
}

export function readMetaCsv(text: string): MetaTotals {
  const rows = parseCsv(text);
  let spend = 0, purchases: number | null = null, value: number | null = null;
  const campaigns = new Set<string>();
  const ads: MetaTotals['ads'] = [];
  let from: string | null = null, to: string | null = null;
  let currency = 'EGP';
  for (const r of rows) {
    const spendKey = Object.keys(r).find((k) => /amount spent|المبلغ (الذي تم|المنفق)|spend/i.test(k));
    const m = spendKey ? /\(([A-Z]{3})\)/.exec(spendKey) : null;
    if (m) currency = m[1];
    const s = num(spendKey ? r[spendKey] : undefined) ?? 0;
    const p = num(pick(r, /^(purchases|website purchases|عمليات الشراء|المشتريات)$/i));
    const v = num(pick(r, /purchase.*(conversion )?value|قيمة.*الشراء/i));
    spend += s;
    if (p !== null) purchases = (purchases ?? 0) + p;
    if (v !== null) value = (value ?? 0) + v;
    const c = pick(r, /campaign name|اسم الحملة/i);
    if (c) campaigns.add(c);
    const a = pick(r, /^ad name$|اسم الإعلان/i);
    if (a) ads.push({ name: a, spendEgp: round(s), metaPurchases: p });
    const start = pick(r, /reporting starts|بداية/i), end = pick(r, /reporting ends|نهاية/i);
    if (start && (!from || start < from)) from = start;
    if (end && (!to || end > to)) to = end;
  }
  return { rows: rows.length, spendEgp: round(spend), currency, metaPurchases: purchases, metaPurchaseValueEgp: value === null ? null : round(value), campaigns: [...campaigns], ads, dateRange: { from, to } };
}

export interface OrderRow {
  id: string;
  status: 'delivered' | 'cancelled' | 'returned' | 'open';
  cod: boolean;
  subtotalEgp: number;
  shippingChargedEgp: number;
  cogsEgp: number | null;
  /** The order came from a Meta ad (source / utm column). */
  fromMeta: boolean;
}

export function readOrdersCsv(text: string): OrderRow[] {
  return parseCsv(text).map((r, i) => {
    const status = (pick(r, /^status$|الحالة/i) ?? '').toLowerCase();
    const pay = (pick(r, /payment|الدفع/i) ?? '').toLowerCase();
    const source = `${pick(r, /^source$|المصدر/i) ?? ''} ${pick(r, /utm_source/i) ?? ''}`.toLowerCase();
    return {
      id: pick(r, /order_?id|order number|رقم الطلب/i) ?? String(i + 1),
      status: /deliver|تم التسليم|اتسلم/.test(status) ? 'delivered' : /cancel|ملغ/.test(status) ? 'cancelled' : /return|مرتجع|رجع/.test(status) ? 'returned' : 'open',
      cod: /cod|cash|الاستلام|كاش/.test(pay),
      subtotalEgp: num(pick(r, /subtotal|قيمة المنتجات/i)) ?? 0,
      shippingChargedEgp: num(pick(r, /shipping_?charged|shipping|الشحن/i)) ?? 0,
      cogsEgp: num(pick(r, /cogs|تكلفة/i)),
      fromMeta: /(facebook|instagram|meta|fb|ig)/.test(source),
    };
  });
}

export interface AdsReport {
  generatedAt: string;
  meta: MetaTotals;
  orders: { total: number; delivered: number; cancelled: number; returned: number; open: number; codShare: number | null; fromMeta: number; fromMetaDelivered: number };
  attribution: { metaPurchases: number | null; storeOrdersFromMeta: number; gap: number | null; noteAr: string };
  roas: { meta: number | null; verifiedDelivered: number | null };
  deliveredOrderCacEgp: number | null;
  contribution: { egp: number | null; preAdMarginEgp: number | null; breakEvenRoas: number | null; missing: string[]; noteAr: string };
  evidence: { sufficient: boolean; noteAr: string };
  testPlan: TestPlan;
  warnings: string[];
}

export interface TestPlan {
  hypothetical: true;
  budgetEgp: number;
  goalRoas: number;
  durationDays: number;
  tests: Array<{ name: string; creative: string; budgetEgp: number; dailyCapEgp: number }>;
  reserveEgp: number;
  rules: { hold: string; stop: string; scale: string };
  noteAr: string;
}

const COST_LABELS: Record<keyof CostInputs, string> = {
  cogsPctOfSubtotal: 'تكلفة البضاعة (% من قيمة المنتجات) أو عمود cogs في ملف الطلبات',
  shippingCostPerOrderEgp: 'تكلفة الشحن عليك لكل طلب',
  packagingPerOrderEgp: 'تكلفة التغليف لكل طلب',
  paymentFeePct: 'رسوم الدفع الإلكتروني (%)',
  codFeePerOrderEgp: 'رسوم الدفع عند الاستلام لكل طلب',
  returnCostPerReturnEgp: 'تكلفة المرتجع الواحد',
};

export function buildTestPlan(budgetEgp = 1000, goalRoas = 3, breakEvenCac: number | null = null): TestPlan {
  const durationDays = 7;
  const reserve = Math.round(budgetEgp * 0.1);
  const each = Math.floor((budgetEgp - reserve) / 2);
  const stopAt = breakEvenCac ? Math.round(breakEvenCac * 1.5) : Math.round(each * 0.6);
  return {
    hypothetical: true,
    budgetEgp,
    goalRoas,
    durationDays,
    tests: [
      { name: 'اختبار أ', creative: 'صور وفيديو حقيقي لقطعة واحدة على الطبيعة (من مكتبتنا)، رسالة واحدة: اطلبي من المتجر أو واتساب.', budgetEgp: each, dailyCapEgp: Math.floor(each / durationDays) },
      { name: 'اختبار ب', creative: 'كاروسيل الألوان الحقيقية لنفس القطعة بأسمائها، نفس الرسالة.', budgetEgp: each, dailyCapEgp: Math.floor(each / durationDays) },
    ],
    reserveEgp: reserve,
    rules: {
      hold: 'استنى لحد ما كل اختبار يصرف ميزانيته كلها أو يجيب 5 طلبات اتسلمت، اللي يجي الأول. متغيرش حاجة في أول 3 أيام.',
      stop: `وقّف الاختبار لو صرف ${stopAt} جنيه ومجابش ولا طلب اتسلم، أو المرتجع عدّى 20% من طلباته.`,
      scale: `زوّد 20% بس لو كل جنيه إعلان رجّع ${goalRoas} جنيه أو أكتر من طلبات اتسلمت فعلاً${breakEvenCac ? ' وفوق نقطة التعادل' : ''}، بـ5 طلبات متسلمة على الأقل. الاحتياطي (${reserve} جنيه) للفايز بس.`,
    },
    noteAr: 'خطة على الورق لميزانية افتراضية. زهزه مش بيشغّل ولا بيعدّل أي إعلان، ومفيش ضمان لأي رقم.',
  };
}

export function buildAdsReport(metaCsv: string, ordersCsv: string, costs: CostInputs, now = new Date()): AdsReport {
  const meta = readMetaCsv(metaCsv);
  const orders = readOrdersCsv(ordersCsv);
  const warnings: string[] = [];
  if (meta.currency !== 'EGP') warnings.push(`ملف ميتا بعملة ${meta.currency}، والحسابات هنا بالجنيه: راجع العملة قبل ما تقارن.`);
  if (!meta.rows) warnings.push('ملف ميتا فاضي.');
  if (!orders.length) warnings.push('ملف الطلبات فاضي.');
  const count = (f: (o: OrderRow) => boolean) => orders.filter(f).length;
  const delivered = orders.filter((o) => o.status === 'delivered');
  const metaOrders = orders.filter((o) => o.fromMeta);
  const metaDelivered = metaOrders.filter((o) => o.status === 'delivered');
  const metaReturned = metaOrders.filter((o) => o.status === 'returned');
  const revenue = metaDelivered.reduce((s, o) => s + o.subtotalEgp + o.shippingChargedEgp, 0);
  const spend = meta.spendEgp;

  const missing = (Object.keys(COST_LABELS) as Array<keyof CostInputs>)
    .filter((k) => costs[k] === null || costs[k] === undefined)
    .filter((k) => !(k === 'cogsPctOfSubtotal' && metaDelivered.length && metaDelivered.every((o) => o.cogsEgp !== null)))
    .filter((k) => !(k === 'paymentFeePct' && metaDelivered.every((o) => o.cod)))
    .filter((k) => !(k === 'codFeePerOrderEgp' && metaDelivered.every((o) => !o.cod)))
    .filter((k) => !(k === 'returnCostPerReturnEgp' && !metaReturned.length))
    .map((k) => COST_LABELS[k]);

  let contribution: number | null = null, preAd: number | null = null, breakEven: number | null = null;
  let noteAr = '';
  if (missing.length) {
    noteAr = `مقدرش أحسب الربح بعد التكاليف ولا نقطة التعادل: ناقص ${missing.join('، ')}.`;
  } else {
    const shipped = metaDelivered.length + metaReturned.length;
    const cogs = metaDelivered.reduce((s, o) => s + (o.cogsEgp ?? (o.subtotalEgp * (costs.cogsPctOfSubtotal ?? 0)) / 100), 0);
    const fees = metaDelivered.reduce((s, o) => s + (o.cod ? costs.codFeePerOrderEgp ?? 0 : ((o.subtotalEgp + o.shippingChargedEgp) * (costs.paymentFeePct ?? 0)) / 100), 0);
    preAd = round(revenue - cogs - shipped * ((costs.shippingCostPerOrderEgp ?? 0) + (costs.packagingPerOrderEgp ?? 0)) - fees - metaReturned.length * (costs.returnCostPerReturnEgp ?? 0));
    contribution = round(preAd - spend);
    if (preAd > 0 && revenue > 0) {
      breakEven = round(revenue / preAd);
      noteAr = `الربح بعد كل التكاليف والإعلانات ${contribution} جنيه. نقطة التعادل: كل جنيه إعلان لازم يرجّع ${breakEven} جنيه مبيعات متسلمة (أقل من كده الإعلان بيخسر).`;
    } else {
      noteAr = 'الهامش قبل الإعلانات مش موجب، فمفيش نقطة تعادل: أي صرف إعلاني هنا خسارة لحد ما الأسعار أو التكاليف تتغير.';
    }
  }

  const sufficient = metaDelivered.length >= 10 && spend > 0;
  const cac = metaDelivered.length && spend > 0 ? round(spend / metaDelivered.length) : null;
  const breakEvenCac = !missing.length && preAd !== null && preAd > 0 && metaDelivered.length ? round(preAd / metaDelivered.length) : null;
  const gap = meta.metaPurchases === null ? null : meta.metaPurchases - metaOrders.length;
  return {
    generatedAt: now.toISOString(),
    meta,
    orders: {
      total: orders.length,
      delivered: delivered.length,
      cancelled: count((o) => o.status === 'cancelled'),
      returned: count((o) => o.status === 'returned'),
      open: count((o) => o.status === 'open'),
      codShare: orders.length ? round(count((o) => o.cod) / orders.length, 3) : null,
      fromMeta: metaOrders.length,
      fromMetaDelivered: metaDelivered.length,
    },
    attribution: {
      metaPurchases: meta.metaPurchases,
      storeOrdersFromMeta: metaOrders.length,
      gap,
      noteAr:
        meta.metaPurchases === null
          ? 'ملف ميتا مفيهوش عمود مشتريات، فمش هنقارن.'
          : gap === 0
            ? 'عدد مشتريات ميتا زي عدد طلبات المتجر اللي جاية من ميتا.'
            : `ميتا بتقول ${meta.metaPurchases} شراء، والمتجر فيه ${metaOrders.length} طلب جاي من ميتا (فرق ${gap}). المعتمد هو اللي اتسلم فعلاً: ${metaDelivered.length}.`,
    },
    roas: {
      meta: meta.metaPurchaseValueEgp !== null && spend > 0 ? round(meta.metaPurchaseValueEgp / spend) : null,
      verifiedDelivered: spend > 0 ? round(revenue / spend) : null,
    },
    deliveredOrderCacEgp: cac,
    contribution: { egp: contribution, preAdMarginEgp: preAd, breakEvenRoas: breakEven, missing, noteAr },
    evidence: {
      sufficient,
      noteAr: sufficient ? 'فيه طلبات متسلمة كفاية نبني عليها.' : `الدليل مش كفاية: ${metaDelivered.length} طلب متسلم من ميتا بس (محتاجين 10 على الأقل). متاخدش قرار كبير على الأرقام دي.`,
    },
    testPlan: buildTestPlan(1000, 3, breakEvenCac),
    warnings,
  };
}
