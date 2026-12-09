import fs from 'node:fs/promises';
import path from 'node:path';
import { AssDocument, ellipse, polygon, roundRect } from './ass.js';
import { createPalette, drawSubject, hashText, subjectsFor, TONES, type Palette, type Subject, type Tone } from './artwork.js';
import { DEFAULT_STYLE, drawBadge, drawSignatureBar, type BrandKit } from './brandKit.js';
import { createQueue, runFfmpeg, withRenderDir } from './ffmpeg.js';
import { buttonText, cleanDisplayText, fitText, isRtl, measureText, type FittedText } from './textLayout.js';

export type AspectRatio = '1:1' | '4:5' | '9:16' | '16:9';

export const CANVAS: Record<AspectRatio, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export interface PosterInput {
  aspectRatio: AspectRatio;
  projectName: string;
  /** slug + name + industry, used to choose the illustration. */
  businessHint: string;
  headline: string;
  subheadline?: string;
  ctaText?: string;
  brandColor?: string;
  /** Brand kit: second colour, fixed background style, @account. */
  brandAccent?: string;
  brandStyle?: Tone;
  handle?: string;
  /** Same seed = same composition. */
  seed: string;
  /** Full-bleed photo instead of the drawn illustration. */
  photoPath?: string;
}

const stillQueue = createQueue(2, 30);

/** Draws the poster once and writes it to every output path (png, jpg...). */
export async function renderPoster(input: PosterInput, outputs: string[]): Promise<void> {
  const { width, height } = CANVAS[input.aspectRatio];
  const hash = hashText(input.seed);
  // One fixed style per project: that is what makes a feed recognisable.
  const tone: Tone = input.photoPath ? 'deep' : (input.brandStyle ?? DEFAULT_STYLE);
  const palette = createPalette(input.brandColor, tone, input.brandAccent);
  const doc = new AssDocument(width, height);

  const copy = layoutCopy(doc, input);
  if (input.photoPath) drawScrim(doc, palette, copy.bottom + 160);
  else drawBackdrop(doc, palette, input, hash, copy);
  drawCopy(doc, palette, copy);

  await renderStill({ doc, ground: palette.ground, photoPath: input.photoPath, outputs });
}

/** Text-free vertical artwork, one look per scene. */
export async function renderSceneBackground(params: {
  brandColor?: string;
  brandAccent?: string;
  /** The project's fixed style; every scene of every video uses it. */
  brandStyle?: Tone;
  businessHint: string;
  seed: string;
  index: number;
  output: string;
}): Promise<Palette> {
  const { width, height } = CANVAS['9:16'];
  const { subject } = sceneLook(params);
  const tone = params.brandStyle ?? DEFAULT_STYLE;
  const palette = createPalette(params.brandColor, tone, params.brandAccent);
  const doc = new AssDocument(width, height);
  const side = params.index % 2 === 0 ? 1 : -1;
  // Below the overlay text, above the caption area of the apps.
  const extent = EXTENT[subject];
  const top = 850;
  const scale = Math.min(0.94, (1780 - top) / (extent.top + extent.bottom));
  const y = (top + 1780) / 2 + ((extent.top - extent.bottom) / 2) * scale;
  doc.shape(ellipse(width / 2 + side * 120, y + 180, 700), { fill: palette.groundAlt });
  drawSubject(doc, subject, palette, { x: width / 2 + side * 30, y, scale, rotate: rotationFor(subject, side) });
  await renderStill({ doc, ground: palette.ground, outputs: [params.output] });
  return palette;
}

export function sceneLook(params: { businessHint: string; seed: string; index: number }): { tone: Tone; subject: Subject } {
  const offset = hashText(params.seed);
  const subjects = subjectsFor(params.businessHint);
  return {
    tone: TONES[(offset + params.index) % TONES.length],
    subject: subjects[((offset >>> 4) + params.index) % subjects.length],
  };
}

function rotationFor(subject: Subject, side: number): number {
  if (subject === 'phone' || subject === 'ticket' || subject === 'bag') return side * 7;
  if (subject === 'cup') return side * 14;
  return 0;
}

/** Half width, top and bottom of each drawing in its own units, and how much may leave the canvas. */
const EXTENT: Record<Subject, { half: number; top: number; bottom: number; bleed: number }> = {
  phone: { half: 345, top: 690, bottom: 520, bleed: 0.22 },
  ticket: { half: 365, top: 520, bottom: 530, bleed: 0.2 },
  bell: { half: 445, top: 590, bottom: 350, bleed: 0 },
  cup: { half: 490, top: 490, bottom: 490, bleed: 0.22 },
  beans: { half: 480, top: 450, bottom: 520, bleed: 0.2 },
  bag: { half: 400, top: 510, bottom: 520, bleed: 0.14 },
  arches: { half: 470, top: 460, bottom: 520, bleed: 0.1 },
  orbit: { half: 490, top: 490, bottom: 490, bleed: 0.24 },
  tiles: { half: 480, top: 480, bottom: 480, bleed: 0.2 },
};

/** Puts the illustration in the space the text leaves free, so the two never collide. */
function drawBackdrop(doc: AssDocument, palette: Palette, input: PosterInput, hash: number, copy: CopyLayout): void {
  const { width, height } = doc;
  const subjects = subjectsFor(input.businessHint);
  const subject = subjects[(hash >>> 4) % subjects.length];
  const extent = EXTENT[subject];
  const wide = input.aspectRatio === '16:9';
  const tall = input.aspectRatio === '9:16';
  // The illustration sits opposite the edge the text hangs from.
  const side = copy.rtl ? -1 : 1;
  const units = extent.top + extent.bottom;

  const top = wide ? 90 : copy.bottom + (tall ? 70 : 44);
  const floor = tall ? (copy.cta ? copy.cta.top - 60 : height - 260) : height - (wide || extent.bleed === 0 ? 70 : 0);
  const bleed = wide || tall ? 0 : extent.bleed;
  const scale = Math.min(tall ? 1.02 : 0.94, (floor - top) / (units * (1 - bleed)));
  const x = wide
    ? width / 2 + side * width * 0.255
    : tall
      ? width / 2
      : // Clear of the button; whatever does not fit leaves through the outer edge.
        (copy.cta
          ? (side < 0 ? copy.cta.left - 34 : copy.cta.left + copy.cta.width + 34) + side * extent.half * scale
          : width / 2 + side * 170);
  const limit = extent.half * scale * 0.62;
  const safeX = Math.min(width - limit, Math.max(limit, x));
  const y = tall || wide ? (top + floor) / 2 + ((extent.top - extent.bottom) / 2) * scale : top + extent.top * scale;

  doc.shape(ellipse(safeX, y + 30 * scale, 650 * scale), { fill: palette.groundAlt });
  drawSubject(doc, subject, palette, { x: safeX, y, scale, rotate: rotationFor(subject, side) });
}

function drawScrim(doc: AssDocument, palette: Palette, depth: number): void {
  const { width, height } = doc;
  const steps = 48;
  for (let i = 0; i < steps; i += 1) {
    // Many thin translucent sheets stack up to a smooth gradient from the top edge.
    const bottom = Math.min(height, depth) * Math.pow((i + 1) / steps, 0.6);
    doc.shape(polygon([[0, 0], [width, 0], [width, bottom], [0, bottom]]), { fill: palette.ink, opacity: 0.045 });
  }
}

interface CopyLayout {
  rtl: boolean;
  align: 'left' | 'right';
  edge: number;
  brand: { kit: BrandKit; y: number; size: number; maxWidth: number };
  heading: { text: FittedText; y: number };
  bar: number;
  support?: { text: FittedText; y: number };
  /** Lowest edge of the headline group. */
  bottom: number;
  cta?: { text: string; em: number; left: number; top: number; width: number; height: number };
}

function layoutCopy(doc: AssDocument, input: PosterInput): CopyLayout {
  const { width, height } = doc;
  const wide = input.aspectRatio === '16:9';
  const tall = input.aspectRatio === '9:16';
  const margin = wide ? 110 : 84;
  const headline = cleanDisplayText(input.headline, 110) || cleanDisplayText(input.projectName, 60);
  const rtl = isRtl(headline);
  const edge = rtl ? width - margin : margin;
  const column = wide ? width * 0.5 - margin : width - margin * 2;
  // 9:16 keeps the top 13% free: that is where Reels and TikTok put their own controls.
  let y = tall ? 250 : margin;

  const size = wide ? 84 : 76;
  const brand = {
    kit: { name: input.projectName, handle: input.handle } as BrandKit,
    y,
    size,
    maxWidth: column,
  };
  y += size + (wide ? 64 : tall ? 56 : 44);

  const heading = {
    text: fitText(headline, {
      maxWidth: column,
      maxHeight: wide ? 560 : tall ? 450 : input.aspectRatio === '4:5' ? 420 : 350,
      maxLines: wide ? 5 : 4,
      maxEm: wide ? 124 : 128,
      minEm: 46,
      weight: 'bold',
    }),
    y,
  };
  y += heading.text.heightPx;
  const bar = y + 28;
  y = bar + 14;

  let support: CopyLayout['support'];
  const supportText = cleanDisplayText(input.subheadline, 110);
  if (supportText && supportText !== headline) {
    const text = fitText(supportText, {
      maxWidth: column * (wide ? 1 : 0.9), maxHeight: 110, maxLines: 2, maxEm: 40, minEm: 28, weight: 'medium',
    });
    support = { text, y: y + 24 };
    y += 24 + text.heightPx;
  }

  let cta: CopyLayout['cta'];
  const ctaText = buttonText(input.ctaText, 44);
  if (ctaText) {
    const textWidth = measureText(ctaText, 36, 'bold');
    const pillWidth = Math.min(column, textWidth + 84);
    const pillHeight = 88;
    cta = {
      text: ctaText,
      em: Math.min(36, (36 * (pillWidth - 60)) / textWidth),
      left: tall ? (width - pillWidth) / 2 : rtl ? edge - pillWidth : edge,
      // The lowest fifth of a vertical post is covered by captions and buttons.
      top: tall ? height - 400 : height - margin - pillHeight,
      width: pillWidth,
      height: pillHeight,
    };
  }
  return { rtl, align: rtl ? 'right' : 'left', edge, brand, heading, bar, support, bottom: y, cta };
}

function drawCopy(doc: AssDocument, palette: Palette, copy: CopyLayout): void {
  const { edge, align, brand, heading, support, cta } = copy;
  drawBadge(doc, palette, brand.kit, { edge, y: brand.y, size: brand.size, align, maxWidth: brand.maxWidth });
  doc.block(heading.text, edge, heading.y, align, { color: palette.text });
  drawSignatureBar(doc, palette, { edge, y: copy.bar, align });
  if (support) doc.block(support.text, edge, support.y, align, { color: palette.textSoft });
  if (cta) {
    doc.shape(roundRect(cta.left, cta.top, cta.width, cta.height, cta.height / 2), { fill: palette.buttonFill });
    doc.line(cta.text, cta.left + cta.width / 2, cta.top + cta.height / 2, cta.em, 'bold', 'center', { color: palette.buttonText });
  }
}

async function renderStill(params: {
  doc: AssDocument;
  ground: string;
  photoPath?: string;
  outputs: string[];
}): Promise<void> {
  const { width, height } = params.doc;
  await stillQueue(() =>
    withRenderDir(async (dir) => {
      await fs.writeFile(path.join(dir, 'overlay.ass'), params.doc.toString(), 'utf8');
      const source = params.photoPath
        ? ['-protocol_whitelist', 'file,pipe', '-i', params.photoPath]
        : ['-f', 'lavfi', '-i', `color=c=0x${params.ground.slice(1)}:s=${width}x${height}:d=1:r=1`];
      const cover = params.photoPath
        ? `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1,`
        : '';
      // A trace of grain keeps flat colour from banding once the platforms recompress it.
      const filter = `${cover}format=rgb24,ass=overlay.ass:fontsdir=fonts:shaping=complex,noise=alls=3:allf=u,format=rgb24`;
      // Every output needs its own copy of the filtered picture: -vf would only reach the first one.
      const labels = params.outputs.map((_, index) => `[o${index}]`);
      const graph = `[0:v]${filter},split=${labels.length}${labels.join('')}`;
      const targets = params.outputs.flatMap((output, index) => [
        '-map', labels[index],
        '-frames:v', '1',
        ...(/\.jpe?g$/i.test(output) ? ['-pix_fmt', 'yuvj420p', '-q:v', '2'] : []),
        '-update', '1',
        output,
      ]);
      await runFfmpeg([...source, '-filter_complex', graph, ...targets], { cwd: dir, timeoutMs: 45_000 });
    })
  );
}
