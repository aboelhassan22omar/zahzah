import { arcBand, ellipse, place, polygon, roundRect, type AssDocument, type Path, type Placement } from './ass.js';
import { contrast, fromHsl, parseHex, toHsl } from './color.js';

export interface Palette {
  ground: string;
  /** Second ground tone, for the large shape behind the subject. */
  groundAlt: string;
  text: string;
  textSoft: string;
  ink: string;
  paper: string;
  brand: string;
  brandDeep: string;
  accent: string;
  buttonFill: string;
  buttonText: string;
}

export type Tone = 'flood' | 'deep' | 'paper';
export const TONES: readonly Tone[] = ['flood', 'deep', 'paper'];

export function createPalette(brandColor: string | undefined, tone: Tone, accentColor?: string): Palette {
  const brand = parseHex(brandColor);
  const { h, s, l } = toHsl(brand);
  const sat = Math.min(s, 0.72);
  const ink = fromHsl(h, Math.min(s, 0.55), 0.09);
  const paper = fromHsl(h, Math.min(s, 0.6), 0.955);
  const brandDeep = fromHsl(h, sat, Math.min(l, 0.3));
  // Complementary accent; greens would land on magenta, so they get yellow instead.
  // The owner's second colour wins; otherwise a complementary one.
  const accent = accentColor && /^#[0-9a-f]{6}$/i.test(accentColor)
    ? parseHex(accentColor)
    : h > 75 && h < 175 ? fromHsl(48, 0.95, 0.6) : fromHsl(h + 178, 0.92, 0.63);
  const shared = { ink, paper, brand, brandDeep, accent };

  if (tone === 'deep') {
    return {
      ...shared,
      ground: fromHsl(h, Math.min(s, 0.6), 0.12),
      groundAlt: fromHsl(h, Math.min(s, 0.62), 0.19),
      text: paper,
      textSoft: fromHsl(h, Math.min(s, 0.4), 0.78),
      buttonFill: brand,
      buttonText: contrast(brand, ink) >= contrast(brand, '#FFFFFF') ? ink : '#FFFFFF',
    };
  }
  if (tone === 'paper') {
    return {
      ...shared,
      ground: paper,
      groundAlt: fromHsl(h, Math.min(s, 0.75), 0.84),
      text: ink,
      textSoft: fromHsl(h, Math.min(s, 0.4), 0.3),
      buttonFill: ink,
      buttonText: paper,
    };
  }
  const darkText = contrast(brand, ink) >= contrast(brand, '#FFFFFF');
  return {
    ...shared,
    ground: brand,
    groundAlt: fromHsl(h, s, darkText ? Math.min(0.8, l + 0.1) : Math.max(0.12, l - 0.08)),
    text: darkText ? ink : '#FFFFFF',
    textSoft: darkText ? fromHsl(h, Math.min(s, 0.6), 0.16) : fromHsl(h, 0.5, 0.93),
    buttonFill: darkText ? ink : paper,
    buttonText: darkText ? paper : ink,
  };
}

export type Subject =
  | 'phone' | 'bell' | 'ticket'
  | 'cup' | 'beans' | 'bag'
  | 'tiles' | 'arches' | 'orbit';

const SUBJECTS: Record<'pager' | 'coffee' | 'general', readonly Subject[]> = {
  pager: ['phone', 'bell', 'ticket'],
  coffee: ['cup', 'bag', 'beans'],
  general: ['arches', 'orbit', 'tiles'],
};

/** Subjects that suit the business; `hint` is slug + name + industry. */
export function subjectsFor(hint: string): readonly Subject[] {
  const text = hint.toLowerCase();
  if (/pager|بيجر|buzzer|queue/.test(text)) return SUBJECTS.pager;
  if (/coffee|roast|cafe|café|قهوة|كافيه|بن\b/.test(text)) return SUBJECTS.coffee;
  return SUBJECTS.general;
}

export function hashText(text: string): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
  // Final mix: without it neighbouring inputs share their low bits.
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2246822507);
  return (hash ^ (hash >>> 13)) >>> 0;
}

/** Every subject is drawn in a box of roughly 1000 x 1000 units centred on 0,0. */
export function drawSubject(doc: AssDocument, subject: Subject, colors: Palette, at: Placement): void {
  const put = (path: Path, fill: string, opacity = 1, blur = 0): void => {
    doc.shape(place(path, at), { fill, opacity, blur: blur * at.scale });
  };
  const shadow = (path: Path, dx = 20, dy = 34, opacity = 0.3): void => {
    doc.shape(place(path, { ...at, x: at.x + dx * at.scale, y: at.y + dy * at.scale }), {
      fill: colors.ink,
      opacity,
      blur: 24 * at.scale,
    });
  };
  const label = (text: string, x: number, y: number, em: number, color: string, weight: 'bold' | 'medium' = 'bold'): void => {
    const angle = ((at.rotate ?? 0) * Math.PI) / 180;
    doc.line(
      text,
      at.x + (x * Math.cos(angle) - y * Math.sin(angle)) * at.scale,
      at.y + (x * Math.sin(angle) + y * Math.cos(angle)) * at.scale,
      em * at.scale,
      weight,
      'center',
      { color, rotate: at.rotate }
    );
  };
  const check = (x: number, y: number, size: number, color: string): void => {
    const t = size * 0.17;
    put(
      polygon([
        [x - size * 0.5, y + size * 0.02],
        [x - size * 0.5 + t, y - t + size * 0.02],
        [x - size * 0.12, y + size * 0.4 - t * 2 + size * 0.02],
        [x + size * 0.5 - t, y - size * 0.42],
        [x + size * 0.5, y - size * 0.42 + t],
        [x - size * 0.12, y + size * 0.42],
      ]),
      color
    );
  };
  const waves = (cx: number, cy: number, from: number, to: number, start: number, count = 3): void => {
    for (let i = 0; i < count; i += 1) {
      put(arcBand(cx, cy, start + i * 78, 26, from, to), colors.accent, 1 - i * 0.26);
    }
  };

  switch (subject) {
    case 'phone': {
      waves(190, -400, -78, 8, 130);
      const body = roundRect(-250, -500, 500, 1010, 74);
      shadow(body);
      put(body, colors.ink);
      put(roundRect(-226, -476, 452, 962, 54), colors.paper);
      put(roundRect(-62, -452, 124, 28, 14), colors.ink);
      label('12:40', 0, -300, 118, colors.ink);
      put(roundRect(-196, -190, 392, 250, 40), colors.ink);
      put(ellipse(0, -112, 46), colors.accent);
      check(0, -112, 44, colors.ink);
      label('طلبك جاهز', 0, -6, 62, colors.paper);
      put(roundRect(-196, 92, 392, 108, 34), colors.ink, 0.1);
      put(roundRect(-160, 122, 210, 18, 9), colors.ink, 0.45);
      put(roundRect(-160, 154, 130, 18, 9), colors.ink, 0.25);
      put(roundRect(-196, 222, 392, 108, 34), colors.ink, 0.1);
      put(roundRect(-160, 252, 170, 18, 9), colors.ink, 0.45);
      put(roundRect(-160, 284, 110, 18, 9), colors.ink, 0.25);
      break;
    }
    case 'bell': {
      waves(0, -170, -148, -32, 320);
      const base = roundRect(-430, 250, 860, 96, 48);
      shadow(base, 0, 60, 0.34);
      put(roundRect(-30, -230, 60, 90, 12), colors.ink);
      put(ellipse(0, -236, 66, 44), colors.ink);
      const dome: Path = [
        ['m', -370, 226],
        ['b', -370, -20, -205, -158, 0, -158],
        ['b', 205, -158, 370, -20, 370, 226],
      ];
      put(dome, colors.paper);
      const shade: Path = [
        ['m', 370, 226],
        ['b', 370, -20, 205, -158, 0, -158],
        ['b', 150, -110, 226, 20, 226, 226],
      ];
      put(shade, colors.ink, 0.13);
      put(arcBand(0, 226, 296, 30, 198, 246), '#FFFFFF', 0.95);
      put(base, colors.ink);
      put(roundRect(-380, 222, 760, 34, 10), colors.accent);
      break;
    }
    case 'ticket': {
      const teeth: Array<[number, number]> = [];
      for (let i = 0; i <= 10; i += 1) teeth.push([300 - i * 60, i % 2 === 0 ? 470 : 430]);
      const paperShape = polygon([[-300, -480], [300, -480], ...teeth]);
      shadow(paperShape);
      put(paperShape, colors.paper);
      put(polygon([[-300, -480], [300, -480], [300, -330], [-300, -330]]), colors.ink);
      label('طلب رقم', 0, -404, 70, colors.paper);
      label('42', 0, -140, 330, colors.ink);
      put(roundRect(-230, 70, 460, 10, 5), colors.ink, 0.22);
      for (const [y, w] of [[120, 270], [172, 330], [224, 210]] as const) {
        put(roundRect(230 - w, y, w, 22, 11), colors.ink, 0.3);
        put(roundRect(-230, y, 70, 22, 11), colors.ink, 0.3);
      }
      put(ellipse(-210, 400, 130), colors.accent);
      check(-210, 400, 124, colors.ink);
      break;
    }
    case 'cup': {
      const saucer = ellipse(0, 0, 490);
      shadow(saucer, 26, 44, 0.3);
      put(saucer, colors.paper);
      put(ellipse(0, 0, 452), colors.ink, 0.07);
      put(ellipse(0, 0, 440), colors.paper);
      put(place(roundRect(250, -52, 220, 104, 46), { x: 0, y: 0, scale: 1, rotate: -38 }), colors.ink, 0.16, 8);
      put(place(roundRect(240, -56, 216, 104, 46), { x: 0, y: 0, scale: 1, rotate: -40 }), '#FFFFFF');
      put(place(roundRect(300, -26, 112, 44, 22), { x: 0, y: 0, scale: 1, rotate: -40 }), colors.ink, 0.22);
      put(ellipse(18, 28, 322), colors.ink, 0.25, 16);
      put(ellipse(0, 0, 318), '#FFFFFF');
      put(ellipse(0, 0, 280), '#3A1D0F');
      put(ellipse(0, 0, 268), '#7A4322');
      put(ellipse(0, 0, 252), '#B9753F');
      // Rosetta poured into the crema.
      for (let i = 0; i < 4; i += 1) {
        const y = 110 - i * 72;
        const w = 150 - i * 26;
        const leaf: Path = [
          ['m', 0, y + 34],
          ['b', w * 0.6, y + 40, w, y - 10, w * 0.94, y - 66],
          ['b', w * 0.6, y - 22, w * 0.2, y - 12, 0, y - 8],
          ['b', -w * 0.2, y - 12, -w * 0.6, y - 22, -w * 0.94, y - 66],
          ['b', -w, y - 10, -w * 0.6, y + 40, 0, y + 34],
        ];
        put(leaf, '#FBEBD3');
      }
      put(ellipse(0, -176, 34, 44), '#FBEBD3');
      put(arcBand(0, 0, 299, 12, 196, 254), colors.ink, 0.1);
      break;
    }
    case 'beans': {
      const bean = (x: number, y: number, scale: number, rotate: number, fill: string): void => {
        const own = { x, y, scale, rotate };
        const shape = ellipse(0, 0, 112, 158);
        shadow(place(shape, own), 12, 22, 0.28);
        put(place(shape, own), fill);
        const crease: Path = [
          ['m', 10, -146],
          ['b', -62, -70, 62, 50, -14, 146],
          ['b', 30, 60, -30, -60, 10, -146],
        ];
        put(place(crease, own), '#FBEBD3', 0.85);
        put(place(arcBand(0, 0, 86, 14, 196, 238), own), '#FFFFFF', 0.16);
      };
      bean(-250, -230, 1.35, -32, '#5A2E17');
      bean(170, -300, 1.1, 38, '#7A4322');
      bean(300, 60, 1.45, -14, '#3F1E0E');
      bean(-40, 90, 1.25, 64, '#6B3A1E');
      bean(-330, 260, 1.15, 18, '#7A4322');
      bean(120, 380, 1.2, -52, '#5A2E17');
      break;
    }
    case 'bag': {
      const body = polygon([[-290, -330], [290, -330], [330, 480], [-330, 480]]);
      shadow(body);
      put(body, '#C99A66');
      put(polygon([[170, -330], [290, -330], [330, 480], [204, 480]]), '#8E6236', 0.4);
      put(polygon([[-290, -470], [290, -470], [290, -318], [-290, -318]]), colors.ink);
      put(roundRect(-290, -402, 580, 12, 6), colors.paper, 0.25);
      put(roundRect(-196, -170, 392, 440, 24), colors.paper);
      put(ellipse(0, -28, 92, 124), '#5A2E17');
      const crease: Path = [
        ['m', 8, -142],
        ['b', -50, -78, 50, 22, -12, 86],
        ['b', 24, 20, -24, -80, 8, -142],
      ];
      put(crease, colors.paper);
      label('طازة', 0, 186, 96, colors.ink);
      put(ellipse(250, -190, 104), colors.accent);
      check(250, -190, 96, colors.ink);
      break;
    }
    case 'arches': {
      const arch = (x: number, w: number, top: number, fill: string): void => {
        const r = w / 2;
        put(
          [
            ['m', x - r, 520],
            ['l', x - r, top + r],
            ['b', x - r, top + r * (1 - K_ARC), x - r * K_ARC, top, x, top],
            ['b', x + r * K_ARC, top, x + r, top + r * (1 - K_ARC), x + r, top + r],
            ['l', x + r, 520],
          ],
          fill
        );
      };
      put(ellipse(250, -310, 150), colors.accent);
      arch(0, 940, -220, colors.brandDeep);
      arch(0, 700, -60, colors.paper);
      arch(0, 460, 100, colors.ink);
      arch(0, 220, 260, colors.accent);
      break;
    }
    case 'orbit': {
      put(ellipse(0, 0, 490), colors.brandDeep);
      put(ellipse(0, 0, 380), colors.paper);
      put(ellipse(0, 0, 262), colors.ink);
      put(ellipse(0, 0, 130), colors.accent);
      put(ellipse(346, -346, 82), colors.accent);
      put(ellipse(-230, 222, 52), colors.paper);
      break;
    }
    case 'tiles': {
      const size = 320;
      const fills = [colors.ink, colors.paper, colors.accent, colors.brandDeep];
      for (let i = 0; i < 9; i += 1) {
        const x = -480 + (i % 3) * size;
        const y = -480 + Math.floor(i / 3) * size;
        put(polygon([[x, y], [x + size + 1, y], [x + size + 1, y + size + 1], [x, y + size + 1]]), fills[(i * 3 + 1) % 4]);
        const fill = fills[(i * 3 + 3) % 4];
        if (i % 3 === 1) put(ellipse(x + size / 2, y + size / 2, size * 0.34), fill);
        else {
          const right = i % 2 === 0;
          put(
            [
              ['m', right ? x + size : x, y],
              ['l', right ? x + size : x, y + size],
              ['b', right ? x + size * (1 - K_ARC) : x + size * K_ARC, y + size, right ? x : x + size, y + size * K_ARC, right ? x : x + size, y],
            ],
            fill
          );
        }
      }
      break;
    }
  }
}

const K_ARC = 0.5522847;
