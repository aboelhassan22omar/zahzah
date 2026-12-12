/**
 * Posters for fashion brands, built only from real product pictures (owner, 2026-12-11).
 *   window   the piece in an arched window on paper, gold hairline, name, price, WhatsApp
 *   colours  a grid of the piece in its real colours, "متوفر بـ N لون"
 *   trust    velvet card: logo, the piece, and the store's promises (only those the store confirms)
 * Every size is computed from the canvas: 4:5, 1:1, 9:16 (and 16:9) all keep their margins, and
 * text is fitted to its box, so nothing leaves the canvas or runs into another element.
 */
import { AssDocument, ellipse, place, polygon, roundRect, type Path } from './ass.js';
import { highlightWord, withHighlight } from './motion.js';
import { fashionPalette, type BrandKit, type BrandPalette } from './brandKit.js';
import { composeStill, type Box, type LogoLayer, type PhotoLayer, type StillSpec } from './compose.js';
import type { FontWeight } from './fonts.js';
import type { AspectRatio } from './poster.js';
import { colourCountLabel, priceLabel, type ProductFacts, type Shot } from './productSource.js';
import { cleanDisplayText, fitText, measureText, type FittedText } from './textLayout.js';

export type FashionLayout = 'window' | 'colours' | 'trust' | 'offer' | 'hook';
/** offer and hook are the ad layouts (2026-12-12): big headline with a gold word, huge price, pills, big button. */
export const FASHION_LAYOUTS: readonly FashionLayout[] = ['window', 'colours', 'trust', 'offer', 'hook'];

const CANVAS: Record<AspectRatio, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export interface Promises {
  cashOnDelivery: boolean;
  shipsToAllGovernorates: boolean;
}

export interface FashionPosterInput {
  layout: FashionLayout;
  aspectRatio: AspectRatio;
  kit: BrandKit;
  product: ProductFacts;
  shots: Shot[];
  /** Copy headline; the window layout prints it on tall canvases only. */
  headline?: string;
  cta?: string;
  promises?: Promises;
}

/** What a layout needs to be possible. */
export function layoutFits(layout: FashionLayout, product: ProductFacts, shots: Shot[], promises?: Promises): boolean {
  if (shots.length === 0) return false;
  if (layout === 'colours') return distinctColourShots(shots).length >= 3;
  if (layout === 'trust') return Boolean(promises?.cashOnDelivery && promises.shipsToAllGovernorates);
  if (layout === 'offer') return Boolean(product.priceEgp);
  return true;
}

/** The layout for a post: rotates, skipping layouts the product or the store cannot support. */
export function chooseLayout(rotation: number, product: ProductFacts, shots: Shot[], promises?: Promises): FashionLayout {
  for (let i = 0; i < FASHION_LAYOUTS.length; i += 1) {
    const layout = FASHION_LAYOUTS[(Math.abs(rotation) + i) % FASHION_LAYOUTS.length];
    if (layoutFits(layout, product, shots, promises)) return layout;
  }
  return 'window';
}

function distinctColourShots(shots: Shot[]): Shot[] {
  const seen = new Set<string>();
  return shots.filter((shot) => {
    if (shot.view === 'back') return false;
    const key = shot.colour ?? shot.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The product name as the display face can set it (its Arabic subset has no brackets). */
export function displayName(product: ProductFacts): string {
  return cleanDisplayText(product.nameAr.replace(/[()[\]{}]/g, ' '), 60);
}

function detailLine(product: ProductFacts): string {
  const parts = [product.material ?? product.fabric];
  if (product.colourCount > 1) parts.push(`متوفر بـ${colourCountLabel(product.colourCount)}`);
  return cleanDisplayText(parts.filter(Boolean).join('، '), 70);
}

// ---------------------------------------------------------------- shapes

const K = 0.5522847;

/** A window with a round top and square foot, the arch of the store's category windows. */
export function arch(box: Box): Path {
  const { x, y, w, h } = box;
  const r = Math.min(w / 2, h);
  const k = r * K;
  return [
    ['m', x, y + h],
    ['l', x, y + r],
    ['b', x, y + r - k, x + r - k, y, x + r, y],
    ['b', x + r + k, y, x + w, y + r - k, x + w, y + r],
    ['l', x + w, y + h],
    ['l', x, y + h],
  ];
}

const grow = (box: Box, d: number): Box => ({ x: box.x - d, y: box.y - d, w: box.w + 2 * d, h: box.h + 2 * d });

/** A 2px line around an arch, `gap` px away from it. */
function archHairline(doc: AssDocument, box: Box, gap: number, color: string, ground: string, width = 2): void {
  doc.shape(arch(grow(box, gap + width)), { fill: color });
  doc.shape(arch(grow(box, gap)), { fill: ground });
}

function rect(x: number, y: number, w: number, h: number): Path {
  return polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
}

// ---------------------------------------------------------------- the layout engine

interface Ctx {
  W: number;
  H: number;
  palette: BrandPalette;
  kit: BrandKit;
  under: AssDocument;
  over: AssDocument;
  photos: PhotoLayer[];
  logos: LogoLayer[];
  /** Everything drawn, for the overlap and margin checks. */
  boxes: Array<{ name: string; box: Box }>;
}

/** A piece of a vertical stack: a fixed height, or the flexible picture that takes the rest. */
interface Item {
  name: string;
  height: number;
  flex?: boolean;
  /** Space above the item. */
  gap?: number;
  draw(ctx: Ctx, top: number, height: number): void;
}

/** Places items from `top` to `bottom`; a flexible item gets whatever the fixed ones leave. */
function stack(ctx: Ctx, items: Item[], top: number, bottom: number): void {
  const fixed = items.reduce((sum, item) => sum + (item.flex ? 0 : item.height) + (item.gap ?? 0), 0);
  const flexCount = items.filter((item) => item.flex).length;
  const flexHeight = flexCount ? Math.max(0, (bottom - top - fixed) / flexCount) : 0;
  // Without a flexible item the group is centred in the space.
  let y = flexCount ? top : top + Math.max(0, (bottom - top - fixed) / 2);
  for (const item of items) {
    y += item.gap ?? 0;
    const height = item.flex ? flexHeight : item.height;
    item.draw(ctx, y, height);
    y += height;
  }
}

function fitted(text: string, maxWidth: number, maxEm: number, minEm: number, weight: FontWeight, maxLines = 1, leading?: number): FittedText {
  return fitText(text, { maxWidth, maxHeight: maxEm * (leading ?? 1.32) * maxLines, maxLines, maxEm, minEm, weight, leading });
}

function textItem(name: string, text: FittedText, cx: number, color: string, gap = 0, opacity?: number): Item {
  return {
    name,
    height: text.heightPx,
    gap,
    draw(ctx, top) {
      ctx.over.block(text, cx, top, 'center', { color, opacity });
      ctx.boxes.push({ name, box: { x: cx - text.widthPx / 2, y: top, w: text.widthPx, h: text.heightPx } });
    },
  };
}

interface PillSpec {
  text: string;
  em: number;
  weight: FontWeight;
  fill: string;
  color: string;
  /** Drawn as a line in this colour around the ground colour. */
  outline?: { color: string; ground: string };
}

function pillWidth(spec: PillSpec, height: number): number {
  return measureText(spec.text, spec.em, spec.weight) + height * 0.95;
}

/** One or two pills side by side, centred on cx, shrunk together until they fit maxWidth. */
function pillRow(name: string, specs: PillSpec[], cx: number, maxWidth: number, height: number, gap = 0): Item {
  const between = 20;
  let scale = 1;
  const total = () => specs.reduce((sum, spec) => sum + pillWidth({ ...spec, em: spec.em * scale }, height), 0) + between * (specs.length - 1);
  while (total() > maxWidth && scale > 0.6) scale *= 0.95;
  return {
    name,
    height,
    gap,
    draw(ctx, top) {
      // Right to left: the first pill sits on the reading side.
      let x = cx + total() / 2;
      for (const spec of specs) {
        const em = spec.em * scale;
        const w = pillWidth({ ...spec, em }, height);
        x -= w;
        const r = height / 2;
        if (spec.outline) {
          ctx.over.shape(roundRect(x, top, w, height, r), { fill: spec.outline.color });
          ctx.over.shape(roundRect(x + 2.5, top + 2.5, w - 5, height - 5, r - 2.5), { fill: spec.outline.ground });
        } else {
          ctx.over.shape(roundRect(x, top, w, height, r), { fill: spec.fill });
        }
        ctx.over.line(spec.text, x + w / 2, top + height / 2, em, spec.weight, 'center', { color: spec.color });
        ctx.boxes.push({ name: `${name}:${spec.text}`, box: { x, y: top, w, h: height } });
        x -= between;
      }
    },
  };
}

/** Crown over the name (and the tagline), centred. Without a logo file the name stands alone. */
function lockupItem(ctx: Ctx, cx: number, crownH: number, dark: boolean, withTagline: boolean, gap = 0): Item {
  const assets = ctx.kit.assets;
  const logo = dark ? assets?.logo.onDark : assets?.logo.onLight;
  const nameText = fitted(cleanDisplayText(assets?.nameAr ?? ctx.kit.name, 40), ctx.W * 0.7, crownH * 0.95, 30, assets?.faces.script ?? 'bold', 1, 1.15);
  const tagline = withTagline && assets?.tagline ? fitted(assets.tagline, ctx.W * 0.6, crownH * 0.36, 20, 'medium', 1, 1.2) : undefined;
  const crown = logo ? crownH : 0;
  const height = crown + (crown ? crownH * 0.12 : 0) + nameText.heightPx + (tagline ? tagline.heightPx : 0);
  return {
    name: 'lockup',
    height,
    gap,
    draw(c, top) {
      let y = top;
      if (logo) {
        const w = crownH * (assets?.logo.aspect ?? 1);
        c.logos.push({ path: logo, box: { x: cx - w / 2, y, w, h: crownH } });
        y += crownH + crownH * 0.12;
      }
      const p = c.palette;
      y = c.over.block(nameText, cx, y, 'center', { color: dark ? p.goldSoft : p.plum });
      if (tagline) c.over.block(tagline, cx, y, 'center', { color: dark ? p.paper : p.ink2, opacity: dark ? 0.82 : 1 });
      const w = Math.max(nameText.widthPx, tagline?.widthPx ?? 0, logo ? crownH * (assets?.logo.aspect ?? 1) : 0);
      c.boxes.push({ name: 'lockup', box: { x: cx - w / 2, y: top, w, h: height } });
    },
  };
}

/** The photo in an arch with a gold hairline; the arch keeps a garment-friendly shape. */
function archPhotoItem(shot: Shot, cx: number, maxWidth: number, line: { color: string; ground: string }, gap = 0, ratio = 0.78): Item {
  const ring = 18;
  return {
    name: 'photo',
    height: 0,
    flex: true,
    gap,
    draw(ctx, top, height) {
      const h = Math.max(120, height - ring * 2);
      const w = Math.min(maxWidth - ring * 2, h * ratio);
      const box = { x: cx - w / 2, y: top + ring, w, h };
      archHairline(ctx.under, box, ring - 2, line.color, line.ground);
      ctx.photos.push({ path: shot.path, box, mask: arch(box), focus: { x: 0.5, y: 0.3 } });
      ctx.boxes.push({ name: 'photo', box: grow(box, ring) });
    },
  };
}

// ---------------------------------------------------------------- layouts

function newCtx(input: FashionPosterInput): Ctx {
  const { width: W, height: H } = CANVAS[input.aspectRatio];
  return {
    W,
    H,
    palette: fashionPalette(input.kit),
    kit: input.kit,
    under: new AssDocument(W, H),
    over: new AssDocument(W, H),
    photos: [],
    logos: [],
    boxes: [],
  };
}

/** Margins and the areas the apps cover on tall canvases. */
function frame(ctx: Ctx, aspect: AspectRatio): { top: number; bottom: number; side: number } {
  if (aspect === '9:16') return { top: 190, bottom: ctx.H - 300, side: 84 };
  if (aspect === '4:5') return { top: 64, bottom: ctx.H - 64, side: 72 };
  return { top: 60, bottom: ctx.H - 60, side: 72 };
}

const landscape = (aspect: AspectRatio) => aspect === '1:1' || aspect === '16:9';

/** Website or WhatsApp ordering only (owner): phone call words are rejected and replaced. */
export function whatsappCta(cta: string | undefined, fallback = 'اطلبي من الموقع أو على واتساب'): string {
  const text = cleanDisplayText(cta, 36);
  return text && /(واتساب|الموقع)/.test(text) && !/كلم|اتصل|كال|تليفون|رن/.test(text) ? text : fallback;
}

function ctaText(input: FashionPosterInput): string {
  return whatsappCta(input.cta, input.kit.assets?.cta);
}

function salesPills(ctx: Ctx, input: FashionPosterInput, cx: number, maxWidth: number, height: number, dark: boolean, gap: number): Item {
  const p = ctx.palette;
  const price = priceLabel(input.product.priceEgp);
  const em = height * 0.4;
  const cta: PillSpec = dark
    ? { text: ctaText(input), em, weight: 'bold', fill: p.goldSoft, color: p.velvet }
    : { text: ctaText(input), em, weight: 'bold', fill: p.paper, color: p.ink, outline: { color: p.ink, ground: p.paper } };
  const specs: PillSpec[] = price
    ? [cta, dark
        ? { text: price, em, weight: 'bold', fill: p.velvet, color: p.goldSoft, outline: { color: p.goldSoft, ground: p.velvet } }
        : { text: price, em, weight: 'bold', fill: p.plum, color: p.paper }]
    : [{ ...cta, ...(dark ? {} : { fill: p.plum, color: p.paper, outline: undefined }) }];
  return pillRow('pills', specs, cx, maxWidth, height, gap);
}

function windowLayout(ctx: Ctx, input: FashionPosterInput): void {
  const p = ctx.palette;
  const f = frame(ctx, input.aspectRatio);
  const shot = input.shots[0];
  const name = displayName(input.product);
  const nameFace = ctx.kit.assets?.faces.display ?? 'bold';
  const detail = detailLine(input.product);

  if (landscape(input.aspectRatio)) {
    // Arch on the reading side (right), the words in a column beside it.
    const archW = Math.round(ctx.W * (input.aspectRatio === '16:9' ? 0.3 : 0.46));
    const archCx = ctx.W - f.side - archW / 2;
    stack(ctx, [archPhotoItem(shot, archCx, archW, { color: p.gold, ground: p.paper }, 0, 0.62)], f.top, f.bottom);
    const colRight = ctx.W - f.side - archW - 56;
    const colW = colRight - f.side;
    const cx = f.side + colW / 2;
    const items: Item[] = [
      lockupItem(ctx, cx, 64, false, true),
      textItem('name', fitted(name, colW, 74, 40, nameFace, 3), cx, p.ink, 64),
      ...(detail ? [textItem('detail', fitted(detail, colW, 30, 22, 'medium', 2), cx, p.ink2, 18)] : []),
      hairlineItem(ctx, cx, 120, p.gold, 36),
      salesPillsColumn(ctx, input, cx, colW, 80, false, 36),
    ];
    stack(ctx, items, f.top, f.bottom);
    return;
  }

  const width = ctx.W - f.side * 2;
  const cx = ctx.W / 2;
  const tall = input.aspectRatio === '9:16';
  const headline = tall ? cleanDisplayText(input.headline, 70) : '';
  const items: Item[] = [
    lockupItem(ctx, cx, tall ? 76 : 58, false, false),
    ...(headline && headline !== name ? [textItem('headline', fitted(headline, width, 46, 32, 'medium', 2), cx, p.ink2, 30)] : []),
    archPhotoItem(shot, cx, width, { color: p.gold, ground: p.paper }, tall ? 40 : 30),
    textItem('name', fitted(name, width, tall ? 78 : 66, 42, nameFace, 2), cx, p.ink, tall ? 36 : 26),
    ...(detail ? [textItem('detail', fitted(detail, width, tall ? 34 : 30, 22, 'medium'), cx, p.ink2, 10)] : []),
    salesPills(ctx, input, cx, width, tall ? 96 : 84, false, tall ? 40 : 30),
  ];
  stack(ctx, items, f.top, f.bottom);
}

/** Price and WhatsApp one above the other, for narrow columns. */
function salesPillsColumn(ctx: Ctx, input: FashionPosterInput, cx: number, width: number, height: number, dark: boolean, gap: number): Item {
  const price = priceLabel(input.product.priceEgp);
  const p = ctx.palette;
  const em = height * 0.4;
  const priceItem = price
    ? pillRow('price', [dark
        ? { text: price, em, weight: 'bold', fill: p.velvet, color: p.goldSoft, outline: { color: p.goldSoft, ground: p.velvet } }
        : { text: price, em, weight: 'bold', fill: p.plum, color: p.paper }], cx, width, height)
    : undefined;
  const cta = pillRow('cta', [dark
    ? { text: ctaText(input), em, weight: 'bold', fill: p.goldSoft, color: p.velvet }
    : { text: ctaText(input), em, weight: 'bold', fill: p.paper, color: p.ink, outline: { color: p.ink, ground: p.paper } }], cx, width, height);
  return {
    name: 'pills',
    height: height * (priceItem ? 2 : 1) + (priceItem ? 16 : 0),
    gap,
    draw(c, top) {
      if (priceItem) priceItem.draw(c, top, height);
      cta.draw(c, top + (priceItem ? height + 16 : 0), height);
    },
  };
}

function hairlineItem(ctx: Ctx, cx: number, width: number, color: string, gap: number): Item {
  return {
    name: 'hairline',
    height: 2,
    gap,
    draw(c, top) {
      c.over.shape(rect(cx - width / 2, top, width, 2), { fill: color });
      c.over.shape(polygon([[cx, top - 7], [cx + 7, top + 1], [cx, top + 9], [cx - 7, top + 1]]), { fill: color });
    },
  };
}

interface Grid {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
}

/** Columns and rows that give the most cells closest to a portrait 3:4 window. */
export function planGrid(count: number, width: number, height: number, label: number, gapX: number, gapY: number): Grid | undefined {
  let best: { grid: Grid; score: number } | undefined;
  for (let cols = 2; cols <= 4; cols += 1) {
    for (let rows = 1; rows <= 3; rows += 1) {
      const cells = cols * rows;
      if (cells > count || cells < 3) continue;
      // A grid with an empty corner looks unfinished: only full grids.
      const cellW = (width - gapX * (cols - 1)) / cols;
      const cellH = (height - gapY * (rows - 1)) / rows - label;
      if (cellW < 150 || cellH < 150) continue;
      const ratio = cellW / cellH;
      const score = Math.abs(Math.log(ratio / 0.76)) * 3 - Math.min(cells, 9) * 0.12;
      if (!best || score < best.score) best = { grid: { cols, rows, cellW, cellH }, score };
    }
  }
  return best?.grid;
}

function coloursLayout(ctx: Ctx, input: FashionPosterInput): void {
  const p = ctx.palette;
  const f = frame(ctx, input.aspectRatio);
  const width = ctx.W - f.side * 2;
  const cx = ctx.W / 2;
  const tall = input.aspectRatio === '9:16';
  const shots = distinctColourShots(input.shots);
  const nameFace = ctx.kit.assets?.faces.display ?? 'bold';
  const count = input.product.colourCount > 1 ? input.product.colourCount : shots.length;
  const labelH = tall ? 58 : 50;

  const gridItem: Item = {
    name: 'grid',
    height: 0,
    flex: true,
    gap: tall ? 44 : 30,
    draw(c, top, height) {
      const grid = planGrid(shots.length, width, height, labelH, 22, 24);
      if (!grid) return;
      const usedW = grid.cols * grid.cellW + (grid.cols - 1) * 22;
      const ratio = Math.min(grid.cellW / grid.cellH, 0.9);
      const cellW = Math.min(grid.cellW, grid.cellH * ratio);
      const step = cellW + 22;
      const left = cx - (grid.cols * cellW + (grid.cols - 1) * 22) / 2;
      const rowH = grid.cellH + labelH;
      const usedH = grid.rows * rowH + (grid.rows - 1) * 24;
      const y0 = top + (height - usedH) / 2;
      shots.slice(0, grid.cols * grid.rows).forEach((shot, i) => {
        // Right to left, like reading.
        const col = grid.cols - 1 - (i % grid.cols);
        const row = Math.floor(i / grid.cols);
        const box = { x: left + col * step, y: y0 + row * (rowH + 24), w: cellW, h: grid.cellH };
        c.under.shape(arch(grow(box, 1.5)), { fill: p.gold, opacity: 0.55 });
        c.photos.push({ path: shot.path, box, mask: arch(box), focus: { x: 0.5, y: 0.22 }, zoom: 1.18 });
        const label = fitText(shot.colour ?? '', { maxWidth: cellW - 40, maxHeight: labelH * 0.7, maxLines: 1, maxEm: tall ? 30 : 27, minEm: 18, weight: 'medium' });
        const swatch = 13;
        const labelY = box.y + box.h + labelH * 0.52;
        const total = label.widthPx + (shot.hex ? swatch * 2 + 10 : 0);
        const labelRight = box.x + cellW / 2 + total / 2;
        if (shot.hex) {
          c.over.shape(ellipse(labelRight - swatch, labelY, swatch + 1.5), { fill: p.gold, opacity: 0.6 });
          c.over.shape(ellipse(labelRight - swatch, labelY, swatch), { fill: shot.hex });
        }
        c.over.line(label.lines[0] ?? '', labelRight - (shot.hex ? swatch * 2 + 10 : 0), labelY, label.emPx, label.weight, 'right', { color: p.ink2 });
        c.boxes.push({ name: `cell${i}`, box: { x: box.x, y: box.y, w: cellW, h: box.h + labelH } });
      });
      void usedW;
    },
  };

  const items: Item[] = [
    lockupItem(ctx, cx, tall ? 64 : 50, false, false),
    textItem('name', fitted(displayName(input.product), width, tall ? 72 : 60, 40, nameFace, 1), cx, p.ink, tall ? 30 : 20),
    textItem('count', fitted(`متوفر بـ${colourCountLabel(count)}`, width, tall ? 36 : 31, 22, 'bold'), cx, p.plum, 6),
    gridItem,
    salesPills(ctx, input, cx, width, tall ? 96 : 80, false, tall ? 40 : 30),
  ];
  stack(ctx, items, f.top, f.bottom);
}

type Icon = 'quality' | 'shipping' | 'cash';

/** Line-art icons in gold, drawn as shapes, about `s` px across. */
function drawIcon(doc: AssDocument, icon: Icon, cx: number, cy: number, s: number, gold: string, ground: string): void {
  const pt = (x: number, y: number): [number, number] => [cx + x * s, cy + y * s];
  if (icon === 'quality') {
    // A cut gem.
    doc.shape(polygon([pt(-0.3, -0.34), pt(0.3, -0.34), pt(0.5, -0.1), pt(0, 0.42), pt(-0.5, -0.1)]), { fill: gold });
    doc.shape(polygon([pt(-0.5, -0.1), pt(0.5, -0.1), pt(0.5, -0.05), pt(-0.5, -0.05)]), { fill: ground });
    doc.shape(polygon([pt(-0.12, -0.34), pt(-0.08, -0.34), pt(0.02, 0.4), pt(-0.02, 0.4)]), { fill: ground, opacity: 0.6 });
    doc.shape(polygon([pt(0.08, -0.34), pt(0.12, -0.34), pt(0.02, 0.4), pt(-0.02, 0.4)]), { fill: ground, opacity: 0.6 });
    return;
  }
  if (icon === 'shipping') {
    // A delivery van, cab to the left (it drives towards the reading direction's end).
    doc.shape(roundRect(cx - 0.1 * s, cy - 0.32 * s, 0.6 * s, 0.46 * s, 0.04 * s), { fill: gold });
    doc.shape(polygon([pt(-0.13, -0.18), pt(-0.32, -0.18), pt(-0.5, 0.0), pt(-0.5, 0.14), pt(-0.13, 0.14)]), { fill: gold });
    doc.shape(polygon([pt(-0.2, -0.12), pt(-0.31, -0.12), pt(-0.42, -0.01), pt(-0.2, -0.01)]), { fill: ground });
    for (const x of [-0.3, 0.3]) {
      doc.shape(ellipse(cx + x * s, cy + 0.2 * s, 0.12 * s), { fill: ground });
      doc.shape(ellipse(cx + x * s, cy + 0.2 * s, 0.09 * s), { fill: gold });
    }
    return;
  }
  // Cash: a banknote.
  doc.shape(roundRect(cx - 0.5 * s, cy - 0.3 * s, s, 0.6 * s, 0.06 * s), { fill: gold });
  doc.shape(roundRect(cx - 0.42 * s, cy - 0.22 * s, 0.84 * s, 0.44 * s, 0.04 * s), { fill: ground });
  doc.shape(ellipse(cx, cy, 0.14 * s), { fill: gold });
  doc.shape(ellipse(cx - 0.3 * s, cy, 0.04 * s), { fill: gold });
  doc.shape(ellipse(cx + 0.3 * s, cy, 0.04 * s), { fill: gold });
}

/** The promises the store confirms; quality is the brand's own word about its pieces. */
export function promiseList(promises: Promises | undefined): Array<{ icon: Icon; text: string }> {
  const list: Array<{ icon: Icon; text: string }> = [{ icon: 'quality', text: 'جودة عالية' }];
  if (promises?.shipsToAllGovernorates) list.push({ icon: 'shipping', text: 'الشحن لكل المحافظات' });
  if (promises?.cashOnDelivery) list.push({ icon: 'cash', text: 'الدفع عند الاستلام' });
  return list;
}

function promisesItem(ctx: Ctx, list: Array<{ icon: Icon; text: string }>, cx: number, width: number, ring: number, gap: number): Item {
  const p = ctx.palette;
  const colW = width / list.length;
  const labels = list.map((item) => fitText(item.text, { maxWidth: colW - 16, maxHeight: ring * 0.62, maxLines: 2, maxEm: ring * 0.27, minEm: 18, weight: 'medium', leading: 1.2 }));
  const labelH = Math.max(...labels.map((l) => l.heightPx));
  return {
    name: 'promises',
    height: ring + 14 + labelH,
    gap,
    draw(c, top) {
      list.forEach((item, i) => {
        // First promise on the right.
        const x = cx + width / 2 - colW * (i + 0.5);
        const cy = top + ring / 2;
        c.over.shape(ellipse(x, cy, ring / 2), { fill: p.goldSoft, opacity: 0.9 });
        c.over.shape(ellipse(x, cy, ring / 2 - 2.5), { fill: p.velvet });
        drawIcon(c.over, item.icon, x, cy, ring * 0.46, p.goldSoft, p.velvet);
        c.over.block(labels[i], x, top + ring + 14, 'center', { color: p.paper });
        c.boxes.push({ name: `promise${i}`, box: { x: x - colW / 2 + 8, y: top, w: colW - 16, h: ring + 14 + labels[i].heightPx } });
      });
    },
  };
}

function velvetGround(ctx: Ctx): void {
  const p = ctx.palette;
  // A soft plum light behind the piece, built from thin sheets so it has no banding edge.
  const steps = 26;
  for (let i = 0; i < steps; i += 1) {
    const r = ctx.W * (0.95 - (i / steps) * 0.75);
    ctx.under.shape(ellipse(ctx.W / 2, ctx.H * 0.42, r, r * (ctx.H / ctx.W) * 0.62), { fill: p.plum, opacity: 0.06 });
  }
  // Gold frame, inset.
  const inset = Math.round(Math.min(ctx.W, ctx.H) * 0.035);
  const t = 1.6;
  const color = { fill: p.goldSoft, opacity: 0.5 };
  ctx.under.shape(rect(inset, inset, ctx.W - inset * 2, t), color);
  ctx.under.shape(rect(inset, ctx.H - inset - t, ctx.W - inset * 2, t), color);
  ctx.under.shape(rect(inset, inset, t, ctx.H - inset * 2), color);
  ctx.under.shape(rect(ctx.W - inset - t, inset, t, ctx.H - inset * 2), color);
}

function trustLayout(ctx: Ctx, input: FashionPosterInput): void {
  const p = ctx.palette;
  const f = frame(ctx, input.aspectRatio);
  velvetGround(ctx);
  const shot = input.shots[0];
  const list = promiseList(input.promises);
  const nameFace = ctx.kit.assets?.faces.display ?? 'bold';
  const price = priceLabel(input.product.priceEgp);
  const side = f.side + 16;

  if (landscape(input.aspectRatio)) {
    const archW = Math.round(ctx.W * (input.aspectRatio === '16:9' ? 0.28 : 0.4));
    const archCx = ctx.W - side - archW / 2;
    stack(ctx, [archPhotoItem(shot, archCx, archW, { color: p.goldSoft, ground: p.velvet }, 0, 0.66)], f.top + 20, f.bottom - 20);
    const colW = ctx.W - side * 2 - archW - 50;
    const cx = side + colW / 2;
    stack(ctx, [
      lockupItem(ctx, cx, 70, true, true),
      textItem('name', fitted(displayName(input.product), colW, 56, 34, nameFace, 2), cx, p.paper, 40),
      ...(price ? [textItem('price', fitted(price, colW, 40, 26, 'bold'), cx, p.goldSoft, 10)] : []),
      promisesItem(ctx, list, cx, colW, 92, 40),
      pillRow('cta', [{ text: ctaText(input), em: 30, weight: 'bold', fill: p.goldSoft, color: p.velvet }], cx, colW, 78, 40),
    ], f.top + 20, f.bottom - 20);
    return;
  }

  const tall = input.aspectRatio === '9:16';
  const width = ctx.W - side * 2;
  const cx = ctx.W / 2;
  stack(ctx, [
    lockupItem(ctx, cx, tall ? 86 : 66, true, true, 12),
    archPhotoItem(shot, cx, width * 0.62, { color: p.goldSoft, ground: p.velvet }, tall ? 40 : 26, 0.74),
    textItem('name', fitted(displayName(input.product), width, tall ? 66 : 54, 36, nameFace, 1), cx, p.paper, tall ? 30 : 20),
    ...(price ? [textItem('price', fitted(price, width, tall ? 42 : 36, 24, 'bold'), cx, p.goldSoft, 4)] : []),
    promisesItem(ctx, list, cx, width, tall ? 116 : 96, tall ? 44 : 30),
    pillRow('cta', [{ text: ctaText(input), em: tall ? 36 : 32, weight: 'bold', fill: p.goldSoft, color: p.velvet }], cx, width, tall ? 96 : 82, tall ? 44 : 32),
  ], f.top + 8, f.bottom - 8);
}

// ---------------------------------------------------------------- ad layouts (2026-12-12)

/** A headline of up to `lines` lines with one word in the accent colour. */
function headlineItem(name: string, text: string, cx: number, width: number, maxEm: number, minEm: number, face: FontWeight, color: string, accent: string, gap: number, lines = 2): Item {
  const fittedText = fitText(text, { maxWidth: width, maxHeight: maxEm * 1.3 * lines, maxLines: lines, maxEm, minEm, weight: face, leading: 1.3 });
  const gold = highlightWord(text);
  return {
    name,
    height: fittedText.heightPx,
    gap,
    draw(ctx, top) {
      fittedText.lines.forEach((line, i) => {
        const word = gold && line.split(' ').includes(gold) ? gold : undefined;
        ctx.over.line(withHighlight(line, word, color, accent), cx, top + fittedText.leadingPx * (i + 0.5), fittedText.emPx, fittedText.weight, 'center', { color });
      });
      ctx.boxes.push({ name, box: { x: cx - fittedText.widthPx / 2, y: top, w: fittedText.widthPx, h: fittedText.heightPx } });
    },
  };
}

/** Soft light behind the middle of a dark poster. */
function velvetLights(ctx: Ctx): void {
  const p = ctx.palette;
  ctx.under.shape(ellipse(ctx.W * 0.18, ctx.H * 0.12, ctx.W * 0.5, ctx.W * 0.55), { fill: p.plum, opacity: 0.9, blur: ctx.W * 0.22 });
  ctx.under.shape(ellipse(ctx.W * 0.9, ctx.H * 0.85, ctx.W * 0.5, ctx.W * 0.55), { fill: p.plum, opacity: 0.75, blur: ctx.W * 0.22 });
  ctx.under.shape(ellipse(ctx.W * 0.5, ctx.H * 0.52, ctx.W * 0.36, ctx.W * 0.4), { fill: p.gold, opacity: 0.22, blur: ctx.W * 0.16 });
}

/** The big call to action: a gold button with a soft glow under it. */
function bigButton(ctx: Ctx, text: string, cx: number, maxWidth: number, height: number, fill: string, color: string, shine: string | undefined, gap: number): Item {
  return {
    name: 'cta',
    height,
    gap,
    draw(c, top) {
      let em = height * 0.4;
      const natural = measureText(text, em, 'bold') + height * 1.4;
      const w = Math.min(maxWidth, Math.max(natural, maxWidth * 0.72));
      if (natural > maxWidth) em *= (maxWidth - height * 1.1) / (natural - height * 1.4);
      const x = cx - w / 2;
      if (shine) c.under.shape(roundRect(x + 20, top + height * 0.25, w - 40, height * 0.9, height / 2), { fill: shine, opacity: 0.55, blur: height * 0.35 });
      c.over.shape(roundRect(x, top, w, height, height / 2), { fill });
      c.over.line(text, cx, top + height / 2, em, 'bold', 'center', { color });
      c.boxes.push({ name: 'cta', box: { x, y: top, w, h: height } });
    },
  };
}

/** Pills stacked in a column, centred on cx. */
function pillColumn(c: Ctx, texts: string[], cx: number, top: number, maxWidth: number, height: number, fill: string, color: string, line: string, dot: string): number {
  let y = top;
  texts.forEach((text, i) => {
    let em = height * 0.38;
    let w = measureText(text, em, 'medium') + height * 1.3;
    if (w > maxWidth) {
      em *= (maxWidth - height * 1.3) / (w - height * 1.3);
      w = maxWidth;
    }
    const x = cx - w / 2;
    c.over.shape(roundRect(x, y, w, height, height / 2), { fill: line });
    c.over.shape(roundRect(x + 2, y + 2, w - 4, height - 4, height / 2 - 2), { fill });
    c.over.shape(ellipse(x + w - height * 0.48, y + height / 2, height * 0.09), { fill: dot });
    c.over.line(text, cx - height * 0.15, y + height / 2, em, 'medium', 'center', { color });
    c.boxes.push({ name: `pill${i}`, box: { x, y, w, h: height } });
    y += height + height * 0.28;
  });
  return y;
}

function factPills(input: FashionPosterInput): string[] {
  const product = input.product;
  const facts: string[] = [];
  const material = cleanDisplayText(product.material ?? product.fabric, 40);
  if (material) facts.push(material);
  if (product.colourCount > 1) facts.push(`متوفر بـ${colourCountLabel(product.colourCount)}`);
  if (input.promises?.cashOnDelivery) facts.push('الدفع عند الاستلام');
  else if (input.promises?.shipsToAllGovernorates) facts.push('الشحن لكل المحافظات');
  return facts.slice(0, 3);
}

/** Velvet ad: headline with a gold word, the piece in an arch, a huge real price with pills, big button. */
function offerLayout(ctx: Ctx, input: FashionPosterInput): void {
  const p = ctx.palette;
  const f = frame(ctx, input.aspectRatio);
  velvetLights(ctx);
  const width = ctx.W - f.side * 2;
  const cx = ctx.W / 2;
  const tall = input.aspectRatio === '9:16';
  const wide = input.aspectRatio === '16:9';
  const headline = cleanDisplayText(input.headline, 60) || displayName(input.product);
  const shot = input.shots[0];
  const price = String(Math.round(input.product.priceEgp ?? 0));
  const raised = mixHex(p.velvet, p.plum, 0.6);
  const facts = factPills(input);
  const unit = Math.min(ctx.W, ctx.H);

  const body: Item = {
    name: 'body',
    height: 0,
    flex: true,
    gap: unit * 0.035,
    draw(c, top, height) {
      // The arch on the reading side (right), the price column beside it.
      const archH = height - 36;
      const archW = Math.min(width * (wide ? 0.34 : 0.46), archH * 0.74);
      const archBox = { x: cx + width / 2 - archW - 18, y: top + 18, w: archW, h: archH };
      archHairline(c.under, archBox, 14, p.goldSoft, p.velvet, 2.5);
      c.photos.push({ path: shot.path, box: archBox, mask: arch(archBox), focus: { x: 0.5, y: 0.3 } });
      c.boxes.push({ name: 'photo', box: grow(archBox, 18) });
      const colRight = archBox.x - 18 - unit * 0.05;
      const colW = colRight - (cx - width / 2);
      const colCx = cx - width / 2 + colW / 2;
      const priceFit = fitText(price, { maxWidth: colW, maxHeight: height * 0.36, maxLines: 1, maxEm: unit * 0.24, minEm: 50, weight: 'bold', leading: 1 });
      const unitFit = fitText('جنيه', { maxWidth: colW, maxHeight: unit * 0.07, maxLines: 1, maxEm: unit * 0.06, minEm: 24, weight: 'bold', leading: 1.2 });
      // The pills take what the price leaves; on short canvases fewer and smaller pills.
      const room = height - priceFit.heightPx - unitFit.heightPx - unit * 0.04;
      const shown = facts.slice(0, Math.max(0, Math.min(facts.length, Math.floor(room / (44 * 1.28)))));
      const pillH = shown.length ? Math.min(unit * 0.075, 84, room / (shown.length * 1.28)) : 0;
      const pillsH = shown.length * pillH * 1.28;
      const stackH = priceFit.heightPx + unitFit.heightPx + unit * 0.04 + pillsH;
      let y = top + Math.max(0, (height - stackH) / 2);
      c.under.shape(ellipse(colCx, y + priceFit.heightPx / 2, priceFit.widthPx * 0.5, priceFit.heightPx * 0.4), { fill: p.gold, opacity: 0.35, blur: priceFit.heightPx * 0.4 });
      c.over.line(price, colCx, y + priceFit.leadingPx / 2, priceFit.emPx, 'bold', 'center', { color: p.goldSoft });
      c.boxes.push({ name: 'price', box: { x: colCx - priceFit.widthPx / 2, y, w: priceFit.widthPx, h: priceFit.heightPx } });
      y += priceFit.heightPx;
      c.over.line('جنيه', colCx, y + unitFit.leadingPx / 2, unitFit.emPx, 'bold', 'center', { color: p.paper });
      y += unitFit.heightPx + unit * 0.04;
      if (shown.length) pillColumn(c, shown, colCx, y, colW, pillH, raised, p.paper, p.goldSoft, p.goldSoft);
    },
  };
  const promises = promiseList(input.promises).filter((item) => item.icon !== 'quality').map((item) => item.text);
  const items: Item[] = [
    lockupItem(ctx, cx, tall ? 72 : wide ? 44 : 54, true, false),
    // Plex Bold: the punch of an ad headline; Amiri stays for names.
    headlineItem('headline', headline, cx, width, tall ? 104 : wide ? 70 : 84, 44, 'bold', p.paper, p.goldSoft, tall ? 40 : 22),
    body,
    bigButton(ctx, ctaText(input), cx, Math.min(width, 860), tall ? 136 : wide ? 92 : 112, p.goldSoft, p.velvet, p.gold, unit * 0.035),
    ...(promises.length && !wide ? [textItem('promises', fitted(promises.join('  ·  '), width, tall ? 34 : 28, 20, 'medium'), cx, p.paper, 18, 0.85)] : []),
  ];
  stack(ctx, items, f.top, f.bottom);
}

function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** A pill tilted by `rotate` degrees; its box is the tilted outline's bounds. */
function tiltedPill(name: string, text: string, face: FontWeight, cx: number, maxWidth: number, height: number, rotate: number, fill: string, color: string, gap: number): Item {
  let em = height * 0.5;
  let w = measureText(text, em, face) + height * 0.9;
  if (w > maxWidth) {
    em *= (maxWidth - height * 0.9) / (w - height * 0.9);
    w = maxWidth;
  }
  const a = (Math.abs(rotate) * Math.PI) / 180;
  const boundW = w * Math.cos(a) + height * Math.sin(a);
  const boundH = w * Math.sin(a) + height * Math.cos(a);
  return {
    name,
    height: boundH,
    gap,
    draw(c, top) {
      const cy = top + boundH / 2;
      c.over.shape(place(roundRect(-w / 2, -height / 2, w, height, height * 0.32), { x: cx, y: cy, scale: 1, rotate }), { fill });
      c.over.line(text, cx, cy, em, face, 'center', { color, rotate });
      c.boxes.push({ name, box: { x: cx - boundW / 2, y: top, w: boundW, h: boundH } });
    },
  };
}

/** Paper ad: the headline in a tilted plum pill, the price in a gold one, the piece, a big button. */
function hookLayout(ctx: Ctx, input: FashionPosterInput): void {
  const p = ctx.palette;
  const f = frame(ctx, input.aspectRatio);
  const width = ctx.W - f.side * 2;
  const cx = ctx.W / 2;
  const tall = input.aspectRatio === '9:16';
  const wide = input.aspectRatio === '16:9';
  const unit = Math.min(ctx.W, ctx.H);
  const face = ctx.kit.assets?.faces.display ?? 'bold';
  const headline = cleanDisplayText(input.headline, 48) || displayName(input.product);
  const price = priceLabel(input.product.priceEgp);
  const second = price ?? (input.product.colourCount > 1 ? `متوفر بـ${colourCountLabel(input.product.colourCount)}` : displayName(input.product));
  const shot = input.shots[0];
  const facts = factPills(input).slice(0, 2);

  const photo: Item = {
    name: 'photo',
    height: 0,
    flex: true,
    gap: unit * 0.03,
    draw(c, top, height) {
      const h = Math.max(120, height - 30);
      const w = Math.min(width * (wide ? 0.3 : tall ? 0.46 : 0.52), h * 0.74);
      const box = { x: cx - w / 2, y: top + 15, w, h };
      archHairline(c.under, box, 12, p.gold, p.paper, 2);
      c.photos.push({ path: shot.path, box, mask: arch(box), focus: { x: 0.5, y: 0.3 } });
      c.boxes.push({ name: 'photo', box: grow(box, 15) });
      // Facts beside the arch, one on each side.
      const sideW = (width - w) / 2 - 40;
      if (sideW < 150) return;
      facts.forEach((fact, i) => {
        const pillH = Math.min(unit * 0.07, 76);
        const label = fitText(fact, { maxWidth: sideW - pillH, maxHeight: pillH * 1.3, maxLines: 2, maxEm: pillH * 0.34, minEm: 18, weight: 'medium', leading: 1.2 });
        const pw = label.widthPx + pillH * 0.9;
        const ph = Math.max(pillH, label.heightPx + pillH * 0.4);
        const right = i === 0;
        const px = right ? cx + w / 2 + 40 + (sideW - pw) / 2 : cx - w / 2 - 40 - sideW + (sideW - pw) / 2;
        const py = top + h * (right ? 0.28 : 0.62);
        c.over.shape(roundRect(px, py, pw, ph, Math.min(ph / 2, 30)), { fill: p.plum });
        c.over.block(label, px + pw / 2, py + (ph - label.heightPx) / 2, 'center', { color: p.paper });
        c.boxes.push({ name: `fact${i}`, box: { x: px, y: py, w: pw, h: ph } });
      });
    },
  };
  const items: Item[] = [
    lockupItem(ctx, cx, tall ? 70 : wide ? 44 : 52, false, false),
    tiltedPill('hook', headline, face, cx, width, tall ? 150 : wide ? 96 : 120, -2.5, p.plum, p.paper, tall ? 40 : 24),
    tiltedPill('second', second, 'bold', cx + width * 0.12, width * 0.66, tall ? 104 : wide ? 70 : 84, 2, p.goldSoft, p.ink, 10),
    photo,
    textItem('name', fitted(displayName(input.product), width, tall ? 60 : wide ? 44 : 50, 30, face, 1), cx, p.ink, 18),
    bigButton(ctx, ctaText(input), cx, Math.min(width, 820), tall ? 128 : wide ? 86 : 104, p.plum, p.paper, undefined, unit * 0.025),
  ];
  stack(ctx, items, f.top, f.bottom);
}

export interface PosterPlan {
  spec: Omit<StillSpec, 'outputs'>;
  boxes: Array<{ name: string; box: Box }>;
  layout: FashionLayout;
}

/** Everything about the poster except the pixels: used by the renderer and by the layout tests. */
export function planFashionPoster(input: FashionPosterInput): PosterPlan {
  const layout = layoutFits(input.layout, input.product, input.shots, input.promises) ? input.layout : 'window';
  const ctx = newCtx(input);
  if (layout === 'colours') coloursLayout(ctx, input);
  else if (layout === 'trust') trustLayout(ctx, input);
  else if (layout === 'offer') offerLayout(ctx, input);
  else if (layout === 'hook') hookLayout(ctx, input);
  else windowLayout(ctx, input);
  const ground = layout === 'trust' || layout === 'offer' ? ctx.palette.velvet : ctx.palette.paper;
  return {
    spec: { width: ctx.W, height: ctx.H, ground, under: ctx.under, photos: ctx.photos, logos: ctx.logos, over: ctx.over, grain: 2.5 },
    boxes: ctx.boxes,
    layout,
  };
}

export async function renderFashionPoster(input: FashionPosterInput, outputs: string[]): Promise<FashionLayout> {
  if (input.shots.length === 0) throw new Error('A fashion poster needs at least one real product picture.');
  const plan = planFashionPoster(input);
  await composeStill({ ...plan.spec, outputs });
  return plan.layout;
}
