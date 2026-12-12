/**
 * One project = one look. Every poster and every video of a project is drawn from its brand kit, so the
 * audience recognises the brand before reading the name (owner, 2026-12-08: "استايل موحد عشان ابني هوية").
 *
 * The signature, identical everywhere:
 *   - the badge: a rounded square with the brand's first letter, then the name (and the @account under it)
 *   - one fixed background style per project (brand colour, dark, or light)
 *   - the accent bar under every headline
 *   - the same pill button, and the same end card in videos
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roundRect, type AssDocument, type Timing } from './ass.js';
import { createPalette, type Palette, type Tone } from './artwork.js';
import { parseHex } from './color.js';
import type { FontWeight } from './fonts.js';
import { cleanDisplayText, fitText } from './textLayout.js';
import { ORDER_CTA } from './adRules.js';

export interface BrandKit {
  /** Shown on the media: the Arabic name when there is one. */
  name: string;
  color?: string;
  /** Second colour: the bar under headlines and small details. */
  accent?: string;
  style?: Tone;
  /** "@account", shown under the name. */
  handle?: string;
  slug?: string;
  /** What the business sells, from the project (used to recognise fashion projects without a brand folder). */
  industry?: string;
  /** A real identity from assets/brands/<slug>/: logo, faces, full palette, store. */
  assets?: BrandAssets;
}

/** The full palette of a brand with a design system (names follow the store's CSS variables). */
export interface BrandPalette {
  paper: string;
  paper2: string;
  ink: string;
  ink2: string;
  /** Main colour: buttons, the name. */
  plum: string;
  /** Darkest ground. */
  velvet: string;
  /** Hairlines on paper. */
  gold: string;
  /** Gold on velvet. */
  goldSoft: string;
}

export interface BrandAssets {
  slug: string;
  dir: string;
  nameAr: string;
  tagline?: string;
  motto?: string;
  vertical: 'modest-fashion' | 'general';
  audience: 'women' | 'general';
  palette: BrandPalette;
  /** display: headings and product names; script: the brand name only. */
  faces: { display: FontWeight; script: FontWeight };
  /** Absolute paths of transparent PNG marks; aspect = width / height. */
  logo: { onDark?: string; onLight?: string; aspect: number };
  /** The brand's own shop. Promises are only printed when true. */
  store?: { origin: string; shipsToAllGovernorates: boolean };
  /** Call to action (website or WhatsApp; no phone call wording). */
  cta: string;
  /** True when the brand forbids background music in videos (voice-only reels). */
  noMusic: boolean;
  /** The one Gemini TTS voice every reel of the brand is spoken in (a prebuilt voice name). */
  voice?: string;
  /** Absolute path of the baked catalogue (catalog.json). */
  catalogFile?: string;
  /**
   * The product colours ads may show, in order of preference (owner, 2026-12-12: calm, dignified
   * colours such as brown, café and beige; no red or loud ones). Empty: every colour.
   */
  adColours: string[];
}

// src/media and dist/media sit at the same depth below backend/, so one path serves both.
export const BRANDS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/brands');

const FACES: readonly FontWeight[] = ['bold', 'medium', 'amiri', 'ruqaa'];
const loadedAssets = new Map<string, BrandAssets | null>();

/** assets/brands/<slug>/brand.json, or undefined when the project has no brand folder (or it is broken). */
export function loadBrandAssets(slug: string | undefined): BrandAssets | undefined {
  const key = String(slug ?? '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(key)) return undefined;
  if (!loadedAssets.has(key)) loadedAssets.set(key, readBrandAssets(key));
  return loadedAssets.get(key) ?? undefined;
}

function readBrandAssets(slug: string): BrandAssets | null {
  const dir = path.join(BRANDS_DIR, slug);
  let raw: Record<string, any>;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'brand.json'), 'utf8'));
  } catch {
    return null;
  }
  const file = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value) return undefined;
    const full = path.resolve(dir, value);
    return full.startsWith(dir + path.sep) && fs.existsSync(full) ? full : undefined;
  };
  const color = (value: unknown, fallback: string): string => parseHex(typeof value === 'string' ? value : undefined, fallback);
  const face = (value: unknown, fallback: FontWeight): FontWeight =>
    FACES.includes(value as FontWeight) ? (value as FontWeight) : fallback;
  const p = raw.palette ?? {};
  const store = raw.store && typeof raw.store.origin === 'string' ? storeOrigin(raw.store.origin) : undefined;
  return {
    slug,
    dir,
    nameAr: cleanDisplayText(String(raw.nameAr ?? slug), 40),
    tagline: cleanDisplayText(raw.tagline, 40) || undefined,
    motto: cleanDisplayText(raw.motto, 60) || undefined,
    vertical: raw.vertical === 'modest-fashion' ? 'modest-fashion' : 'general',
    audience: raw.audience === 'women' ? 'women' : 'general',
    palette: {
      paper: color(p.paper, '#FAF7F2'),
      paper2: color(p.paper2, '#F3ECE3'),
      ink: color(p.ink, '#1F0A1B'),
      ink2: color(p.ink2, '#5D4657'),
      plum: color(p.plum, '#4C0640'),
      velvet: color(p.velvet, '#1C0418'),
      gold: color(p.gold, '#9C6F22'),
      goldSoft: color(p.goldSoft, '#E7C48A'),
    },
    faces: { display: face(raw.faces?.display, 'bold'), script: face(raw.faces?.script, 'bold') },
    logo: {
      onDark: file(raw.logo?.onDark),
      onLight: file(raw.logo?.onLight),
      aspect: Number(raw.logo?.aspect) > 0 ? Number(raw.logo.aspect) : 1,
    },
    store: store
      ? { origin: store, shipsToAllGovernorates: raw.store.shipsToAllGovernorates === true }
      : undefined,
    cta: cleanDisplayText(raw.cta, 48) || ORDER_CTA,
    noMusic: raw.noMusic === true || raw.vertical === 'modest-fashion',
    voice: typeof raw.voice === 'string' && /^[A-Za-z]{2,30}$/.test(raw.voice.trim()) ? raw.voice.trim() : undefined,
    catalogFile: file(raw.catalog),
    adColours: Array.isArray(raw.adColours)
      ? raw.adColours.filter((name: unknown): name is string => typeof name === 'string' && name.trim() !== '').map((name: string) => name.trim())
      : [],
  };
}

/** https origin of a store address, or undefined. */
export function storeOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export interface ProjectBrand {
  slug?: string;
  name: string;
  color?: string;
  accent?: string;
  style?: Tone;
  handle?: string;
  industry?: string;
}

/**
 * The kit of a project, chosen by slug: a project with a brand folder gets its real logo, faces and
 * palette; every other project keeps the drawn badge in its own colours, as before.
 */
export function brandKitFor(project: ProjectBrand): BrandKit {
  const assets = loadBrandAssets(project.slug);
  const base: BrandKit = {
    name: project.name,
    color: project.color,
    accent: project.accent,
    style: project.style,
    handle: cleanHandle(project.handle),
    slug: project.slug,
    industry: project.industry,
  };
  if (!assets) return base;
  return { ...base, name: assets.nameAr, color: assets.palette.plum, accent: assets.palette.goldSoft, assets };
}

const MODEST_FASHION = /hijab|niqab|khimar|abaya|modest|حجاب|نقاب|خمار|خمر|طرح|عباي|إسدال|اسدال|محجب|منتقب/i;

/** Hijab, niqab and modest-wear businesses: real product photos only, women addressed in the feminine. */
export function isModestFashion(hint: string | undefined): boolean {
  return MODEST_FASHION.test(hint ?? '');
}

export function isFashionKit(kit: BrandKit): boolean {
  return kit.assets?.vertical === 'modest-fashion' || isModestFashion(`${kit.slug ?? ''} ${kit.name} ${kit.industry ?? ''}`);
}

/**
 * The full palette for the fashion layouts: the brand's own when it has a folder, otherwise derived
 * from the project colour (paper ground, the colour as plum, its deep tone as velvet).
 */
export function fashionPalette(kit: BrandKit): BrandPalette {
  if (kit.assets) return kit.assets.palette;
  const paper = createPalette(kit.color, 'paper', kit.accent);
  const deep = createPalette(kit.color, 'deep', kit.accent);
  return {
    paper: paper.paper,
    paper2: paper.groundAlt,
    ink: paper.ink,
    ink2: paper.textSoft,
    plum: paper.brand,
    velvet: deep.ground,
    gold: paper.textSoft,
    goldSoft: deep.accent,
  };
}

export const DEFAULT_STYLE: Tone = 'deep';

export function brandPalette(kit: BrandKit, tone: Tone = kit.style ?? DEFAULT_STYLE): Palette {
  return createPalette(kit.color, tone, kit.accent);
}

/** First letter of the first word, skipping the Arabic article ("ال"). */
export function brandInitial(name: string): string {
  const word = cleanDisplayText(name, 60).split(/\s+/)[0] ?? '';
  const stripped = word.startsWith('ال') && word.length > 3 ? word.slice(2) : word;
  return [...stripped][0]?.toUpperCase() ?? '•';
}

export function cleanHandle(value?: string | null): string | undefined {
  const handle = String(value ?? '').trim();
  return /^@[\w.]{2,40}$/.test(handle) ? handle : undefined;
}

/**
 * Badge + name (+ handle) at `edge`, growing inward. Returns the bottom edge.
 * `align` follows the headline: right for Arabic.
 */
export function drawBadge(
  doc: AssDocument,
  palette: Palette,
  kit: BrandKit,
  at: { edge: number; y: number; size: number; align: 'left' | 'right' | 'center'; maxWidth: number },
  timing: Timing = {}
): number {
  const { edge, y, size, align } = at;
  const name = fitText(cleanDisplayText(kit.name, 40), {
    maxWidth: at.maxWidth - size * 1.4, maxHeight: size * 0.75, maxLines: 1, maxEm: size * 0.62, minEm: 22, weight: 'bold',
  });
  const handleEm = Math.round(size * 0.4);
  const handle = kit.handle ? fitText(kit.handle, { maxWidth: at.maxWidth - size * 1.4, maxHeight: handleEm * 1.4, maxLines: 1, maxEm: handleEm, minEm: 18, weight: 'medium' }) : null;
  const textHeight = name.heightPx + (handle ? handle.heightPx + 4 : 0);
  const boxTop = y;
  const textTop = y + (size - textHeight) / 2;

  if (align === 'center') {
    const x = edge - size / 2;
    drawTile(doc, palette, kit, x, boxTop, size, timing);
    let bottom = doc.block(name, edge, boxTop + size + size * 0.25, 'center', { ...timing, color: palette.text });
    if (handle) bottom = doc.block(handle, edge, bottom + 6, 'center', { ...timing, color: palette.textSoft });
    return bottom;
  }
  const inward = align === 'right' ? -1 : 1;
  const tileX = align === 'right' ? edge - size : edge;
  drawTile(doc, palette, kit, tileX, boxTop, size, timing);
  const textEdge = edge + inward * size * 1.3;
  let bottom = doc.block(name, textEdge, textTop, align, { ...timing, color: palette.text });
  if (handle) bottom = doc.block(handle, textEdge, bottom + 4, align, { ...timing, color: palette.textSoft });
  return Math.max(bottom, boxTop + size);
}

function drawTile(doc: AssDocument, palette: Palette, kit: BrandKit, x: number, y: number, size: number, timing: Timing): void {
  doc.shape(roundRect(x, y, size, size, size * 0.28), { ...timing, fill: palette.buttonFill });
  doc.line(brandInitial(kit.name), x + size / 2, y + size / 2, size * 0.56, 'bold', 'center', { ...timing, color: palette.buttonText });
}

/** The accent bar under every headline: the one mark that is always in the same place. */
export function drawSignatureBar(
  doc: AssDocument,
  palette: Palette,
  at: { edge: number; y: number; align: 'left' | 'right' | 'center'; width?: number },
  timing: Timing = {}
): number {
  const width = at.width ?? 150;
  const height = 14;
  const x = at.align === 'right' ? at.edge - width : at.align === 'center' ? at.edge - width / 2 : at.edge;
  doc.shape(roundRect(x, at.y, width, height, height / 2), { ...timing, fill: palette.accent });
  return at.y + height;
}
