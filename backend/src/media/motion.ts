/**
 * Motion-graphics pieces written as ASS events (libass draws them inside FFmpeg): text that pops or
 * rises in, one highlighted word, pills, floating badges, soft glows and a karaoke caption bar.
 * Shapes are drawn around their own centre and placed with \an5, so scale animations grow from the
 * middle. Everything is antialiased and costs no extra memory: the reel stays one FFmpeg process.
 */
import { assAlpha, assColor, assNum, drawing, ellipse, roundRect, type AssDocument, type Path } from './ass.js';
import { faceStyle, fontMetrics, resolveFace, type FontWeight } from './fonts.js';
import { cleanDisplayText, measureText } from './textLayout.js';

const ms = (seconds: number): number => Math.max(0, Math.round(seconds * 1000));

/** Words that carry a fashion headline: the first of them found is the one printed in gold. */
const KEY_WORDS = [
  'الستر', 'ستر', 'استر', 'مستورة', 'محتشمة', 'احتشام', 'أناقة', 'أناقتك', 'شيك', 'شياكة', 'هادية', 'هادي', 'الهادية', 'الهادي', 'طلّتك', 'طلتك', 'طلّة', 'طلة',
  'مريح', 'مريحة', 'راحة', 'خامة', 'الخامة', 'لون', 'ألوان', 'لونك', 'ملكي', 'ملكية', 'الأميرة', 'أميرة', 'سر', 'سرّ', 'فرق', 'الفرق',
  'خمار', 'الخمار', 'نقاب', 'النقاب', 'طقم', 'الطقم', 'كاب', 'الكاب', 'طرحة', 'الطرحة', 'واتساب',
];
const STOP_WORDS = new Set(['في', 'من', 'على', 'مع', 'عن', 'إلى', 'الى', 'لكل', 'كل', 'اللي', 'ده', 'دي', 'دا', 'بس', 'و', 'أو', 'او', 'يا', 'لو', 'ما', 'هو', 'هي', 'انتي', 'إنتي', 'ليكي', 'عشان', 'علشان']);

const bare = (word: string): string => word.replace(/[؟?!.,،:؛"'«»()…-]/g, '');

/** The word of a headline printed in the accent colour: a key word, else the longest real word. */
export function highlightWord(text: string, prefer?: string): string | undefined {
  const words = text.split(/\s+/).filter(Boolean);
  if (prefer) {
    const wanted = bare(prefer);
    const hit = words.find((w) => bare(w) === wanted);
    if (hit) return hit;
  }
  // «وشيك» and «بالستر» count as «شيك» and «الستر».
  const root = (w: string) => bare(w).replace(/^(?:و|ف)(?=..)/u, '').replace(/^(?:ب|ل)(?=ال)/u, '');
  for (const key of KEY_WORDS) {
    const hit = words.find((w) => bare(w) === key || root(w) === key);
    if (hit) return hit;
  }
  const candidates = words.filter((w) => bare(w).length >= 3 && !STOP_WORDS.has(bare(w)));
  return candidates.sort((a, b) => bare(b).length - bare(a).length)[0];
}

/** The text with one word coloured: plain words in `color`, the highlighted one in `accent`. */
export function withHighlight(text: string, word: string | undefined, color: string, accent: string): string {
  if (!word) return text;
  const words = text.split(' ');
  const index = words.indexOf(word);
  if (index < 0) return text;
  words[index] = `{\\1c${assColor(accent)}}${word}{\\1c${assColor(color)}}`;
  return words.join(' ');
}

export interface TextAnim {
  start: number;
  end: number;
  /** pop: grows from 70% with a small overshoot; rise: slides up while fading; fade: fades only. */
  enter?: 'pop' | 'rise' | 'fade' | 'none';
  /** Seconds after `start` before the entrance begins. */
  delay?: number;
  fadeOut?: number;
  /** Slow drift over the event, in px (floating badges). */
  drift?: { dx: number; dy: number };
  layer?: number;
  /** Breathes (scale 100 to 105) every this many seconds after the entrance. */
  pulse?: number;
}

function motionTags(x: number, y: number, anim: TextAnim): string {
  const delay = ms(anim.delay ?? 0);
  const length = ms(anim.end - anim.start);
  const enter = anim.enter ?? 'pop';
  const fadeOut = ms(anim.fadeOut ?? 0.25);
  const tags: string[] = [];
  if (enter === 'rise') {
    tags.push(`\\move(${assNum(x)},${assNum(y + 46)},${assNum(x)},${assNum(y)},${delay},${delay + 520})`);
  } else if (anim.drift) {
    tags.push(`\\move(${assNum(x)},${assNum(y)},${assNum(x + anim.drift.dx)},${assNum(y + anim.drift.dy)},0,${length})`);
  } else {
    tags.push(`\\pos(${assNum(x)},${assNum(y)})`);
  }
  // \fade(a1,a2,a3,t1,t2,t3,t4): hidden until the delay, then in, then out at the end.
  if (enter !== 'none') {
    tags.push(`\\fade(255,0,255,${delay},${delay + (enter === 'pop' ? 160 : 320)},${Math.max(delay + 400, length - fadeOut)},${length})`);
  } else if (fadeOut > 0) {
    tags.push(`\\fade(255,0,255,0,1,${Math.max(1, length - fadeOut)},${length})`);
  }
  if (enter === 'pop') {
    tags.push(`\\fscx72\\fscy72\\t(${delay},${delay + 230},\\fscx106\\fscy106)\\t(${delay + 230},${delay + 380},\\fscx100\\fscy100)`);
  }
  if (anim.pulse) {
    const every = ms(anim.pulse);
    for (let at = delay + 600; at + every <= length; at += every) {
      tags.push(`\\t(${at},${at + every / 2},\\fscx105\\fscy105)\\t(${at + every / 2},${at + every},\\fscx100\\fscy100)`);
    }
  }
  return tags.join('');
}

export interface TextSpec {
  text: string;
  /** Centre of the line. */
  x: number;
  y: number;
  em: number;
  weight: FontWeight;
  color: string;
  opacity?: number;
  /** Already contains colour tags (withHighlight): measured without them. */
  rich?: boolean;
  rotate?: number;
  blur?: number;
}

/** Font tags and the centre offset that puts the visual middle of the em box on `y`. */
function fontTags(text: string, em: number, requested: FontWeight): { tags: string; centreShift: number } {
  const weight = resolveFace(requested, text.replace(/\{[^}]*\}/g, ''));
  const metrics = fontMetrics(weight);
  const face = faceStyle(weight);
  const fontSize = (em * metrics.lineUnits) / metrics.unitsPerEm;
  const baselineFromTop = (em * metrics.ascentUnits) / metrics.unitsPerEm;
  // Same rule as AssDocument.line: the baseline sits 0.34 em below the middle.
  const top = em * 0.34 - baselineFromTop;
  return {
    tags: `\\fn${face.family}\\fs${assNum(fontSize)}\\b${face.bold ? 1 : 0}`,
    centreShift: top + fontSize / 2,
  };
}

/** One animated line of text, centred on (x, y). */
export function animText(doc: AssDocument, spec: TextSpec, anim: TextAnim): void {
  const { tags, centreShift } = fontTags(spec.text, spec.em, spec.weight);
  const y = spec.y + centreShift;
  const rotate = spec.rotate ? `\\frz${assNum(-spec.rotate)}\\org(${assNum(spec.x)},${assNum(y)})` : '';
  const blur = spec.blur ? `\\blur${assNum(spec.blur)}` : '';
  doc.event(
    anim.start,
    anim.end,
    `\\an5${motionTags(spec.x, y, anim)}${tags}\\1c${assColor(spec.color)}\\1a${assAlpha(spec.opacity)}\\bord0\\shad0${blur}${rotate}`,
    spec.text,
    { layer: anim.layer ?? 2 }
  );
}

export interface ShapeSpec {
  /** Path drawn around (0, 0). */
  path: Path;
  x: number;
  y: number;
  fill: string;
  opacity?: number;
  blur?: number;
  rotate?: number;
}

/**
 * libass centres a drawing (\\an5) on the box from its origin to its largest x and y, so a path drawn
 * around (0, 0) is first moved to start at (0, 0).
 */
function fromOrigin(path: Path): Path {
  let minX = Infinity;
  let minY = Infinity;
  for (const [, ...values] of path) {
    values.forEach((v, i) => {
      if (i % 2 === 0) minX = Math.min(minX, v as number);
      else minY = Math.min(minY, v as number);
    });
  }
  return path.map(([command, ...values]) => [command, ...values.map((v, i) => (v as number) - (i % 2 === 0 ? minX : minY))]) as Path;
}

export function animShape(doc: AssDocument, spec: ShapeSpec, anim: TextAnim): void {
  const blur = spec.blur ? `\\blur${assNum(spec.blur)}` : '';
  const rotate = spec.rotate ? `\\frz${assNum(-spec.rotate)}` : '';
  doc.event(
    anim.start,
    anim.end,
    `\\an5${motionTags(spec.x, spec.y, anim)}\\1c${assColor(spec.fill)}\\1a${assAlpha(spec.opacity)}\\bord0\\shad0${blur}${rotate}\\p4`,
    drawing(fromOrigin(spec.path)),
    { layer: anim.layer ?? 1 }
  );
}

/** A soft light: a blurred ellipse. */
export function glow(doc: AssDocument, x: number, y: number, rx: number, ry: number, color: string, opacity: number, anim: TextAnim): void {
  animShape(doc, { path: ellipse(0, 0, rx, ry), x, y, fill: color, opacity, blur: Math.min(rx, ry) * 0.55 }, { enter: 'fade', fadeOut: 0.6, ...anim, layer: anim.layer ?? 0 });
}

export interface PillSpec {
  text: string;
  x: number;
  y: number;
  em: number;
  weight?: FontWeight;
  fill: string;
  color: string;
  /** A thin line in this colour instead of a solid fill. */
  outline?: string;
  height?: number;
  rotate?: number;
  maxWidth?: number;
  /** A small dot before the text (status light). */
  dot?: string;
  /** Glow under the pill. */
  shine?: string;
}

/** A pill with its text; returns its width. */
export function animPill(doc: AssDocument, pill: PillSpec, anim: TextAnim): number {
  const weight = pill.weight ?? 'bold';
  const text = cleanDisplayText(pill.text, 60);
  let em = pill.em;
  const height = pill.height ?? Math.round(em * 1.9);
  const dotSpace = pill.dot ? em * 0.9 : 0;
  let width = measureText(text, em, weight) + height * 0.95 + dotSpace;
  if (pill.maxWidth && width > pill.maxWidth) {
    em *= (pill.maxWidth - height * 0.95 - dotSpace) / (width - height * 0.95 - dotSpace);
    width = pill.maxWidth;
  }
  const outline = roundRect(-width / 2, -height / 2, width, height, height / 2);
  const shared = { x: pill.x, y: pill.y, rotate: pill.rotate };
  if (pill.shine) animShape(doc, { ...shared, path: roundRect(-width / 2, -height / 2, width, height, height / 2), fill: pill.shine, opacity: 0.55, blur: height * 0.45 }, { ...anim, layer: 1 });
  if (pill.outline) {
    animShape(doc, { ...shared, path: outline, fill: pill.outline }, { ...anim, layer: 2 });
    animShape(doc, { ...shared, path: roundRect(-width / 2 + 2.5, -height / 2 + 2.5, width - 5, height - 5, height / 2 - 2.5), fill: pill.fill }, { ...anim, layer: 3 });
  } else {
    animShape(doc, { ...shared, path: outline, fill: pill.fill }, { ...anim, layer: 2 });
  }
  const angle = ((pill.rotate ?? 0) * Math.PI) / 180;
  if (pill.dot) {
    // The dot sits on the reading side (right), the text shifts left to make room.
    const dx = width / 2 - height * 0.5;
    animShape(doc, { x: pill.x + Math.cos(angle) * dx, y: pill.y + Math.sin(angle) * dx, path: ellipse(0, 0, em * 0.22), fill: pill.dot }, { ...anim, layer: 4 });
  }
  const shift = -dotSpace / 2;
  animText(doc, { text, x: pill.x + Math.cos(angle) * shift, y: pill.y + Math.sin(angle) * shift, em, weight, color: pill.color, rotate: pill.rotate }, { ...anim, layer: 4 });
  return width;
}

/**
 * The caption bar at the bottom: the spoken line in chunks of a few words, the current word in a
 * gold box (libass draws the box per glyph: style K, the box shown only under that word).
 */
export function karaokeCaptions(
  doc: AssDocument,
  line: string,
  window: { start: number; end: number },
  look: { y: number; em: number; text: string; box: string; boxText: string; bar: string; barOpacity: number; maxWidth: number }
): void {
  const words = cleanDisplayText(line, 220).split(' ').filter(Boolean);
  if (words.length === 0) return;
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; ) {
    let size = Math.min(5, words.length - i);
    // Never leave a single word for the last chunk.
    if (words.length - i - size === 1) size = Math.max(2, size - 1);
    while (size > 2 && measureText(words.slice(i, i + size).join(' '), look.em, 'bold') > look.maxWidth - 80) size -= 1;
    chunks.push(words.slice(i, i + size));
    i += size;
  }
  const letters = (w: string) => Math.max(2, [...bare(w)].length);
  const total = words.reduce((sum, w) => sum + letters(w), 0);
  const span = Math.max(0.6, window.end - window.start);
  let t = window.start;
  const { tags, centreShift } = fontTags(words.join(' '), look.em, 'bold');
  const y = look.y + centreShift;
  const pad = Math.round(look.em * 0.2);
  for (const chunk of chunks) {
    const chunkSec = (span * chunk.reduce((sum, w) => sum + letters(w), 0)) / total;
    const chunkEnd = t + chunkSec;
    const width = Math.min(look.maxWidth, measureText(chunk.join(' '), look.em, 'bold') + look.em * 1.6);
    const barH = look.em * 1.9;
    animShape(doc, { path: roundRect(-width / 2, -barH / 2, width, barH, barH * 0.32), x: 540, y: look.y, fill: look.bar, opacity: look.barOpacity }, { start: t, end: chunkEnd, enter: 'none', fadeOut: 0, layer: 5 });
    let wordStart = t;
    chunk.forEach((word, index) => {
      const wordSec = (chunkSec * letters(word)) / chunk.reduce((sum, w) => sum + letters(w), 0);
      const body = chunk
        .map((w, i) =>
          i === index
            ? `{\\3a&H00&\\3c${assColor(look.box)}\\1c${assColor(look.boxText)}}${w}{\\3a&HFF&\\1c${assColor(look.text)}}`
            : w
        )
        .join(' ');
      doc.event(
        wordStart,
        wordStart + wordSec,
        `\\an5\\pos(540,${assNum(y)})${tags}\\bord${pad}\\shad0\\1c${assColor(look.text)}\\3a&HFF&`,
        body,
        { layer: 6, style: 'K' }
      );
      wordStart += wordSec;
    });
    t = chunkEnd;
  }
}
