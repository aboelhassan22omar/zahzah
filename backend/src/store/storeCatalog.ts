/**
 * The project's online store (projects.store_url), read through its public API so the bot knows the
 * real products, prices, colours, shipping and payment (owner, 2026-12-11).
 *
 *   GET {store}/v1/products?limit=100&page=N   active products only; prices in piasters
 *   GET {store}/v1/catalog/settings             shipping zones, payment methods, WhatsApp
 *
 * Read on backend start, every 30 minutes, and from the dashboard button. Kept in store_catalogs
 * (and in memory), so a store that is down keeps the last good catalog.
 */
import { query } from '../db/pool.js';

export const STORE_SYNC_MINUTES = 30;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_PAGES = 20;
/** What the prompt carries: enough for a shop, bounded for a large one. */
const MAX_PRODUCTS_IN_PROMPT = 40;
const MAX_IMAGES_PER_PRODUCT = 6;

export interface StoreOption {
  label: string;
  priceEgp: number;
}

export interface StoreProduct {
  slug: string;
  name: string;
  category: string;
  /** Lowest price of any option, EGP. */
  priceEgp: number;
  maxPriceEgp: number;
  /** Price before a sale, when the store shows one. */
  wasEgp?: number;
  /** Sizes or options with their price ("بدون نقاب" 430, "بالنقاب" 550). */
  options: StoreOption[];
  colors: string[];
  soldOutColors: string[];
  material?: string;
  /** Measures as the store writes them ("متر ونص × متر ونص"). */
  measures?: string;
  care?: string;
  about: string;
  url: string;
  images: Array<{ url: string; alt: string }>;
  available: boolean;
}

export interface ShippingZone {
  name: string;
  governorates: string[];
  feeEgp: number;
  minDays: number;
  maxDays: number;
}

export interface StoreCatalog {
  storeUrl: string;
  syncedAt: string;
  storeName?: string;
  whatsapp?: string;
  products: StoreProduct[];
  shipping: { zones: ShippingZone[]; otherGovernoratesEgp: number; freeFromEgp: number };
  /** Payment methods in Arabic, with the transfer number when the store shows one. */
  payment: string[];
}

/** https://al-amira.aurexis.cc (no path, no trailing slash), or null. */
export function storeOrigin(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  try {
    const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

const egp = (piasters: unknown): number => Math.round(Number(piasters ?? 0)) / 100;
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
/** "430" or "37.5". */
export const money = (amount: number): string => (Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace(/0$/, ''));

type Json = Record<string, any>;

function absolute(origin: string, url: string): string {
  try {
    return new URL(url, `${origin}/`).toString();
  } catch {
    return '';
  }
}

/** One product of GET /v1/products, in EGP and plain words. Demo products of the store are dropped. */
export function toStoreProduct(origin: string, p: Json): StoreProduct | null {
  if (!p || typeof p !== 'object' || !text(p.slug) || p.isDemo === true) return null;
  const variants: Json[] = Array.isArray(p.variants) ? p.variants : [];
  const colors: Json[] = Array.isArray(p.colors) ? p.colors : [];
  const sizes: string[] = Array.isArray(p.sizes) ? p.sizes.filter((s: unknown) => typeof s === 'string') : [];
  const prices = variants.map((v) => egp(v.price)).filter((n) => n > 0);
  const base = egp(p.price);
  const options = sizes.map((label) => {
    const own = variants.filter((v) => v.size === label).map((v) => egp(v.price)).filter((n) => n > 0);
    return { label, priceEgp: own.length ? Math.min(...own) : base };
  });
  const colourOk = (id: string) => variants.some((v) => v.colorId === id && v.available !== false);
  const images: Json[] = Array.isArray(p.images) ? p.images : [];
  // The front photo of every colour first, then the rest: a customer usually asks to see a colour.
  const fronts = images.filter((img) => !/الضهر|back/i.test(text(img.alt)));
  const ordered = [...fronts, ...images.filter((img) => !fronts.includes(img))];
  return {
    slug: text(p.slug),
    name: text(p.nameAr) || text(p.nameEn) || text(p.slug),
    category: text(p.category?.nameAr) || text(p.category?.slug),
    priceEgp: prices.length ? Math.min(...prices) : base,
    maxPriceEgp: prices.length ? Math.max(...prices) : base,
    ...(p.compareAtPrice ? { wasEgp: egp(p.compareAtPrice) } : {}),
    options,
    colors: colors.filter((c) => colourOk(c.id) || !variants.some((v) => v.colorId === c.id)).map((c) => text(c.nameAr)).filter(Boolean),
    soldOutColors: colors.filter((c) => variants.some((v) => v.colorId === c.id) && !colourOk(c.id)).map((c) => text(c.nameAr)).filter(Boolean),
    ...(text(p.material) ? { material: text(p.material) } : {}),
    ...(text(p.fabric) ? { measures: text(p.fabric) } : {}),
    ...(text(p.careInstructions) ? { care: text(p.careInstructions) } : {}),
    about: [text(p.shortDescription), text(p.description)].filter(Boolean).join('\n').slice(0, 700),
    url: `${origin}/products/${encodeURIComponent(text(p.slug))}`,
    images: ordered
      .map((img) => ({ url: absolute(origin, text(img.url)), alt: text(img.alt) }))
      .filter((img) => img.url.startsWith('https://'))
      .slice(0, 60),
    available: p.inStock !== false,
  };
}

export function toCatalog(origin: string, products: Json[], settings: Json, syncedAt = new Date().toISOString()): StoreCatalog {
  const zones: Json[] = Array.isArray(settings?.shipping?.zones) ? settings.shipping.zones : [];
  const pay = settings?.payment ?? {};
  const payment = [
    pay.cod ? 'كاش عند الاستلام' : '',
    pay.vodafoneCash ? `فودافون كاش${text(pay.vodafoneCash.number) ? ` على ${text(pay.vodafoneCash.number)}` : ''}` : '',
    pay.instapay ? `إنستاباي${text(pay.instapay.address) ? ` على ${text(pay.instapay.address)}` : ''}` : '',
  ].filter(Boolean);
  return {
    storeUrl: origin,
    syncedAt,
    ...(text(settings?.store?.name) ? { storeName: text(settings.store.name) } : {}),
    ...(text(settings?.store?.whatsapp) ? { whatsapp: text(settings.store.whatsapp) } : {}),
    products: products.map((p) => toStoreProduct(origin, p)).filter((p): p is StoreProduct => Boolean(p)),
    shipping: {
      zones: zones.map((z) => ({
        name: text(z.name),
        governorates: Array.isArray(z.governorates) ? z.governorates.map(text).filter(Boolean) : [],
        feeEgp: egp(z.rate),
        minDays: Number(z.minDays) || 0,
        maxDays: Number(z.maxDays) || 0,
      })),
      otherGovernoratesEgp: egp(settings?.shipping?.defaultRate),
      freeFromEgp: egp(settings?.shipping?.freeThreshold),
    },
    payment,
  };
}

async function getJson(url: string): Promise<Json> {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return (await response.json()) as Json;
}

/** Reads the whole catalog. Throws when the store cannot be read. */
export async function fetchStoreCatalog(storeUrl: string): Promise<StoreCatalog> {
  const origin = storeOrigin(storeUrl);
  if (!origin) throw new Error(`"${storeUrl}" is not a web address`);
  const items: Json[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await getJson(`${origin}/v1/products?limit=100&page=${page}`);
    if (!Array.isArray(body.items)) throw new Error('the store sent no product list');
    items.push(...body.items);
    if (page >= (Number(body.pages) || 1)) break;
  }
  const settings = await getJson(`${origin}/v1/catalog/settings`).catch(() => ({}));
  return toCatalog(origin, items, settings);
}

// --- What the bot and the posts get --------------------------------------------------------------

/** "الأسعار من 270 لـ550 جنيه حسب القطعة": the public price line made from the catalog. */
export function derivePriceSummary(catalog: StoreCatalog | null | undefined): string | undefined {
  const prices = (catalog?.products ?? []).filter((p) => p.available).flatMap((p) => [p.priceEgp, p.maxPriceEgp]).filter((n) => n > 0);
  if (!prices.length) return undefined;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? `سعر القطعة ${money(low)} جنيه` : `الأسعار من ${money(low)} لـ${money(high)} جنيه حسب القطعة`;
}

/** Every amount the catalog states (prices, sale prices, shipping): the bot may quote these. */
export function catalogAmounts(catalog: StoreCatalog | null | undefined): string {
  if (!catalog) return '';
  const amounts = new Set<number>();
  for (const p of catalog.products) {
    amounts.add(p.priceEgp).add(p.maxPriceEgp);
    if (p.wasEgp) amounts.add(p.wasEgp);
    for (const o of p.options) amounts.add(o.priceEgp);
  }
  for (const z of catalog.shipping.zones) amounts.add(z.feeEgp);
  amounts.add(catalog.shipping.otherGovernoratesEgp).add(catalog.shipping.freeFromEgp);
  return [...amounts].filter((n) => n > 0).map(money).join(' ');
}

function priceText(p: StoreProduct): string {
  const was = p.wasEgp && p.wasEgp > p.priceEgp ? ` (بدل ${money(p.wasEgp)})` : '';
  if (p.options.length > 1 && p.maxPriceEgp !== p.priceEgp) {
    return p.options.map((o) => `${money(o.priceEgp)} جنيه ${o.label}`).join('، ') + was;
  }
  return `${money(p.priceEgp)} جنيه${was}`;
}

/** The compact catalog the WhatsApp, Messenger and comment replies read. */
export function storeBrief(catalog: StoreCatalog | null | undefined) {
  if (!catalog) return undefined;
  const { shipping } = catalog;
  return {
    storeUrl: catalog.storeUrl,
    howToOrder: {
      website: `${catalog.storeUrl}`,
      cart: `${catalog.storeUrl}/cart`,
      checkout: `${catalog.storeUrl}/checkout`,
      trackOrder: `${catalog.storeUrl}/orders/track`,
    },
    products: catalog.products.slice(0, MAX_PRODUCTS_IN_PROMPT).map((p) => ({
      name: p.name,
      category: p.category,
      price: priceText(p),
      ...(p.options.length ? { options: p.options.map((o) => o.label) } : {}),
      colors: p.colors.length ? p.colors.join('، ') : undefined,
      ...(p.soldOutColors.length ? { soldOutColors: p.soldOutColors.join('، ') } : {}),
      material: p.material,
      measures: p.measures,
      care: p.care,
      about: p.about.slice(0, 400),
      available: p.available,
      url: p.url,
    })),
    shipping: shipping.zones.map((z) => ({
      governorates: z.governorates.join('، '),
      fee: `${money(z.feeEgp)} جنيه`,
      days: z.minDays && z.maxDays ? `${z.minDays} لـ${z.maxDays} أيام شغل` : undefined,
    })),
    otherGovernoratesShipping: shipping.otherGovernoratesEgp ? `${money(shipping.otherGovernoratesEgp)} جنيه` : undefined,
    freeShippingFrom: shipping.freeFromEgp ? `${money(shipping.freeFromEgp)} جنيه` : undefined,
    payment: catalog.payment,
  };
}

/** Product photos of the store a reply may send (WhatsApp and Messenger fetch them by address). */
export function storePhotos(catalog: StoreCatalog | null | undefined): Array<{ id: string; label: string; url: string }> {
  return (catalog?.products ?? []).flatMap((p) =>
    p.images.slice(0, MAX_IMAGES_PER_PRODUCT).map((img, i) => ({ id: `store:${p.slug}:${i}`, label: img.alt || p.name, url: img.url }))
  );
}

/** Links in `text` that do not point to the store (any link when there is no store). wa.me is never allowed. */
export function foreignLinks(text: string, storeUrl: string | null | undefined): string[] {
  const origin = storeOrigin(storeUrl);
  const host = origin ? new URL(origin).host.replace(/^www\./, '') : null;
  const found = text.match(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+|\bwa\.me\/\S*|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|cc|eg|io|me|shop|store|link|ly)(?:\/\S*)?/gi) ?? [];
  return found.filter((link) => {
    if (!host) return true;
    try {
      const url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
      return url.host.replace(/^www\./, '') !== host;
    } catch {
      return true;
    }
  });
}

// --- Cache and sync -------------------------------------------------------------------------------

const memory = new Map<string, StoreCatalog>();

/** Tests and the sync put a catalog here; the bot reads it by store address. */
export function rememberCatalog(catalog: StoreCatalog): void {
  memory.set(catalog.storeUrl, catalog);
}

/** The last good catalog of a store: memory first, then the database. Never fetches. */
export async function catalogFor(storeUrl: string | null | undefined, projectId?: string | null): Promise<StoreCatalog | null> {
  const origin = storeOrigin(storeUrl);
  if (!origin) return null;
  const hit = memory.get(origin);
  if (hit) return hit;
  if (!projectId) return null;
  try {
    const [row] = await query(`SELECT catalog FROM store_catalogs WHERE project_id = $1 AND store_url = $2 AND catalog IS NOT NULL`, [projectId, origin]);
    if (!row?.catalog) return null;
    memory.set(origin, row.catalog as StoreCatalog);
    return row.catalog as StoreCatalog;
  } catch {
    return null;
  }
}

export interface StoreSyncResult {
  ok: boolean;
  productCount: number;
  error?: string;
}

/** Reads one project's store now and keeps the result. Never throws. */
export async function syncProjectStore(projectId: string): Promise<StoreSyncResult> {
  const [project] = await query(`SELECT id, store_url, public_price_summary FROM projects WHERE id = $1`, [projectId]);
  const origin = storeOrigin(project?.store_url);
  if (!project || !origin) return { ok: false, productCount: 0, error: 'مفيش لينك متجر للمشروع ده.' };
  try {
    const catalog = await fetchStoreCatalog(origin);
    if (!catalog.products.length) throw new Error('the store has no products');
    memory.set(origin, catalog);
    const derived = derivePriceSummary(catalog) ?? null;
    const [previous] = await query(`SELECT derived_price_summary FROM store_catalogs WHERE project_id = $1`, [projectId]);
    await query(
      `INSERT INTO store_catalogs (project_id, store_url, catalog, product_count, derived_price_summary, synced_at, last_attempt_at, last_error)
       VALUES ($1, $2, $3::jsonb, $4, $5, NOW(), NOW(), NULL)
       ON CONFLICT (project_id) DO UPDATE SET store_url = EXCLUDED.store_url, catalog = EXCLUDED.catalog,
         product_count = EXCLUDED.product_count, derived_price_summary = EXCLUDED.derived_price_summary,
         synced_at = NOW(), last_attempt_at = NOW(), last_error = NULL`,
      [projectId, origin, JSON.stringify(catalog), catalog.products.length, derived]
    );
    // The public price (Law 181/2018) follows the store while the owner has not written one.
    const current = String(project.public_price_summary ?? '').trim();
    if (derived && (!current || current === String(previous?.derived_price_summary ?? '').trim())) {
      await query(`UPDATE projects SET public_price_summary = $2 WHERE id = $1`, [projectId, derived]);
    }
    return { ok: true, productCount: catalog.products.length };
  } catch (err) {
    const reason = (err as Error).message.slice(0, 300);
    console.warn(`[store] could not read ${origin}: ${reason}`);
    await query(
      `INSERT INTO store_catalogs (project_id, store_url, last_attempt_at, last_error) VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (project_id) DO UPDATE SET store_url = EXCLUDED.store_url, last_attempt_at = NOW(), last_error = EXCLUDED.last_error`,
      [projectId, origin, reason]
    ).catch(() => undefined);
    return { ok: false, productCount: 0, error: 'المتجر مردش دلوقتي. هنجرب تاني بعد شوية، والبوت شغال بآخر منتجات عرفها.' };
  }
}

export async function syncAllStores(): Promise<void> {
  const projects = await query(`SELECT id FROM projects WHERE status = 'active' AND COALESCE(store_url, '') <> ''`);
  for (const p of projects) await syncProjectStore(p.id);
}

/** On start and every 30 minutes. */
export function startStoreSync(): void {
  const run = () => syncAllStores().catch((err) => console.error('[store] sync failed:', (err as Error).message));
  void run();
  setInterval(run, STORE_SYNC_MINUTES * 60_000).unref();
}

/** For the dashboard: last read per project. */
export async function storeSyncStatus(): Promise<Map<string, { syncedAt: string; productCount: number; error?: string }>> {
  const rows = await query(`SELECT project_id, synced_at, product_count, last_error FROM store_catalogs`).catch(() => []);
  return new Map(
    rows.map((r) => [
      r.project_id,
      {
        syncedAt: r.synced_at ? new Date(r.synced_at).toISOString() : '',
        productCount: r.product_count ?? 0,
        ...(r.last_error ? { error: 'آخر محاولة لقراية المتجر منفعتش. هنجرب تاني لوحدنا.' } : {}),
      },
    ])
  );
}
