/**
 * Reels for fashion brands, made only of real product pictures (owner, 2026-12-11): the piece,
 * its colours, a detail or the back, then an end card with the logo, the real price and the
 * WhatsApp call to action. 12 to 20 seconds; the scenes stretch to fit the voice-over.
 */
import { ORDER_CTA } from '../media/adRules.js';
import path from 'node:path';
import { AssDocument, ellipse, polygon, roundRect } from '../media/ass.js';
import { fashionPalette, type BrandKit, type BrandPalette } from '../media/brandKit.js';
import { composeStill } from '../media/compose.js';
import { displayName, promiseList, type Promises } from '../media/fashionPoster.js';
import { colourCountLabel, priceLabel, type ProductFacts, type Shot } from '../media/productSource.js';
import { cleanDisplayText, fitText, measureText } from '../media/textLayout.js';

export interface FashionReelInput {
  kit: BrandKit;
  product: ProductFacts;
  shots: Shot[];
  promises?: Promises;
  /** The opening line from the copy (first scene); the product name follows it. */
  hook?: string;
  /** Second line of the story reel: what she wants. */
  desire?: string;
  /** Spoken lines of the copy, scene by scene. */
  voice?: string[];
  /** Small pill over the hook. */
  tag?: string;
  /** Same seed, same hook from the library (the post id). */
  seed?: number;
}

export interface ReelScene {
  shot: Shot;
  zoom: number;
  focusY: number;
  title: string;
  sub?: string;
  seconds: number;
}

const W = 1080;
const H = 1920;
export const FASHION_END_SEC = 3.4;
export const MIN_REEL_SEC = 12;
export const MAX_REEL_SEC = 20;

function fronts(shots: Shot[]): Shot[] {
  const seen = new Set<string>();
  return shots.filter((shot) => {
    if (shot.view === 'back') return false;
    const key = shot.colour ?? shot.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The scenes before the end card, with their natural lengths. */
export function planFashionScenes(input: FashionReelInput): ReelScene[] {
  const { product } = input;
  const name = displayName(product);
  const hook = cleanDisplayText(input.hook, 60);
  const material = cleanDisplayText(product.material ?? product.fabric, 50);
  const front = fronts(input.shots);
  const hero = front[0] ?? input.shots[0];
  if (!hero) return [];
  const scenes: ReelScene[] = [
    { shot: hero, zoom: 1, focusY: 0.3, title: hook && hook !== name ? hook : name, sub: hook && hook !== name ? name : material || undefined, seconds: 3.2 },
  ];
  const count = product.colourCount > 1 ? product.colourCount : front.length;
  front.slice(1, 4).forEach((shot, i) => {
    scenes.push({
      shot,
      zoom: 1,
      focusY: 0.3,
      title: shot.colour ?? name,
      sub: i === 0 && count > 1 ? `متوفر بـ${colourCountLabel(count)}` : undefined,
      seconds: 2.5,
    });
  });
  const back = input.shots.find((shot) => shot.view === 'back');
  if (back) scenes.push({ shot: back, zoom: 1, focusY: 0.3, title: 'من الضهر', sub: material || undefined, seconds: 2.5 });
  // Too few pictures: a close look at the first one (the fabric, the face line).
  if (scenes.length < 3) {
    scenes.push({ shot: hero, zoom: 1.75, focusY: 0.22, title: material || name, sub: product.fabric && product.fabric !== material ? cleanDisplayText(product.fabric, 50) : undefined, seconds: 2.6 });
  }
  if (scenes.length < 3 && input.shots[1]) {
    scenes.push({ shot: input.shots[1], zoom: 1, focusY: 0.3, title: name, seconds: 2.6 });
  }
  return scenes;
}

/** Scene lengths in whole frames, so the whole reel lasts `target` seconds (end card included). */
export function stretchScenes(scenes: ReelScene[], target: number, fps: number): number[] {
  const natural = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  const wanted = Math.min(MAX_REEL_SEC, Math.max(MIN_REEL_SEC, target)) - FASHION_END_SEC;
  const factor = wanted / natural;
  return scenes.map((scene) => Math.round(scene.seconds * factor * fps) / fps);
}

/** Where the photo sits in a scene: below a paper masthead that holds the brand, full width, 3:4. */
export const PHOTO_TOP = 380;
const PHOTO_H = Math.round((W * 4) / 3);

/**
 * One still per scene: the paper masthead, the photo below it (its studio ground melts into the
 * paper), velvet under its foot. The face stays clear of the brand and of the captions.
 */
export async function renderSceneStills(dir: string, scenes: ReelScene[], palette: BrandPalette): Promise<string[]> {
  const files: string[] = [];
  for (const [index, scene] of scenes.entries()) {
    const file = path.join(dir, `scene-${index}.png`);
    const over = new AssDocument(W, H);
    // Soft seam: paper fading into the top of the photo.
    for (let i = 0; i < 16; i += 1) {
      const bottom = PHOTO_TOP + 150 * (1 - i / 16);
      over.shape(polygon([[0, PHOTO_TOP - 2], [W, PHOTO_TOP - 2], [W, bottom], [0, bottom]]), { fill: palette.paper, opacity: 0.09 });
    }
    over.shape(polygon([[0, PHOTO_TOP + PHOTO_H - 2], [W, PHOTO_TOP + PHOTO_H - 2], [W, H], [0, H]]), { fill: palette.velvet });
    await composeStill({
      width: W,
      height: H,
      ground: palette.paper,
      photos: [{ path: scene.shot.path, box: { x: 0, y: PHOTO_TOP, w: W, h: PHOTO_H }, focus: { x: 0.5, y: scene.focusY }, zoom: scene.zoom }],
      over,
      outputs: [file],
      grain: 1.5,
    });
    files.push(file);
  }
  return files;
}

function velvetCard(palette: BrandPalette): AssDocument {
  const doc = new AssDocument(W, H);
  const steps = 26;
  for (let i = 0; i < steps; i += 1) {
    const r = W * (1.05 - (i / steps) * 0.8);
    doc.shape(ellipse(W / 2, H * 0.4, r, r * 1.15), { fill: palette.plum, opacity: 0.06 });
  }
  const inset = 44;
  const t = 1.8;
  const line = { fill: palette.goldSoft, opacity: 0.5 };
  doc.shape(polygon([[inset, inset], [W - inset, inset], [W - inset, inset + t], [inset, inset + t]]), line);
  doc.shape(polygon([[inset, H - inset - t], [W - inset, H - inset - t], [W - inset, H - inset], [inset, H - inset]]), line);
  doc.shape(polygon([[inset, inset], [inset + t, inset], [inset + t, H - inset], [inset, H - inset]]), line);
  doc.shape(polygon([[W - inset - t, inset], [W - inset, inset], [W - inset, H - inset], [W - inset - t, H - inset]]), line);
  return doc;
}

export const END_CROWN = { w: 250, y: 560 };
/** The crown on the scenes' masthead (light version, on paper). */
export const REEL_CROWN = { w: 104, y: 150 };

/** The end card's still: velvet, frame and crown. Its words are animated in the overlay. */
export async function renderEndStill(dir: string, kit: BrandKit): Promise<string> {
  const palette = fashionPalette(kit);
  const file = path.join(dir, 'end.png');
  const logo = kit.assets?.logo.onDark;
  const h = END_CROWN.w / (kit.assets?.logo.aspect ?? 1);
  await composeStill({
    width: W,
    height: H,
    ground: palette.velvet,
    under: velvetCard(palette),
    photos: [],
    logos: logo ? [{ path: logo, box: { x: (W - END_CROWN.w) / 2, y: END_CROWN.y, w: END_CROWN.w, h } }] : [],
    over: new AssDocument(W, H),
    outputs: [file],
    grain: 2,
  });
  return file;
}

/** Captions, the scrims behind them, the brand at the top, and the end card's words. */
export function drawFashionOverlay(
  doc: AssDocument,
  input: FashionReelInput,
  scenes: ReelScene[],
  seconds: number[],
  crossfade: number,
  total: number
): void {
  const p = fashionPalette(input.kit);
  const scenesEnd = seconds.reduce((sum, value) => sum + value, 0);
  const until = scenesEnd + crossfade;
  const steady = { start: 0, end: until, fadeOutMs: Math.round(crossfade * 1000) };

  // Velvet rising from the bottom behind the captions, a lighter veil at the top behind the name.
  const sheets = 36;
  for (let i = 0; i < sheets; i += 1) {
    const top = H - 900 * Math.pow((i + 1) / sheets, 0.7);
    doc.shape(polygon([[0, top], [W, top], [W, H], [0, H]]), { ...steady, fill: p.velvet, opacity: 0.055 });
  }
  // The brand on the paper masthead, under the apps' own controls.
  const brand = fitText(cleanDisplayText(input.kit.assets?.nameAr ?? input.kit.name, 40), {
    maxWidth: W - 300, maxHeight: 80, maxLines: 1, maxEm: 62, minEm: 30, weight: input.kit.assets?.faces.script ?? 'bold', leading: 1.15,
  });
  doc.block(brand, W / 2, REEL_CROWN.y + REEL_CROWN.w / (input.kit.assets?.logo.aspect ?? 1) + 8, 'center', { ...steady, color: p.plum, fadeInMs: 400 });

  const display = input.kit.assets?.faces.display ?? 'bold';
  let start = 0;
  scenes.forEach((scene, index) => {
    const end = start + seconds[index];
    const timing = { start: start + 0.2, end: end + 0.15, fadeInMs: 380, fadeOutMs: 260, riseFrom: 34 };
    const title = fitText(cleanDisplayText(scene.title, 70), { maxWidth: W - 180, maxHeight: 250, maxLines: 2, maxEm: 98, minEm: 52, weight: display });
    const subText = cleanDisplayText(scene.sub, 70);
    const sub = subText ? fitText(subText, { maxWidth: W - 200, maxHeight: 60, maxLines: 1, maxEm: 44, minEm: 28, weight: 'medium' }) : undefined;
    // Bottom-anchored: the last line sits above the captions and buttons of the apps.
    const bottom = 1500;
    const subTop = sub ? bottom - sub.heightPx : bottom;
    const lineY = subTop - (sub ? 26 : 0);
    const titleTop = lineY - (sub ? 18 : 0) - title.heightPx;
    doc.block(title, W / 2, titleTop, 'center', { ...timing, color: p.paper }, 0.08);
    if (sub) {
      const late = { ...timing, start: timing.start + 0.18 };
      doc.shape(polygon([[W / 2 - 60, lineY], [W / 2 + 60, lineY], [W / 2 + 60, lineY + 2], [W / 2 - 60, lineY + 2]]), { ...late, fill: p.goldSoft });
      doc.shape(polygon([[W / 2, lineY - 7], [W / 2 + 7, lineY + 1], [W / 2, lineY + 9], [W / 2 - 7, lineY + 1]]), { ...late, fill: p.goldSoft });
      doc.block(sub, W / 2, subTop, 'center', { ...late, color: p.goldSoft });
    }
    start = end;
  });

  // End card.
  const t0 = scenesEnd + 0.15;
  const timing = { start: t0, end: total + 1, fadeInMs: 420, riseFrom: 36 };
  const crownH = END_CROWN.w / (input.kit.assets?.logo.aspect ?? 1);
  let y = (input.kit.assets?.logo.onDark ? END_CROWN.y + crownH : END_CROWN.y) + 36;
  const name = fitText(cleanDisplayText(input.kit.assets?.nameAr ?? input.kit.name, 40), {
    maxWidth: W - 240, maxHeight: 150, maxLines: 1, maxEm: 120, minEm: 50, weight: input.kit.assets?.faces.script ?? 'bold', leading: 1.15,
  });
  y = doc.block(name, W / 2, y, 'center', { ...timing, color: p.goldSoft });
  if (input.kit.assets?.tagline) {
    const tagline = fitText(input.kit.assets.tagline, { maxWidth: W - 300, maxHeight: 56, maxLines: 1, maxEm: 38, minEm: 24, weight: 'medium', leading: 1.2 });
    y = doc.block(tagline, W / 2, y + 4, 'center', { ...timing, color: p.paper, opacity: 0.82 });
  }
  const product = fitText(displayName(input.product), { maxWidth: W - 220, maxHeight: 190, maxLines: 2, maxEm: 74, minEm: 44, weight: input.kit.assets?.faces.display ?? 'bold' });
  y = doc.block(product, W / 2, y + 90, 'center', { ...timing, start: t0 + 0.2, color: p.paper });

  const pill = (text: string, top: number, em: number, height: number, solid: boolean, delay: number): number => {
    const width = Math.min(W - 200, measureText(text, em, 'bold') + height);
    const x = (W - width) / 2;
    const at = { ...timing, start: t0 + delay };
    if (solid) {
      doc.shape(roundRect(x, top, width, height, height / 2), { ...at, fill: p.goldSoft });
    } else {
      doc.shape(roundRect(x, top, width, height, height / 2), { ...at, fill: p.goldSoft });
      doc.shape(roundRect(x + 3, top + 3, width - 6, height - 6, height / 2 - 3), { ...at, fill: p.velvet });
    }
    doc.line(text, W / 2, top + height / 2, em, 'bold', 'center', { ...at, color: solid ? p.velvet : p.goldSoft });
    return top + height;
  };
  const price = priceLabel(input.product.priceEgp);
  if (price) y = pill(price, y + 50, 50, 112, false, 0.35);
  y = pill(input.kit.assets?.cta ?? ORDER_CTA, y + 30, 54, 128, true, 0.5);
  const promises = promiseList(input.promises).filter((item) => item.icon !== 'quality').map((item) => item.text);
  if (promises.length > 0) {
    const line = fitText(promises.join('  ·  '), { maxWidth: W - 220, maxHeight: 50, maxLines: 1, maxEm: 34, minEm: 24, weight: 'medium' });
    doc.block(line, W / 2, y + 56, 'center', { ...timing, start: t0 + 0.65, color: p.paper, opacity: 0.85 });
  }
}

/** The spoken line when the copy has none: the real facts only, no price, ending on the call to action. */
export function defaultVoiceover(input: FashionReelInput): string {
  const { product } = input;
  const parts = [displayName(product)];
  const material = product.material ?? product.fabric;
  if (material) parts.push(material);
  if (product.colourCount > 1) parts.push(`متوفر بـ${colourCountLabel(product.colourCount)}`);
  // The price is shown on the end card, never said (owner, 2026-12-12); the call to action is said last.
  parts.push(input.kit.assets?.cta ?? ORDER_CTA);
  return parts.join('. ') + '.';
}
