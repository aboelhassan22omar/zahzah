/**
 * Shipping per governorate (owner's official table, 2026-12-13), one data file per brand:
 * backend/assets/brands/<slug>/shipping.json. The bot never says a shipping price before the customer names
 * her governorate (it asks for it as a hook: some governorates have a shipping offer); then it quotes the
 * offer: the base price minus offerDiscountEgp ("بدل 75 هيبقى 65"), or the order-value tier when that is
 * better for her (subtotal >= 1000: half the base price, >= 2000: free).
 */
import fs from 'node:fs';
import path from 'node:path';
import { BRANDS_DIR } from './realPhotos.js';

export interface ShippingTable {
  offerDiscountEgp: number;
  orderTiers: Array<{ fromSubtotalEgp: number; shippingPercentOff: number }>;
  governorates: Array<{ name: string; priceEgp: number; aliases: string[]; areasNote?: string }>;
  areas: Array<{ name: string; governorate: string; priceEgp: number; aliases: string[] }>;
  unpriced: Array<{ name: string; aliases: string[] }>;
}

export interface ShippingPlace {
  /** What she named: the area ("الشروق") or the governorate ("الإسكندرية"). */
  name: string;
  governorate: string;
  /** The table's price; undefined for a place the table does not price (the team confirms it). */
  priceEgp?: number;
  kind: 'governorate' | 'area' | 'unpriced';
  /** Cairo / Giza named without an area: some of their areas cost more. */
  areasNote?: string;
}

export interface ShippingQuote {
  place: ShippingPlace;
  baseEgp: number;
  /** What she pays for shipping, the best option for her. */
  feeEgp: number;
  why: 'offer' | 'half' | 'free';
  /** Next tier she could reach: how much more to order, and what shipping becomes. */
  next?: { moreEgp: number; feeEgp: number; free: boolean };
}

const cache = new Map<string, ShippingTable | null>();

/** The brand's table, or null when it has none. */
export function shippingTableFor(slug: string | null | undefined): ShippingTable | null {
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) return null;
  if (cache.has(slug)) return cache.get(slug)!;
  let table: ShippingTable | null = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(BRANDS_DIR, slug, 'shipping.json'), 'utf8'));
    table = {
      offerDiscountEgp: Number(raw.offerDiscountEgp) || 0,
      orderTiers: (Array.isArray(raw.orderTiers) ? raw.orderTiers : [])
        .map((t: any) => ({ fromSubtotalEgp: Number(t.fromSubtotalEgp), shippingPercentOff: Number(t.shippingPercentOff) }))
        .filter((t: { fromSubtotalEgp: number; shippingPercentOff: number }) => t.fromSubtotalEgp > 0 && t.shippingPercentOff > 0)
        .sort((a: { fromSubtotalEgp: number }, b: { fromSubtotalEgp: number }) => a.fromSubtotalEgp - b.fromSubtotalEgp),
      governorates: Array.isArray(raw.governorates) ? raw.governorates : [],
      areas: Array.isArray(raw.areas) ? raw.areas : [],
      unpriced: Array.isArray(raw.unpriced) ? raw.unpriced : [],
    };
  } catch {
    table = null;
  }
  cache.set(slug, table);
  return table;
}

/** Arabic words compared loosely: hamzas, ta marbuta, alef maqsura, Arabic digits, and a leading (و/ب/ف/ل)ال. */
export function placeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ً-ْـ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (w.length > 4 && /^(وال|بال|فال|لل)/.test(w) ? w.slice(3) : w))
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w));
}

const has = (said: string[], alias: string): boolean => {
  const want = placeWords(alias);
  if (!want.length) return false;
  for (let i = 0; i + want.length <= said.length; i += 1) if (want.every((w, j) => said[i + j] === w)) return true;
  return false;
};

/** The place a message names (the most specific one: an area before its governorate), or null. */
export function placeIn(text: string, table: ShippingTable | null): ShippingPlace | null {
  if (!table || !text.trim()) return null;
  const said = placeWords(text);
  type Hit = { place: ShippingPlace; length: number };
  const hits: Hit[] = [];
  const longest = (aliases: string[]) => Math.max(0, ...aliases.filter((a) => has(said, a)).map((a) => placeWords(a).length));
  for (const a of table.areas) {
    const n = longest([a.name, ...a.aliases]);
    if (n) hits.push({ place: { name: a.name, governorate: a.governorate, priceEgp: a.priceEgp, kind: 'area' }, length: n + 0.5 });
  }
  for (const g of table.governorates) {
    const n = longest([g.name, ...g.aliases]);
    if (n) hits.push({ place: { name: g.name, governorate: g.name, priceEgp: g.priceEgp, kind: 'governorate', ...(g.areasNote ? { areasNote: g.areasNote } : {}) }, length: n });
  }
  for (const u of table.unpriced) {
    const n = longest([u.name, ...u.aliases]);
    if (n) hits.push({ place: { name: u.name, governorate: u.name, kind: 'unpriced' }, length: n + 0.25 });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.length - a.length);
  return hits[0].place;
}

/** What shipping costs her: the best of the 10-pound offer and the order-value tiers. */
export function quoteShipping(place: ShippingPlace, table: ShippingTable, subtotalEgp = 0): ShippingQuote | null {
  if (place.priceEgp === undefined) return null;
  const base = place.priceEgp;
  const feeAt = (subtotal: number): { fee: number; why: ShippingQuote['why'] } => {
    let best = { fee: Math.max(0, base - table.offerDiscountEgp), why: 'offer' as ShippingQuote['why'] };
    for (const t of table.orderTiers) {
      if (subtotal < t.fromSubtotalEgp) continue;
      const fee = Math.max(0, Math.round(base * (1 - t.shippingPercentOff / 100)));
      if (fee < best.fee) best = { fee, why: fee === 0 ? 'free' : 'half' };
    }
    return best;
  };
  const now = feeAt(subtotalEgp);
  const tier = table.orderTiers.find((t) => t.fromSubtotalEgp > subtotalEgp && feeAt(t.fromSubtotalEgp).fee < now.fee);
  const nextFee = tier ? feeAt(tier.fromSubtotalEgp).fee : undefined;
  return {
    place,
    baseEgp: base,
    feeEgp: now.fee,
    why: now.why,
    ...(tier && nextFee !== undefined ? { next: { moreEgp: tier.fromSubtotalEgp - subtotalEgp, feeEgp: nextFee, free: nextFee === 0 } } : {}),
  };
}

/** How far she is from the next tier, said lightly (only when it is close enough to tempt). */
const UPSELL_GAP_EGP = 400;

/** The shipping answer once she named her place. One short message, no question (the caller adds one). */
export function shippingLine(quote: ShippingQuote, table: ShippingTable): string {
  const { place } = quote;
  const where = place.kind === 'area' ? place.name : place.governorate;
  const lines: string[] = [];
  if (quote.why === 'free') lines.push(`${where}: والشحن عليكي مجاني كمان 🎁 (بدل ${quote.baseEgp} جنيه)`);
  else if (quote.why === 'half') lines.push(`${where}: الشحن عليه عرض 🌸 بدل ${quote.baseEgp} جنيه هيبقى ${quote.feeEgp} جنيه بس (نص التمن)`);
  else lines.push(`${where}: عليها عرض في الشحن 🌸 بدل ${quote.baseEgp} جنيه هيبقى الشحن ${quote.feeEgp} بس`);
  if (place.kind === 'governorate' && place.areasNote) {
    const special = table.areas.find((a) => a.governorate === place.governorate);
    if (special) {
      const areaFee = quoteShipping({ ...place, kind: 'area', name: special.name, priceEgp: special.priceEgp }, table, 0)?.feeEgp;
      if (areaFee !== undefined && areaFee !== quote.feeEgp && quote.why === 'offer') lines.push(`(لو حضرتك في ${place.areasNote.replace(/، /g, '/')} الشحن ${areaFee} بعد العرض)`);
    }
  }
  if (quote.next) {
    if (quote.next.moreEgp <= UPSELL_GAP_EGP) {
      lines.push(quote.next.free
        ? `ولو زودتي قطعة بـ${quote.next.moreEgp} جنيه بس الشحن هيبقى عليكي مجاني 🎁`
        : `ولو زودتي قطعة بـ${quote.next.moreEgp} جنيه بس الشحن هيبقى بنص التمن 🌸`);
    } else {
      const [half, free] = table.orderTiers;
      lines.push(quote.why === 'half' && free
        ? `ولو طلبك وصل ${free.fromSubtotalEgp} جنيه الشحن هيبقى عليكي مجاني 🎁`
        : `وكمان لو طلبك وصل ${half.fromSubtotalEgp} جنيه الشحن بنص التمن${free ? `، ومن ${free.fromSubtotalEgp} جنيه مجاني` : ''} 🎁`);
    }
  }
  return lines.join('\n');
}
