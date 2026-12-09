/** Colours for draft visuals, derived from the owner's brand colour. Text contrast is computed, never assumed. */
type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const NIGHT: Rgb = [12, 15, 22];
const FALLBACK: Rgb = [55, 103, 238];

function parse(hex: string): Rgb {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return /^[0-9a-f]{6}$/i.test(full) ? ([0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb) : FALLBACK;
}

const mix = (a: Rgb, b: Rgb, share: number) => a.map((v, i) => Math.round(v * share + b[i] * (1 - share))) as Rgb;
const css = (c: Rgb) => `rgb(${c.join(' ')})`;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Near-black tinted with the brand, or white: whichever reads better on the brand colour. */
function inkOn(brand: Rgb): Rgb {
  const dark = mix(brand, NIGHT, 0.1);
  return contrast(dark, brand) >= contrast(WHITE, brand) ? dark : WHITE;
}

export interface ArtPalette {
  /** solid: brand field. night: dark field. split: pale field over a brand block. */
  kind: 'solid' | 'night' | 'split';
  bg: string;
  ink: string;
  /** Second line of the headline. */
  ink2: string;
  block: string;
  onBlock: string;
}

export function brandMark(brandColor: string) {
  const brand = parse(brandColor);
  return { background: css(brand), color: css(inkOn(brand)) };
}

const KIND_OF_STYLE = { flood: 'solid', deep: 'night', paper: 'split' } as const;

/** The second colour: the owner's, or a complementary one (the same rule as the backend's poster). */
export function accentOf(brandColor: string, brandAccent?: string): string {
  if (brandAccent && /^#[0-9a-f]{6}$/i.test(brandAccent)) return brandAccent;
  const [r, g, b] = parse(brandColor).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  const h = d === 0 ? 0 : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  const hue = (h + 360) % 360;
  return hue > 75 && hue < 175 ? 'hsl(48 95% 60%)' : `hsl(${(hue + 178) % 360} 92% 63%)`;
}

/** Every post of a project uses the project's one style: a recognisable feed (owner, 2026-12-08). */
export function artPalette(brandColor: string, style: 'flood' | 'deep' | 'paper' = 'deep'): ArtPalette {
  const brand = parse(brandColor);
  const onBrand = css(inkOn(brand));
  const kind = KIND_OF_STYLE[style];
  const block = { block: css(brand), onBlock: onBrand };
  if (kind === 'solid') return { kind, bg: css(brand), ink: onBrand, ink2: onBrand, ...block };
  if (kind === 'night') {
    const bg = mix(brand, NIGHT, 0.2);
    return { kind, bg: css(bg), ink: css(WHITE), ink2: css(contrast(brand, bg) >= 4.5 ? brand : mix(brand, WHITE, 0.4)), ...block };
  }
  const ink = css(mix(brand, NIGHT, 0.14));
  return { kind, bg: css(mix(brand, WHITE, 0.14)), ink, ink2: ink, ...block };
}
