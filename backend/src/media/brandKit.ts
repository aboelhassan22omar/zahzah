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
import { roundRect, type AssDocument, type Timing } from './ass.js';
import { createPalette, type Palette, type Tone } from './artwork.js';
import { cleanDisplayText, fitText } from './textLayout.js';

export interface BrandKit {
  /** Shown on the media: the Arabic name when there is one. */
  name: string;
  color?: string;
  /** Second colour: the bar under headlines and small details. */
  accent?: string;
  style?: Tone;
  /** "@account", shown under the name. */
  handle?: string;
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
