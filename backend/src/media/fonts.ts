import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// src/media and dist/media sit at the same depth below backend/, so one path serves both.
const ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets');
export const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');

/**
 * A face is one font file. bold and medium (IBM Plex Sans Arabic) are always there and draw
 * everything; the others are a brand's display faces and are optional: a missing file, or a text
 * the face has no glyph for (the Arabic subsets have no Latin digits), falls back to Plex.
 */
export type FontWeight = 'bold' | 'medium' | 'amiri' | 'ruqaa';

interface FaceFile {
  file: string;
  /** Joined Arabic letters are narrower than the isolated forms the cmap points at. */
  joining?: number;
  /** What libass looks the font up by. */
  family: string;
  bold: boolean;
  /** Used when the face is missing or cannot draw a text. */
  fallback?: FontWeight;
}

const FACES: Record<FontWeight, FaceFile> = {
  bold: { file: path.join(FONTS_DIR, 'IBMPlexSansArabic-Bold.ttf'), family: 'IBM Plex Sans Arabic', bold: true },
  // The Medium file's own family name: under "IBM Plex Sans Arabic" libass picked the Bold file.
  medium: { file: path.join(FONTS_DIR, 'IBMPlexSansArabic-Medium.ttf'), family: 'IBM Plex Sans Arabic Medium', bold: false },
  // Dar Al-Amira's storefront faces (Google Fonts, SIL OFL 1.1; see assets/brands/dar-al-amira/fonts/README.md).
  amiri: { file: path.join(ASSETS_DIR, 'brands/dar-al-amira/fonts/Amiri-Bold.ttf'), family: 'Amiri', bold: true, fallback: 'bold', joining: 0.8 },
  ruqaa: { file: path.join(ASSETS_DIR, 'brands/dar-al-amira/fonts/ArefRuqaa-Bold.ttf'), family: 'Aref Ruqaa', bold: true, fallback: 'bold' },
};

/** The required faces: without them nothing can be typeset. */
export const FONT_FILES = [path.basename(FACES.bold.file), path.basename(FACES.medium.file)];

export function fontsAvailable(): boolean {
  return FONT_FILES.every((file) => fs.existsSync(path.join(FONTS_DIR, file)));
}

/** Every face file present on disk, for the render directory. */
export function presentFontFiles(): string[] {
  return [...new Set(Object.values(FACES).map((face) => face.file))].filter((file) => fs.existsSync(file));
}

export function faceStyle(weight: FontWeight): { family: string; bold: boolean; joining: number } {
  const face = FACES[weight];
  return { family: face.family, bold: face.bold, joining: face.joining ?? 0.86 };
}

interface FontMetrics {
  unitsPerEm: number;
  /** usWinAscent + usWinDescent: what an ASS "font size" measures. */
  lineUnits: number;
  ascentUnits: number;
  advance(codePoint: number): number | undefined;
}

const loaded = new Map<FontWeight, FontMetrics | null>();

function readMetrics(file: string): FontMetrics {
  const data = fs.readFileSync(file);
  const tables = new Map<string, number>();
  for (let i = 0, count = data.readUInt16BE(4); i < count; i += 1) {
    const record = 12 + i * 16;
    tables.set(data.toString('latin1', record, record + 4), data.readUInt32BE(record + 8));
  }
  const at = (tag: string): number => {
    const offset = tables.get(tag);
    if (offset === undefined) throw new Error(`Font table ${tag} is missing`);
    return offset;
  };

  const unitsPerEm = data.readUInt16BE(at('head') + 18);
  const ascentUnits = data.readUInt16BE(at('OS/2') + 74);
  const lineUnits = ascentUnits + data.readUInt16BE(at('OS/2') + 76);
  const metricCount = data.readUInt16BE(at('hhea') + 34);
  const hmtx = at('hmtx');

  const glyphs = new Map<number, number>();
  const cmap = at('cmap');
  for (let i = 0, count = data.readUInt16BE(cmap + 2); i < count; i += 1) {
    const table = cmap + data.readUInt32BE(cmap + 4 + i * 8 + 4);
    if (data.readUInt16BE(table) !== 4) continue;
    const segments = data.readUInt16BE(table + 6) / 2;
    const ends = table + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const ranges = deltas + segments * 2;
    for (let s = 0; s < segments; s += 1) {
      const start = data.readUInt16BE(starts + s * 2);
      const end = data.readUInt16BE(ends + s * 2);
      const delta = data.readUInt16BE(deltas + s * 2);
      const range = data.readUInt16BE(ranges + s * 2);
      for (let code = start; code <= end && code !== 0xffff; code += 1) {
        let glyph = code;
        if (range !== 0) {
          glyph = data.readUInt16BE(ranges + s * 2 + range + (code - start) * 2);
          if (glyph === 0) continue;
        }
        glyphs.set(code, (glyph + delta) & 0xffff);
      }
    }
    break;
  }

  return {
    unitsPerEm,
    lineUnits,
    ascentUnits,
    advance(codePoint) {
      const glyph = glyphs.get(codePoint);
      if (glyph === undefined) return undefined;
      return data.readUInt16BE(hmtx + Math.min(glyph, metricCount - 1) * 4);
    },
  };
}

function metricsOrNull(weight: FontWeight): FontMetrics | null {
  if (!loaded.has(weight)) {
    let metrics: FontMetrics | null = null;
    try {
      metrics = readMetrics(FACES[weight].file);
    } catch (error) {
      // Required faces must exist; an optional one simply falls back.
      if (!FACES[weight].fallback) throw error;
    }
    loaded.set(weight, metrics);
  }
  return loaded.get(weight) ?? null;
}

/** Reads only the tables needed to measure text (head, OS/2, hhea, hmtx, cmap format 4). */
export function fontMetrics(weight: FontWeight): FontMetrics {
  const metrics = metricsOrNull(weight);
  if (metrics) return metrics;
  return fontMetrics(FACES[weight].fallback ?? 'bold');
}

/** Whether the face's file is there. */
export function faceAvailable(weight: FontWeight): boolean {
  return metricsOrNull(weight) !== null;
}

/**
 * The face that will really draw `text`: the requested one when its file is present and it has a
 * glyph for every character, else its fallback.
 */
export function resolveFace(weight: FontWeight, text: string): FontWeight {
  const fallback = FACES[weight].fallback;
  if (!fallback) return weight;
  const metrics = metricsOrNull(weight);
  if (!metrics) return fallback;
  for (const char of text) {
    if (/[\s\p{M}‌-‏]/u.test(char)) continue;
    if (metrics.advance(char.codePointAt(0) ?? 0) === undefined) return fallback;
  }
  return weight;
}
