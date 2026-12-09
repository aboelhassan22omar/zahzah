import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// src/media and dist/media sit at the same depth below backend/, so one path serves both.
export const FONTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../assets/fonts'
);

export type FontWeight = 'bold' | 'medium';

const FILE_BY_WEIGHT: Record<FontWeight, string> = {
  bold: 'IBMPlexSansArabic-Bold.ttf',
  medium: 'IBMPlexSansArabic-Medium.ttf',
};

export const FONT_FILES = Object.values(FILE_BY_WEIGHT);

export function fontsAvailable(): boolean {
  return FONT_FILES.every((file) => fs.existsSync(path.join(FONTS_DIR, file)));
}

interface FontMetrics {
  unitsPerEm: number;
  /** usWinAscent + usWinDescent: what an ASS "font size" measures. */
  lineUnits: number;
  ascentUnits: number;
  advance(codePoint: number): number | undefined;
}

const loaded = new Map<FontWeight, FontMetrics>();

/** Reads only the tables needed to measure text (head, OS/2, hhea, hmtx, cmap format 4). */
export function fontMetrics(weight: FontWeight): FontMetrics {
  const existing = loaded.get(weight);
  if (existing) return existing;

  const data = fs.readFileSync(path.join(FONTS_DIR, FILE_BY_WEIGHT[weight]));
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

  const metrics: FontMetrics = {
    unitsPerEm,
    lineUnits,
    ascentUnits,
    advance(codePoint) {
      const glyph = glyphs.get(codePoint);
      if (glyph === undefined) return undefined;
      return data.readUInt16BE(hmtx + Math.min(glyph, metricCount - 1) * 4);
    },
  };
  loaded.set(weight, metrics);
  return metrics;
}
