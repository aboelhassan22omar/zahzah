import fs from 'node:fs/promises';
import { cleanHandle, DEFAULT_STYLE, drawBadge, drawSignatureBar, type BrandKit } from '../media/brandKit.js';
import path from 'node:path';
import { describeError } from '../ai/errors.js';
import { config } from '../config/env.js';
import { AssDocument, ellipse, polygon, roundRect } from '../media/ass.js';
import { createPalette, type Palette } from '../media/artwork.js';
import { canRenderGraphics, checkFfmpegAvailable, createQueue, QueueFullError, runFfmpeg, withRenderDir } from '../media/ffmpeg.js';
import { mediaPath, resolveMediaImage, sanitizeSlug, uniqueBaseName } from '../media/mediaFiles.js';
import { publishMedia } from '../media/mediaStorage.js';
import { renderSceneBackground, sceneLook } from '../media/poster.js';
import { buttonText, cleanDisplayText, fitText, isRtl, measureText } from '../media/textLayout.js';
import type {
  RemotionCompositionProps,
  VideoBuildRequest,
  VideoBuildResponse,
  VideoEngine,
  VideoScriptScene,
} from '../types/index.js';

export { checkFfmpegAvailable } from '../media/ffmpeg.js';

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const CROSSFADE_SEC = 0.5;
const END_CARD_SEC = 2.6;
const MAX_SCENES = 10;
const MAX_TOTAL_SEC = 60;
const RENDER_TIMEOUT_MS = 150_000;

/** Encoding uses every core, so one video renders at a time. */
const renderQueue = createQueue(1, 8);

function defaultScenes(req: VideoBuildRequest): VideoScriptScene[] {
  return [
    {
      sceneNumber: 1,
      durationSeconds: 3,
      visualDescription: 'Opening frame with the headline.',
      overlayTextAr: req.title,
      overlayTextEn: '',
    },
    {
      sceneNumber: 2,
      durationSeconds: 4,
      visualDescription: 'Main benefit.',
      overlayTextAr: 'راسلنا ونرد عليك بكل التفاصيل',
      overlayTextEn: '',
    },
  ];
}

function normaliseScenes(req: VideoBuildRequest): VideoScriptScene[] {
  const given = Array.isArray(req.scenes) ? req.scenes : [];
  const usable = given
    .filter((scene): scene is VideoScriptScene => Boolean(scene) && typeof scene === 'object')
    .slice(0, MAX_SCENES)
    .map((scene, index) => ({
      sceneNumber: index + 1,
      durationSeconds: Math.min(8, Math.max(1.5, Number(scene.durationSeconds) || 3)),
      visualDescription: String(scene.visualDescription ?? ''),
      overlayTextAr: String(scene.overlayTextAr ?? ''),
      overlayTextEn: String(scene.overlayTextEn ?? ''),
      ...(scene.voiceoverAr ? { voiceoverAr: String(scene.voiceoverAr) } : {}),
    }));
  return usable.length > 0 ? usable : defaultScenes(req);
}

/** Scene lengths in seconds; together with the end card they add up to the requested total. */
function planDurations(scenes: VideoScriptScene[], requested?: number): number[] {
  const natural = scenes.map((scene) => scene.durationSeconds);
  const sum = natural.reduce((total, value) => total + value, 0);
  const minimum = scenes.length * 1.5 + END_CARD_SEC;
  const wanted = Number(requested) > 0 ? Number(requested) : sum + END_CARD_SEC;
  const total = Math.min(MAX_TOTAL_SEC, Math.max(minimum, wanted));
  const factor = (total - END_CARD_SEC) / sum;
  // Whole frames, so the crossfade offsets and the overlay timing stay in step.
  return natural.map((value) => Math.round(value * factor * FPS) / FPS);
}

interface Scene {
  arabic: string;
  english: string;
  seconds: number;
  palette: Palette;
  photo: boolean;
}

function drawSceneText(doc: AssDocument, scene: Scene, start: number): void {
  const end = start + scene.seconds;
  const timing = { start: start + 0.25, end: end + 0.2, fadeInMs: 380, fadeOutMs: 250, riseFrom: 36 };
  const margin = 84;
  const main = scene.arabic || scene.english;
  if (!main) return;

  if (scene.photo) {
    const steps = 40;
    for (let i = 0; i < steps; i += 1) {
      const bottom = 1080 * Math.pow((i + 1) / steps, 0.6);
      doc.shape(polygon([[0, 0], [WIDTH, 0], [WIDTH, bottom], [0, bottom]]), {
        fill: scene.palette.ink,
        opacity: 0.05,
        start,
        end: end + CROSSFADE_SEC,
        fadeInMs: CROSSFADE_SEC * 1000,
        fadeOutMs: CROSSFADE_SEC * 1000,
      });
    }
  }

  const heading = fitText(main, {
    maxWidth: WIDTH - margin * 2, maxHeight: 470, maxLines: 4, maxEm: 132, minEm: 56, weight: 'bold',
  });
  const align = heading.rtl ? 'right' : 'left';
  const edge = heading.rtl ? WIDTH - margin : margin;
  // Starts below the brand badge, itself below the app controls at the top of Reels and TikTok.
  const bottom = doc.block(heading, edge, 330, align, { ...timing, color: scene.palette.text }, 0.09);
  drawSignatureBar(doc, scene.palette, { edge, y: bottom + 30, align }, { ...timing, start: timing.start + 0.15 });

  if (scene.arabic && scene.english && scene.english !== scene.arabic) {
    const sub = fitText(scene.english, {
      maxWidth: WIDTH - margin * 2 - 60, maxHeight: 120, maxLines: 2, maxEm: 46, minEm: 32, weight: 'medium',
    });
    doc.block(sub, edge, bottom + 26, align, { ...timing, start: timing.start + 0.22, color: scene.palette.textSoft });
  }
}

function drawEndCard(doc: AssDocument, palette: Palette, kit: BrandKit, cta: string, start: number, total: number): void {
  const center = WIDTH / 2;
  const timing = { start: start + 0.25, end: total + 1, fadeInMs: 400, riseFrom: 40 };
  // The same badge as on every post, large.
  const bottom = drawBadge(doc, palette, kit, { edge: center, y: 470, size: 170, align: 'center', maxWidth: WIDTH - 180 }, timing);
  const barBottom = drawSignatureBar(doc, palette, { edge: center, y: bottom + 34, align: 'center', width: 180 }, timing);
  const pillTop = Math.max(930, barBottom + 64);

  const textWidth = measureText(cta, 52, 'bold');
  const em = Math.min(52, (52 * (WIDTH - 260)) / textWidth);
  const width = Math.min(WIDTH - 140, textWidth + 120);
  const pill = { ...timing, start: timing.start + 0.35 };
  doc.shape(roundRect(center - width / 2, pillTop, width, 132, 66), { ...pill, fill: palette.buttonFill });
  doc.line(cta, center, pillTop + 66, em, 'bold', 'center', { ...pill, color: palette.buttonText });
}

/** Slow push in or out around a drifting centre. Sub-pixel, so it does not jitter like zoompan. */
function kenBurns(index: number, frames: number): string {
  const depth = 0.045;
  const progress = `min(1,on/${frames})`;
  const inset = index % 2 === 0 ? `${depth}*${progress}` : `${depth}*(1-${progress})`;
  const drift = (index % 3) - 1;
  const left = `W*(${inset})*${1 + drift * 0.5}`;
  const right = `W-W*(${inset})*${1 - drift * 0.5}`;
  const top = `H*(${inset})`;
  const bottom = `H-H*(${inset})`;
  return [
    `perspective=x0='${left}':y0='${top}'`,
    `x1='${right}':y1='${top}'`,
    `x2='${left}':y2='${bottom}'`,
    `x3='${right}':y3='${bottom}'`,
    'sense=source:eval=frame:interpolation=linear',
  ].join(':');
}

function buildFfmpegArgs(inputs: string[], clipSeconds: number[], total: number, output: string): string[] {
  const chains = inputs.map((_, index) => {
    const frames = Math.round(clipSeconds[index] * FPS);
    // The end card stands still; the scenes move.
    const motion = index < inputs.length - 1 ? `${kenBurns(index, frames)},` : '';
    return (
      `[${index}:v]scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase:flags=lanczos:` +
      `out_color_matrix=bt709:out_range=tv,crop=${WIDTH}:${HEIGHT},setsar=1,format=yuv420p,` +
      `loop=loop=-1:size=1:start=0,setpts=N/${FPS}/TB,fps=${FPS},trim=end_frame=${frames},${motion}` +
      `setpts=N/${FPS}/TB,settb=1/${FPS}[c${index}]`
    );
  });
  let last = 'c0';
  let offset = 0;
  for (let index = 1; index < inputs.length; index += 1) {
    offset += clipSeconds[index - 1] - CROSSFADE_SEC;
    chains.push(`[${last}][c${index}]xfade=transition=fade:duration=${CROSSFADE_SEC}:offset=${offset.toFixed(4)}[x${index}]`);
    last = `x${index}`;
  }
  chains.push(
    `[${last}]setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,` +
      'ass=overlay.ass:fontsdir=fonts:shaping=complex,format=yuv420p[v]'
  );
  return [
    ...inputs.flatMap((file) => ['-protocol_whitelist', 'file,pipe', '-i', file]),
    // Platforms expect an audio track even when the clip is silent.
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-filter_complex', chains.join(';'),
    '-map', '[v]', '-map', `${inputs.length}:a`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '10M', '-bufsize', '20M',
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-g', String(FPS * 2),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '128k',
    '-t', (total - 0.5 / FPS).toFixed(3), '-movflags', '+faststart',
    output,
  ];
}

/** The text-free original of one of our posters, so a headline is never printed over a headline. */
async function textFreeImage(filePath: string): Promise<string | undefined> {
  if (!/-poster\.(png|jpg)$/i.test(filePath)) return filePath;
  const clean = filePath.replace(/-poster\.(png|jpg)$/i, '-photo.png');
  return fs.access(clean).then(() => clean, () => undefined);
}

export async function buildShortVideo(req: VideoBuildRequest): Promise<VideoBuildResponse> {
  await fs.mkdir(config.mediaOutputDir, { recursive: true });

  const engine: VideoEngine = req.engine === 'remotion' ? 'remotion' : 'ffmpeg';
  const projectName = cleanDisplayText(req.projectName, 48) || 'Pocket Pager';
  const slug = sanitizeSlug(req.projectSlug || req.projectName, 'pocket-pager');
  const ctaText = buttonText(req.ctaText, 52) || 'راسلنا على واتساب';
  const kit: BrandKit = { name: projectName, color: req.brandColor, accent: req.brandAccent, style: req.brandStyle, handle: cleanHandle(req.brandHandle) };
  const requestedName = typeof req.outputFileName === 'string' ? req.outputFileName.replace(/\.mp4$/i, '') : '';
  // The suffix keeps two requests with the same name from overwriting each other.
  const baseName = requestedName ? uniqueBaseName(sanitizeSlug(requestedName, slug)) : `${uniqueBaseName(slug)}-reel`;
  const outputPath = mediaPath(`${baseName}.mp4`);
  const manifestPath = mediaPath(`${baseName}-manifest.json`);

  const givenImages = Array.isArray(req.imagePaths) ? req.imagePaths.slice(0, MAX_SCENES) : [];
  const images = await Promise.all(givenImages.map(resolveMediaImage));
  const photos = (await Promise.all(images.map(textFreeImage))).filter((file): file is string => Boolean(file));

  const scenes = normaliseScenes(req);
  const seconds = planDurations(scenes, req.durationSeconds);
  const total = seconds.reduce((sum, value) => sum + value, 0) + END_CARD_SEC;

  const remotionProps: RemotionCompositionProps = {
    compositionId: 'VerticalPromoReel9x16',
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    durationInFrames: Math.round(total * FPS),
    projectName,
    title: String(req.title ?? ''),
    ctaText,
    brandColor: createPalette(req.brandColor, 'flood').brand,
    imagePaths: images,
    scenes: scenes.map((scene, index) => ({ ...scene, durationSeconds: Number(seconds[index].toFixed(2)) })),
  };

  const ffmpegAvailable = checkFfmpegAvailable();
  const finish = async (
    result: Pick<VideoBuildResponse, 'mode' | 'ffmpegArgs' | 'notes'> & { publicUrl?: string }
  ): Promise<VideoBuildResponse> => {
    const response: VideoBuildResponse = {
      mode: result.mode,
      engine,
      ffmpegAvailable,
      commandPreview: [config.ffmpegPath, ...result.ffmpegArgs]
        .map((arg) => (/[\s;[\]']/.test(arg) ? JSON.stringify(arg) : arg))
        .join(' '),
      ffmpegArgs: result.ffmpegArgs,
      manifestPath,
      ...(result.mode === 'rendered' ? { outputPath, mimeType: 'video/mp4' } : {}),
      publicUrl: result.publicUrl ?? '',
      durationSeconds: Number(total.toFixed(2)),
      remotionProps,
      notes: result.notes,
    };
    await fs.writeFile(manifestPath, JSON.stringify({ ...response, createdAt: new Date().toISOString() }, null, 2), 'utf8');
    return response;
  };

  if (engine === 'remotion') {
    return finish({
      mode: 'demo_manifest',
      ffmpegArgs: [],
      notes:
        'No video was rendered: the "remotion" engine only exports composition props to the manifest. Use engine "ffmpeg" to get an MP4.',
    });
  }
  if (!canRenderGraphics()) {
    return finish({
      mode: 'demo_manifest',
      ffmpegArgs: [],
      notes: ffmpegAvailable
        ? 'No video was rendered: the bundled fonts (backend/assets/fonts) are missing. The storyboard was saved as a manifest.'
        : 'No video was rendered: ffmpeg was not found. The storyboard was saved as a manifest.',
    });
  }

  let args: string[] = [];
  const startedAt = Date.now();
  try {
    await renderQueue(() =>
      withRenderDir(async (dir) => {
        const look = {
          brandColor: req.brandColor,
          businessHint: `${slug} ${projectName}`,
          seed: `${slug}|${req.title}`,
        };
        const doc = new AssDocument(WIDTH, HEIGHT);
        const inputs: string[] = [];
        const style = req.brandStyle ?? DEFAULT_STYLE;
        let firstPalette: Palette | undefined;
        let start = 0;
        for (const [index, script] of scenes.entries()) {
          const photo = photos.length > 0 ? photos[index % photos.length] : undefined;
          // One style for every scene: the project's own.
          const palette = createPalette(req.brandColor, photo ? 'deep' : style, req.brandAccent);
          if (index === 0) firstPalette = palette;
          if (photo) {
            inputs.push(photo);
          } else {
            await renderSceneBackground({ ...look, brandAccent: req.brandAccent, brandStyle: style, index, output: path.join(dir, `scene-${index}.png`) });
            inputs.push(`scene-${index}.png`);
          }
          drawSceneText(
            doc,
            {
              arabic: cleanDisplayText(script.overlayTextAr, 110),
              // The owner asked for Arabic only (2026-12-08): no second English line on screen.
              english: '',
              seconds: seconds[index],
              palette,
              photo: Boolean(photo),
            },
            start
          );
          start += seconds[index];
        }

        // The brand badge stays on screen through every scene, like a channel logo.
        if (firstPalette) {
          const rtl = isRtl(projectName);
          drawBadge(doc, firstPalette, kit, { edge: rtl ? WIDTH - 84 : 84, y: 200, size: 72, align: rtl ? 'right' : 'left', maxWidth: WIDTH - 168 }, { start: 0, end: start + 0.2, fadeInMs: 300, fadeOutMs: 250 });
        }
        const endPalette = createPalette(req.brandColor, style, req.brandAccent);
        await renderEndCardBackground(dir, endPalette);
        inputs.push('end.png');
        drawEndCard(doc, endPalette, kit, ctaText, start, total);
        await fs.writeFile(path.join(dir, 'overlay.ass'), doc.toString(), 'utf8');

        args = buildFfmpegArgs(inputs, [...seconds.map((value) => value + CROSSFADE_SEC), END_CARD_SEC], total, outputPath);
        await runFfmpeg(args, { cwd: dir, timeoutMs: RENDER_TIMEOUT_MS });
      })
    );
  } catch (error) {
    await fs.rm(outputPath, { force: true }).catch(() => undefined);
    if (error instanceof QueueFullError) throw error;
    console.error('[video] Render failed:', error instanceof Error ? error.message : error);
    return finish({
      mode: 'demo_manifest',
      ffmpegArgs: args,
      notes: `No video was rendered: ${describeError(error)}. The storyboard was saved as a manifest.`,
    });
  }

  const { publicUrl, storage } = await publishMedia(outputPath);
  return finish({
    mode: 'rendered',
    ffmpegArgs: args,
    publicUrl,
    notes:
      `Rendered a ${total.toFixed(1)} s 1080x1920 MP4 in ${((Date.now() - startedAt) / 1000).toFixed(1)} s ` +
      `(${photos.length > 0 ? 'supplied images' : 'drawn scenes'}, silent audio track, ${storage} storage).`,
  });
}

async function renderEndCardBackground(dir: string, palette: Palette): Promise<void> {
  const doc = new AssDocument(WIDTH, HEIGHT);
  doc.shape(ellipse(WIDTH / 2, HEIGHT + 260, 980), { fill: palette.groundAlt });
  doc.shape(ellipse(WIDTH / 2, HEIGHT + 260, 660), { fill: palette.brand });
  doc.shape(ellipse(WIDTH / 2, HEIGHT + 260, 380), { fill: palette.accent });
  await fs.writeFile(path.join(dir, 'end.ass'), doc.toString(), 'utf8');
  await runFfmpeg(
    [
      '-f', 'lavfi', '-i', `color=c=0x${palette.ground.slice(1)}:s=${WIDTH}x${HEIGHT}:d=1:r=1`,
      '-vf', 'format=rgb24,ass=end.ass:fontsdir=fonts,noise=alls=3:allf=u,format=rgb24',
      '-frames:v', '1', '-update', '1', 'end.png',
    ],
    { cwd: dir }
  );
}
