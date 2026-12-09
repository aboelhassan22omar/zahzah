import { fontMetrics, type FontWeight } from './fonts.js';
import type { FittedText } from './textLayout.js';

/**
 * Small writer for ASS subtitle documents. libass (in both the Windows and the Alpine
 * ffmpeg) shapes Arabic with HarfBuzz/FriBidi and draws antialiased vector shapes, so one
 * format covers posters and video overlays.
 */

type Segment = ['m' | 'l', number, number] | ['b', number, number, number, number, number, number];
export type Path = Segment[];

const K = 0.5522847;

export function ellipse(cx: number, cy: number, rx: number, ry = rx): Path {
  const kx = rx * K;
  const ky = ry * K;
  return [
    ['m', cx + rx, cy],
    ['b', cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ['b', cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ['b', cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ['b', cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
  ];
}

export function roundRect(x: number, y: number, w: number, h: number, radius: number): Path {
  const r = Math.min(radius, w / 2, h / 2);
  const c = r * (1 - K);
  return [
    ['m', x + r, y],
    ['l', x + w - r, y],
    ['b', x + w - c, y, x + w, y + c, x + w, y + r],
    ['l', x + w, y + h - r],
    ['b', x + w, y + h - c, x + w - c, y + h, x + w - r, y + h],
    ['l', x + r, y + h],
    ['b', x + c, y + h, x, y + h - c, x, y + h - r],
    ['l', x, y + r],
    ['b', x, y + c, x + c, y, x + r, y],
  ];
}

export function polygon(points: Array<[number, number]>): Path {
  return points.map(([x, y], index) => [index === 0 ? 'm' : 'l', x, y]);
}

/** Ring segment with flat ends, angles in degrees, clockwise from 3 o'clock. */
export function arcBand(cx: number, cy: number, radius: number, thickness: number, from: number, to: number): Path {
  const steps = Math.max(8, Math.ceil(Math.abs(to - from) / 3));
  const point = (r: number, i: number): [number, number] => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  };
  const outer = Array.from({ length: steps + 1 }, (_, i) => point(radius + thickness / 2, i));
  const inner = Array.from({ length: steps + 1 }, (_, i) => point(radius - thickness / 2, steps - i));
  return polygon([...outer, ...inner]);
}

export interface Placement {
  x: number;
  y: number;
  scale: number;
  rotate?: number;
}

export function place(path: Path, { x, y, scale, rotate = 0 }: Placement): Path {
  const angle = (rotate * Math.PI) / 180;
  const cos = Math.cos(angle) * scale;
  const sin = Math.sin(angle) * scale;
  return path.map((segment) => {
    const out: Array<string | number> = [segment[0]];
    for (let i = 1; i < segment.length; i += 2) {
      const px = segment[i] as number;
      const py = segment[i + 1] as number;
      out.push(px * cos - py * sin + x, px * sin + py * cos + y);
    }
    return out as unknown as Segment;
  });
}

/** Seconds on the timeline plus optional fades, for video overlays. */
export interface Timing {
  start?: number;
  end?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  /** Slide up into place by this many pixels while fading in. */
  riseFrom?: number;
}

export interface ShapeStyle extends Timing {
  fill: string;
  opacity?: number;
  blur?: number;
}

export interface TextStyle extends Timing {
  color: string;
  opacity?: number;
  rotate?: number;
}

type Align = 'left' | 'center' | 'right';

const bgr = (hex: string): string => `&H${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`;
const alpha = (opacity = 1): string =>
  `&H${Math.round((1 - Math.min(1, Math.max(0, opacity))) * 255).toString(16).padStart(2, '0').toUpperCase()}&`;
const num = (value: number): string => String(Math.round(value * 100) / 100);

function timestamp(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}

export class AssDocument {
  private readonly events: string[] = [];

  constructor(
    readonly width: number,
    readonly height: number
  ) {}

  shape(path: Path, style: ShapeStyle): this {
    // \p4 = coordinates in 1/8 px. The document-sized anchor keeps the origin at 0,0.
    const body = path
      .map(([command, ...values]) => `${command} ${values.map((v) => Math.round((v as number) * 8)).join(' ')}`)
      .join(' ');
    const blur = style.blur ? `\\blur${num(style.blur)}` : '';
    this.push(
      style,
      0,
      0,
      `\\an7\\1c${bgr(style.fill)}\\1a${alpha(style.opacity)}\\bord0\\shad0${blur}\\p4`,
      body
    );
    return this;
  }

  /** One line of text; `y` is the vertical middle of the line's em box. */
  line(text: string, x: number, y: number, emPx: number, weight: FontWeight, align: Align, style: TextStyle): this {
    const metrics = fontMetrics(weight);
    const fontSize = (emPx * metrics.lineUnits) / metrics.unitsPerEm;
    // libass centres the ascent+descent box; shift so the baseline lands on y + 0.34em.
    const baselineFromTop = (emPx * metrics.ascentUnits) / metrics.unitsPerEm;
    const top = y + emPx * 0.34 - baselineFromTop;
    const anchor = align === 'left' ? 7 : align === 'center' ? 8 : 9;
    const rotate = style.rotate ? `\\frz${num(-style.rotate)}` : '';
    this.push(
      style,
      x,
      top,
      `\\an${anchor}\\fs${num(fontSize)}\\b${weight === 'bold' ? 1 : 0}\\1c${bgr(style.color)}\\1a${alpha(style.opacity)}\\bord0\\shad0${rotate}`,
      text
    );
    return this;
  }

  /** Draws fitted lines from the top `y`; returns the y below the block. */
  block(text: FittedText, x: number, y: number, align: Align, style: TextStyle, staggerSec = 0): number {
    text.lines.forEach((line, index) => {
      this.line(line, x, y + text.leadingPx * (index + 0.5), text.emPx, text.weight, align, {
        ...style,
        start: (style.start ?? 0) + staggerSec * index,
      });
    });
    return y + text.heightPx;
  }

  private push(timing: Timing, x: number, y: number, tags: string, body: string): void {
    const position = timing.riseFrom
      ? `\\move(${num(x)},${num(y + timing.riseFrom)},${num(x)},${num(y)},0,${timing.fadeInMs ?? 400})`
      : `\\pos(${num(x)},${num(y)})`;
    const fade =
      timing.fadeInMs || timing.fadeOutMs ? `\\fad(${timing.fadeInMs ?? 0},${timing.fadeOutMs ?? 0})` : '';
    const start = timestamp(timing.start ?? 0);
    const end = timestamp(timing.end ?? 3600);
    this.events.push(`Dialogue: 0,${start},${end},D,,0,0,0,,{${position}${fade}${tags}}${body}`);
  }

  toString(): string {
    return [
      '[Script Info]',
      'ScriptType: v4.00+',
      `PlayResX: ${this.width}`,
      `PlayResY: ${this.height}`,
      'WrapStyle: 2',
      'ScaledBorderAndShadow: yes',
      'YCbCr Matrix: None',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      // Encoding -1 = detect the paragraph direction from the text (Arabic reads right to left).
      'Style: D,IBM Plex Sans Arabic,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,-1',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      ...this.events,
      '',
    ].join('\n');
  }
}
