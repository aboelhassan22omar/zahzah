/**
 * Real products for posters and reels (owner, 2026-12-11): a fashion brand's media show only its own
 * pieces, never a garment an image model invented. In order:
 *   1. Library product photos the owner uploaded (repo/library.ts),
 *   2. the brand's own store (<origin>/v1/products, images only from that same site),
 *   3. the catalogue baked into assets/brands/<slug>/catalog.
 * Prices come only from the store or the catalogue; a Library photo that matches no product has none.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrandKit } from './brandKit.js';

/** A picture of the product: a local file, or an address on the brand's own store. */
export type ImageRef = { file: string } | { url: string };

export interface ProductColour {
  key: string;
  nameAr: string;
  hex?: string;
  front?: ImageRef;
  back?: ImageRef;
}

export interface ProductFacts {
  slug: string;
  nameAr: string;
  category?: string;
  /** Whole pounds, from the store or the catalogue only. */
  priceEgp?: number;
  material?: string;
  fabric?: string;
  description?: string;
  /** Every colour the product comes in (the pictures may cover fewer). */
  colourCount: number;
  colours: ProductColour[];
  source: 'library' | 'store' | 'catalog';
}

/** Facts the copywriter may use: no pictures. */
export interface ProductCopyFacts {
  slug: string;
  nameAr: string;
  category?: string;
  priceEgp?: number;
  material?: string;
  fabric?: string;
  description?: string;
  colourCount: number;
  colours: string[];
}

export function copyFacts(product: ProductFacts): ProductCopyFacts {
  return {
    slug: product.slug,
    nameAr: product.nameAr,
    category: product.category,
    priceEgp: product.priceEgp,
    material: product.material,
    fabric: product.fabric,
    description: product.description,
    colourCount: product.colourCount,
    colours: product.colours.map((colour) => colour.nameAr).filter(Boolean).slice(0, 30),
  };
}

/** "بـ430 جنيه": only a real price. */
export function priceLabel(priceEgp: number | undefined): string | undefined {
  if (!Number.isFinite(priceEgp) || !priceEgp || priceEgp <= 0) return undefined;
  return `بـ${Math.round(priceEgp).toLocaleString('en-US')} جنيه`;
}

/** "لونين", "3 ألوان", "20 لون": Egyptian counting. */
export function colourCountLabel(count: number): string {
  if (count === 1) return 'لون واحد';
  if (count === 2) return 'لونين';
  if (count >= 3 && count <= 10) return `${count} ألوان`;
  return `${count} لون`;
}

const text = (value: unknown, max: number): string | undefined => {
  const cleaned = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  return cleaned || undefined;
};

// ---------------------------------------------------------------- baked catalogue

const bakedCache = new Map<string, ProductFacts[]>();

/** assets/brands/<slug>/catalog/catalog.json: the brand's pieces with studio pictures. */
export function bakedCatalog(kit: BrandKit): ProductFacts[] {
  const file = kit.assets?.catalogFile;
  if (!file) return [];
  const cached = bakedCache.get(file);
  if (cached) return cached;
  let products: ProductFacts[] = [];
  try {
    const dir = path.dirname(file);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const local = (rel: unknown): ImageRef | undefined => {
      if (typeof rel !== 'string') return undefined;
      const full = path.resolve(dir, rel);
      return full.startsWith(dir + path.sep) && fs.existsSync(full) ? { file: full } : undefined;
    };
    products = (Array.isArray(raw.products) ? raw.products : [])
      .filter((p: any) => p && typeof p.slug === 'string' && typeof p.nameAr === 'string')
      .map((p: any): ProductFacts => {
        const colours: ProductColour[] = (Array.isArray(p.colors) ? p.colors : []).map((c: any) => ({
          key: String(c.key ?? ''),
          nameAr: text(c.nameAr, 30) ?? '',
          hex: typeof c.hex === 'string' ? c.hex : undefined,
          front: local(c.front),
          back: local(c.back),
        }));
        return {
          slug: p.slug,
          nameAr: text(p.nameAr, 60)!,
          category: text(p.category, 30),
          priceEgp: Number(p.price) > 0 ? Number(p.price) / 100 : undefined,
          material: text(p.material, 60),
          fabric: text(p.fabric, 60),
          description: text(p.shortDescription, 300),
          colourCount: colours.length,
          colours,
          source: 'catalog',
        };
      });
  } catch (error) {
    console.error(`[products] catalogue ${file} could not be read:`, error instanceof Error ? error.message : error);
  }
  bakedCache.set(file, products);
  return products;
}

// ---------------------------------------------------------------- the brand's store

const STORE_TTL_MS = 30 * 60_000;
const storeCache = new Map<string, { at: number; products: ProductFacts[] }>();

/** Same site only: the store itself or one of its subdomains, over https. */
export function onStoreSite(address: string, origin: string): string | undefined {
  try {
    const base = new URL(origin);
    const url = new URL(address, base);
    const host = url.hostname.toLowerCase();
    const own = base.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return host === own || host.endsWith(`.${own}`) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Maps one item of GET /v1/products (the store's ProductDto) to facts with pictures per colour. */
export function productFromStore(item: any, origin: string): ProductFacts | undefined {
  if (!item || typeof item.slug !== 'string' || typeof item.nameAr !== 'string') return undefined;
  const variants: any[] = Array.isArray(item.variants) ? item.variants : [];
  const images: any[] = Array.isArray(item.images) ? item.images : [];
  const colourOf = (variantId: unknown) => variants.find((v) => v?.id === variantId)?.colorId;
  const colours: ProductColour[] = (Array.isArray(item.colors) ? item.colors : []).map((c: any) => {
    const own = images
      .filter((image) => image && colourOf(image.variantId) === c.id && typeof image.url === 'string')
      .map((image) => onStoreSite(image.url, origin))
      .filter((url): url is string => Boolean(url));
    return {
      key: String(c.internalName ?? c.id ?? ''),
      nameAr: text(c.nameAr, 30) ?? '',
      hex: typeof c.hex === 'string' ? c.hex : undefined,
      front: own[0] ? { url: own[0] } : undefined,
      back: own[1] ? { url: own[1] } : undefined,
    };
  });
  if (colours.length === 0) {
    const first = images.map((image) => onStoreSite(String(image?.url ?? ''), origin)).find(Boolean);
    if (first) colours.push({ key: 'default', nameAr: '', front: { url: first } });
  }
  const price = Number(item.price);
  return {
    slug: item.slug,
    nameAr: text(item.nameAr, 60)!,
    category: text(item.category?.slug, 30),
    // Piasters; a product on sale is still shown at its real current price.
    priceEgp: price > 0 ? price / 100 : undefined,
    material: text(item.material, 60),
    fabric: text(item.fabric, 60),
    description: text(item.shortDescription, 300),
    colourCount: Array.isArray(item.colors) ? item.colors.length : colours.length,
    colours,
    source: 'store',
  };
}

async function fetchJson(url: string, timeoutMs: number): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' }, redirect: 'error' });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const body = await response.text();
  if (body.length > 5_000_000) throw new Error(`${url} answered more than 5 MB`);
  return JSON.parse(body);
}

/** The live catalogue of the brand's own store, cached for half an hour; [] when it does not answer. */
export async function storeCatalog(origin: string | undefined): Promise<ProductFacts[]> {
  if (!origin) return [];
  const cached = storeCache.get(origin);
  if (cached && Date.now() - cached.at < STORE_TTL_MS) return cached.products;
  let products: ProductFacts[] = [];
  try {
    const data = await fetchJson(`${origin}/v1/products?limit=100&sort=featured`, 8000);
    products = (Array.isArray(data?.items) ? data.items : [])
      .map((item: unknown) => productFromStore(item, origin))
      .filter((p: ProductFacts | undefined): p is ProductFacts => Boolean(p));
  } catch (error) {
    console.warn(`[products] store ${origin} not reachable: ${error instanceof Error ? error.message : error}`);
  }
  // A failure is cached for a few minutes only.
  storeCache.set(origin, { at: products.length ? Date.now() : Date.now() - STORE_TTL_MS + 5 * 60_000, products });
  return products;
}

const settingsCache = new Map<string, { at: number; value: { cashOnDelivery: boolean; shipsToAllGovernorates: boolean } | null }>();
const ALL_GOVERNORATES = 27;

/**
 * Whether the store itself says cash on delivery and shipping to every governorate
 * (GET /v1/catalog/settings). null when it does not answer: the brand folder's values stand.
 */
export async function storePromises(origin: string | undefined): Promise<{ cashOnDelivery: boolean; shipsToAllGovernorates: boolean } | null> {
  if (!origin) return null;
  const cached = settingsCache.get(origin);
  if (cached && Date.now() - cached.at < STORE_TTL_MS) return cached.value;
  let value: { cashOnDelivery: boolean; shipsToAllGovernorates: boolean } | null = null;
  try {
    const data = await fetchJson(`${origin}/v1/catalog/settings`, 6000);
    const zones: any[] = Array.isArray(data?.shipping?.zones) ? data.shipping.zones : [];
    const governorates = new Set(zones.flatMap((zone) => (Array.isArray(zone?.governorates) ? zone.governorates : [])));
    value = { cashOnDelivery: Boolean(data?.payment?.cod), shipsToAllGovernorates: governorates.size >= ALL_GOVERNORATES };
  } catch {
    value = null;
  }
  settingsCache.set(origin, { at: Date.now(), value });
  return value;
}

// ---------------------------------------------------------------- matching and choosing

/** Arabic text reduced for comparison: no article, hamza forms, ta marbuta or diacritics. */
export function normaliseArabic(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.startsWith('ال') && word.length > 3 ? word.slice(2) : word))
    .join(' ');
}

/** The product a text is about: the one whose name words appear in it most completely. */
export function findProductIn(textValue: string, products: ProductFacts[]): ProductFacts | undefined {
  const haystack = ` ${normaliseArabic(textValue)} `;
  let best: { product: ProductFacts; score: number } | undefined;
  for (const product of products) {
    const words = normaliseArabic(product.nameAr).split(' ').filter((word) => word.length > 1);
    if (words.length === 0) continue;
    const hits = words.filter((word) => haystack.includes(` ${word} `)).length;
    const score = hits / words.length;
    if (score >= 0.6 && (!best || score > best.score)) best = { product, score };
  }
  return best?.product;
}

export interface LibraryPhoto {
  /** Absolute path in the media directory. */
  path: string;
  label: string;
}

/**
 * The products of a brand, live store first (with the baked pictures and prices filling gaps),
 * then the baked catalogue alone.
 */
export async function productCatalog(kit: BrandKit, storeUrl?: string): Promise<ProductFacts[]> {
  const products = await fullCatalog(kit, storeUrl);
  return adColoursOnly(products, kit.assets?.adColours ?? []);
}

/**
 * Keeps only the colours the brand allows in ads, in the brand's order of preference. The real
 * colour count stays, so "متوفر بـ N لون" still tells the truth. A product left with no allowed
 * colour keeps none, so it is not picked for a picture.
 */
export function adColoursOnly(products: ProductFacts[], allowed: readonly string[]): ProductFacts[] {
  if (allowed.length === 0) return products;
  const rank = new Map(allowed.map((name, index) => [normaliseArabic(name), index] as const));
  return products.map((product) => {
    if (product.colours.length === 1 && !product.colours[0].nameAr) return product;
    const colours = product.colours
      .filter((colour) => rank.has(normaliseArabic(colour.nameAr)))
      .sort((a, b) => (rank.get(normaliseArabic(a.nameAr)) ?? 0) - (rank.get(normaliseArabic(b.nameAr)) ?? 0));
    return { ...product, colours };
  });
}

async function fullCatalog(kit: BrandKit, storeUrl?: string): Promise<ProductFacts[]> {
  const baked = bakedCatalog(kit);
  const origin = storeUrl ?? kit.assets?.store?.origin;
  const live = await storeCatalog(origin);
  if (live.length === 0) return baked;
  return live.map((product) => {
    const twin = baked.find((b) => b.slug === product.slug);
    if (!twin) return product;
    const colours = product.colours.map((colour) => {
      const bakedColour = twin.colours.find((c) => c.key === colour.key);
      return { ...colour, front: colour.front ?? bakedColour?.front, back: colour.back ?? bakedColour?.back };
    });
    return { ...product, colours, material: product.material ?? twin.material, fabric: product.fabric ?? twin.fabric };
  });
}

export interface ProductChoice {
  product: ProductFacts;
  /** Library photos of this product, when the owner uploaded some. */
  libraryPhotos: LibraryPhoto[];
}

/**
 * The piece a post shows. Library photos win: grouped by the product their label names (a photo
 * with an unknown label is shown as is, without a price). Otherwise the product the text names,
 * else the next one in rotation.
 */
export function chooseProduct(params: {
  catalog: ProductFacts[];
  library: LibraryPhoto[];
  /** Title and caption of the post: when they name a product, that one is shown. */
  textValue?: string;
  preferSlug?: string;
  rotation: number;
}): ProductChoice | undefined {
  const { catalog, library, textValue = '' } = params;
  const named =
    catalog.find((p) => p.slug === params.preferSlug) ?? (textValue ? findProductIn(textValue, catalog) : undefined);

  if (library.length > 0) {
    const groups = new Map<string, { product: ProductFacts; photos: LibraryPhoto[] }>();
    for (const photo of library) {
      const match = photo.label ? findProductIn(photo.label, catalog) : undefined;
      const key = match?.slug ?? `library:${normaliseArabic(photo.label) || path.basename(photo.path)}`;
      const group = groups.get(key) ?? {
        product: match ?? {
          slug: key,
          nameAr: photo.label,
          colourCount: 0,
          colours: [],
          source: 'library' as const,
        },
        photos: [],
      };
      group.photos.push(photo);
      groups.set(key, group);
    }
    const list = [...groups.values()];
    const group = (named && groups.get(named.slug)) || list[Math.abs(params.rotation) % list.length];
    return { product: group.product, libraryPhotos: group.photos };
  }
  if (catalog.length === 0) return undefined;
  const pictured = catalog.filter((p) => p.colours.some((c) => c.front));
  const pool = pictured.length > 0 ? pictured : catalog;
  const product = named && named.colours.some((c) => c.front) ? named : pool[Math.abs(params.rotation) % pool.length];
  return { product, libraryPhotos: [] };
}

// ---------------------------------------------------------------- pictures on disk

const CACHE_DIR = path.join(os.tmpdir(), 'zahzah-store-images');
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** A local path for the picture: files as they are, store pictures downloaded once into a cache. */
export async function localImage(ref: ImageRef | undefined, origin: string | undefined): Promise<string | undefined> {
  if (!ref) return undefined;
  if ('file' in ref) return fs.existsSync(ref.file) ? ref.file : undefined;
  const url = origin ? onStoreSite(ref.url, origin) : undefined;
  if (!url) return undefined;
  const target = path.join(CACHE_DIR, `${createHash('sha1').update(url).digest('hex')}.img`);
  if (fs.existsSync(target)) return target;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !/^image\/(jpeg|png|webp)/i.test(type)) throw new Error(`answered ${response.status} ${type}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) throw new Error(`${bytes.length} bytes`);
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(`${target}.part`, bytes);
    await fs.promises.rename(`${target}.part`, target);
    return target;
  } catch (error) {
    console.warn(`[products] picture ${url} not downloaded: ${error instanceof Error ? error.message : error}`);
    return undefined;
  }
}

export interface Shot {
  path: string;
  /** Arabic colour name, when known. */
  colour?: string;
  hex?: string;
  view: 'front' | 'back' | 'photo';
}

/** Up to `max` pictures of the product: Library photos, else one front per colour, then a back view. */
export async function productShots(choice: ProductChoice, origin: string | undefined, max = 9): Promise<Shot[]> {
  if (choice.libraryPhotos.length > 0) {
    return choice.libraryPhotos.slice(0, max).map((photo) => ({ path: photo.path, view: 'photo' as const }));
  }
  const shots: Shot[] = [];
  for (const colour of choice.product.colours) {
    if (shots.length >= max) break;
    const file = await localImage(colour.front, origin);
    if (file) shots.push({ path: file, colour: colour.nameAr || undefined, hex: colour.hex, view: 'front' });
  }
  const withBack = choice.product.colours.find((colour) => colour.back);
  const back = await localImage(withBack?.back, origin);
  if (back) shots.push({ path: back, colour: withBack?.nameAr || undefined, hex: withBack?.hex, view: 'back' });
  return shots;
}
