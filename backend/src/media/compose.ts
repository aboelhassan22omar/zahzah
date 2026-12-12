/**
 * Stills built from real pictures: a ground colour, a vector layer under the photos (shadows,
 * frames), photos cropped into any shape (arch, rounded card), logos, and the type on top.
 * One FFmpeg call; the shapes are libass drawings, so every edge is antialiased.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { AssDocument, polygon, type Path } from './ass.js';
import { createQueue, runFfmpeg, withRenderDir } from './ffmpeg.js';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotoLayer {
  path: string;
  box: Box;
  /** Outline in canvas coordinates; the photo shows only inside it. Default: the box. */
  mask?: Path;
  /** Point of the photo kept in view when cropping, 0..1 (default: centre, upper third). */
  focus?: { x: number; y: number };
  /** Above 1 crops in closer (detail shots). */
  zoom?: number;
}

export interface LogoLayer {
  path: string;
  box: Box;
}

export interface StillSpec {
  width: number;
  height: number;
  ground: string;
  under?: AssDocument;
  photos: PhotoLayer[];
  logos?: LogoLayer[];
  over: AssDocument;
  outputs: string[];
  /** Film grain strength; keeps flat colour from banding after recompression. */
  grain?: number;
}

const stillQueue = createQueue(2, 30);
const even = (value: number): number => Math.max(2, Math.round(value / 2) * 2);

/** Mask document: the outline in white on black, relative to the photo's own box. */
function maskDocument(layer: PhotoLayer, box: Box): AssDocument {
  const doc = new AssDocument(box.w, box.h);
  const outline = layer.mask ?? polygon([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]]);
  const local = outline.map(([command, ...values]) => [
    command,
    ...values.map((value, index) => value - (index % 2 === 0 ? box.x : box.y)),
  ]) as Path;
  doc.shape(local, { fill: '#FFFFFF' });
  return doc;
}

export function stillFilterGraph(spec: StillSpec): { inputs: string[]; graph: string; labels: string[] } {
  const { width, height } = spec;
  const inputs: string[] = ['-f', 'lavfi', '-i', `color=c=0x${spec.ground.slice(1)}:s=${width}x${height}:d=1:r=1`];
  const chains: string[] = [];
  let index = 1;
  let last = 'bg0';
  chains.push(`[0:v]format=rgb24${spec.under ? ',ass=under.ass:fontsdir=fonts:shaping=complex' : ''}[bg0]`);

  spec.photos.forEach((layer, i) => {
    const box = { x: Math.round(layer.box.x), y: Math.round(layer.box.y), w: even(layer.box.w), h: even(layer.box.h) };
    const zoom = Math.max(1, layer.zoom ?? 1);
    const fx = Math.min(1, Math.max(0, layer.focus?.x ?? 0.5));
    const fy = Math.min(1, Math.max(0, layer.focus?.y ?? 0.35));
    inputs.push('-protocol_whitelist', 'file,pipe', '-i', layer.path);
    inputs.push('-f', 'lavfi', '-i', `color=c=black:s=${box.w}x${box.h}:d=1:r=1`);
    const photo = index;
    const mask = index + 1;
    index += 2;
    chains.push(
      `[${photo}:v]scale=${even(box.w * zoom)}:${even(box.h * zoom)}:force_original_aspect_ratio=increase:flags=lanczos,` +
        `crop=${box.w}:${box.h}:(iw-ow)*${fx}:(ih-oh)*${fy},setsar=1,format=rgba[p${i}]`,
      `[${mask}:v]format=rgb24,ass=mask${i}.ass:fontsdir=fonts,format=gray[m${i}]`,
      `[p${i}][m${i}]alphamerge[pm${i}]`,
      `[${last}][pm${i}]overlay=${box.x}:${box.y}:format=auto[bg${i + 1}]`
    );
    last = `bg${i + 1}`;
  });

  (spec.logos ?? []).forEach((logo, i) => {
    inputs.push('-i', logo.path);
    chains.push(
      `[${index}:v]scale=${even(logo.box.w)}:${even(logo.box.h)}:flags=lanczos,format=rgba[l${i}]`,
      `[${last}][l${i}]overlay=${Math.round(logo.box.x)}:${Math.round(logo.box.y)}:format=auto[lg${i}]`
    );
    index += 1;
    last = `lg${i}`;
  });

  const grain = spec.grain ?? 3;
  const labels = spec.outputs.map((_, i) => `[o${i}]`);
  chains.push(
    `[${last}]format=rgb24,ass=over.ass:fontsdir=fonts:shaping=complex${grain > 0 ? `,noise=alls=${grain}:allf=u` : ''},format=rgb24,` +
      `split=${labels.length}${labels.join('')}`
  );
  return { inputs, graph: chains.join(';'), labels };
}

/** Renders the still once and writes it to every output (png, jpg). */
export async function composeStill(spec: StillSpec): Promise<void> {
  await stillQueue(() =>
    withRenderDir(async (dir) => {
      if (spec.under) await fs.writeFile(path.join(dir, 'under.ass'), spec.under.toString(), 'utf8');
      await fs.writeFile(path.join(dir, 'over.ass'), spec.over.toString(), 'utf8');
      await Promise.all(
        spec.photos.map((layer, i) => {
          const box = { x: Math.round(layer.box.x), y: Math.round(layer.box.y), w: even(layer.box.w), h: even(layer.box.h) };
          return fs.writeFile(path.join(dir, `mask${i}.ass`), maskDocument(layer, box).toString(), 'utf8');
        })
      );
      const { inputs, graph, labels } = stillFilterGraph(spec);
      const targets = spec.outputs.flatMap((output, i) => [
        '-map', labels[i],
        '-frames:v', '1',
        ...(/\.jpe?g$/i.test(output) ? ['-pix_fmt', 'yuvj420p', '-q:v', '2'] : []),
        '-update', '1',
        output,
      ]);
      await runFfmpeg([...inputs, '-filter_complex', graph, ...targets], { cwd: dir, timeoutMs: 60_000 });
    })
  );
}
