import { faceStyle, fontMetrics, resolveFace, type FontWeight } from './fonts.js';

export function isRtl(text: string): boolean {
  const arabic = (text.match(/\p{Script=Arabic}/gu) ?? []).length;
  const latin = (text.match(/\p{Script=Latin}/gu) ?? []).length;
  return arabic > 0 && arabic * 2 >= latin;
}

/**
 * Text as it may be drawn on an image: no emoji or control characters (the fonts have no
 * glyphs for them) and no ASS markup, so caller text can never become a drawing command.
 */
export function cleanDisplayText(value: string | undefined, maxLength = 160): string {
  const cleaned = (value ?? '')
    .normalize('NFC')
    .replace(/[{[]/g, '(')
    .replace(/[}\]]/g, ')')
    .replace(/\\/g, '/')
    .replace(/[\p{Extended_Pictographic}\p{Cf}\p{Cc}\p{Co}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}️⃣]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...cleaned];
  if (chars.length <= maxLength) return cleaned;
  const cut = chars.slice(0, maxLength - 1).join('');
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s،,.;:–—-]+$/u, '')}…`;
}

/** A button holds one language: the first half of "Arabic • English" call-to-action text. */
export function buttonText(value: string | undefined, maxLength: number): string {
  return cleanDisplayText(value?.split(/[•|]/).find((part) => part.trim()), maxLength);
}

/** Approximate width in pixels at the given em size. */
export function measureText(text: string, emPx: number, requested: FontWeight): number {
  const weight = resolveFace(requested, text);
  const metrics = fontMetrics(weight);
  const joining = faceStyle(weight).joining;
  let units = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (/\p{M}/u.test(char)) continue;
    const advance = metrics.advance(code) ?? metrics.unitsPerEm * 0.6;
    units += /\p{Script=Arabic}/u.test(char) ? advance * joining : advance;
  }
  return (units * emPx) / metrics.unitsPerEm;
}

function greedyWrap(words: string[], maxWidth: number, emPx: number, weight: FontWeight): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measureText(next, emPx, weight) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export interface FittedText {
  lines: string[];
  emPx: number;
  leadingPx: number;
  heightPx: number;
  widthPx: number;
  weight: FontWeight;
  rtl: boolean;
}

export interface FitOptions {
  maxWidth: number;
  maxHeight: number;
  maxLines: number;
  maxEm: number;
  minEm: number;
  weight: FontWeight;
  leading?: number;
}

/** Largest size that fits the box, then line breaks evened out so no word is left alone. */
export function fitText(text: string, options: FitOptions): FittedText {
  const { maxWidth, maxHeight, maxLines } = options;
  // A brand face that cannot draw the whole text is replaced by Plex.
  const weight = resolveFace(options.weight, text);
  const rtl = isRtl(text);
  const leading = options.leading ?? (rtl ? 1.32 : 1.12);
  const words = text.split(' ').filter(Boolean);
  const fits = (lines: string[], em: number): boolean =>
    lines.length <= maxLines &&
    lines.length * em * leading <= maxHeight &&
    lines.every((line) => measureText(line, em, weight) <= maxWidth);

  let em = options.maxEm;
  let lines = greedyWrap(words, maxWidth, em, weight);
  while (em > options.minEm && !fits(lines, em)) {
    em = Math.max(options.minEm, em * 0.96);
    lines = greedyWrap(words, maxWidth, em, weight);
  }
  // Last resort for very long text: drop what does not fit instead of leaving the canvas.
  const allowed = Math.max(1, Math.min(maxLines, Math.floor(maxHeight / (em * leading))));
  if (lines.length > allowed) {
    lines = lines.slice(0, allowed);
    // The Arabic subsets of the brand faces have no ellipsis glyph.
    const ellipsis = resolveFace(weight, '…') === weight ? '…' : '';
    lines[allowed - 1] = `${lines[allowed - 1].replace(/\s*\S+$/u, '')}${ellipsis}`;
  } else if (lines.length > 1) {
    let low = maxWidth * 0.4;
    let high = maxWidth;
    for (let i = 0; i < 12; i += 1) {
      const middle = (low + high) / 2;
      const attempt = greedyWrap(words, middle, em, weight);
      const ok =
        attempt.length <= lines.length &&
        attempt.every((line) => measureText(line, em, weight) <= middle);
      if (ok) high = middle;
      else low = middle;
    }
    lines = greedyWrap(words, high, em, weight);
  }
  // A single unbreakable word may still be too wide.
  const widest = Math.max(...lines.map((line) => measureText(line, em, weight)), 1);
  if (widest > maxWidth) em *= maxWidth / widest;

  return {
    lines,
    emPx: em,
    leadingPx: em * leading,
    heightPx: lines.length * em * leading,
    widthPx: Math.min(widest, maxWidth),
    weight,
    rtl,
  };
}
