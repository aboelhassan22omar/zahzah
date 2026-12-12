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
import { musicBedWav, wavSeconds } from '../media/musicBed.js';
import { fashionPalette } from '../media/brandKit.js';
import { reelVoiceover } from '../tts/ttsService.js';
import { geminiEnabled } from '../ai/geminiClient.js';
import { planStory, renderStoryReel, storyTimeline, storyVoiceText, voiceTempo, type StoryPlan } from './storyReel.js';
import {
  defaultVoiceover,
  drawFashionOverlay,
  FASHION_END_SEC,
  MAX_REEL_SEC,
  planFashionScenes,
  REEL_CROWN,
  renderEndStill,
  renderSceneStills,
  stretchScenes,
  type FashionReelInput,
} from './fashionReel.js';
import type {
  RemotionCompositionProps,
  VideoBuildRequest,
  VideoBuildResponse,
  VideoEngine,
  VideoScriptScene,
} from '../types/index.js';

export { checkFfmpegAvailable } from '../media/ffmpeg.js';

/** No voice could be made for a reel that must be spoken: the render waits for the next try. */
export class VoiceUnavailableError extends Error {
  constructor() {
    super('no voice-over could be made (every free Gemini TTS model failed or is out of quota); the reel waits instead of going out mute');
    this.name = 'VoiceUnavailableError';
  }
}

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const CROSSFADE_SEC = 0.5;
const END_CARD_SEC = 2.6;
const MAX_SCENES = 10;
const MAX_TOTAL_SEC = 60;
const RENDER_TIMEOUT_MS = 150_000;
/** Story reels draw more per frame; a small server may need a few minutes. */
const STORY_TIMEOUT_MS = 360_000;

function hashSeed(value: string): number {
  let h = 2166136261;
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0;
  return h;
}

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

export interface ReelExtras {
  /** A fashion brand's product reel: real pictures only (video/fashionReel.ts). */
  fashion?: FashionReelInput;
  /** Spoken over the reel when a Gemini key is set; otherwise the scenes' voiceoverAr lines. */
  voiceoverText?: string;
}

interface ReelAudio {
  /** Music bed WAV as long as the reel (omitted when noMusic is true). */
  bed?: string;
  /** Voice-over WAV, starting after `voiceDelay` seconds. */
  voice?: string;
  voiceDelay?: number;
}

interface StaticLogo {
  path: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Fades out at this time. */
  until: number;
}

function buildFfmpegArgs(
  inputs: string[],
  clipSeconds: number[],
  total: number,
  output: string,
  audio: ReelAudio,
  logo?: StaticLogo
): string[] {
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
  let extra = inputs.length;
  const extraInputs: string[] = [];
  if (logo) {
    // The crown stays still while the photos move under it.
    extraInputs.push('-loop', '1', '-framerate', String(FPS), '-t', total.toFixed(3), '-i', logo.path);
    chains.push(
      `[${extra}:v]scale=${Math.round(logo.w / 2) * 2}:${Math.round(logo.h / 2) * 2}:flags=lanczos,format=rgba,` +
        `fade=t=in:st=0:d=0.4:alpha=1,fade=t=out:st=${Math.max(0, logo.until - 0.45).toFixed(3)}:d=0.45:alpha=1[logo]`,
      `[${last}][logo]overlay=${Math.round(logo.x)}:${Math.round(logo.y)}:eof_action=pass:format=auto[withlogo]`
    );
    last = 'withlogo';
    extra += 1;
  }
  chains.push(
    `[${last}]format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,` +
      'ass=overlay.ass:fontsdir=fonts:shaping=complex,format=yuv420p[v]'
  );
  if (audio.bed) {
    extraInputs.push('-i', audio.bed);
    const bed = extra;
    extra += 1;
    if (audio.voice) {
      extraInputs.push('-i', audio.voice);
      const delay = Math.round((audio.voiceDelay ?? 0.5) * 1000);
      chains.push(
        `[${bed}:a]aresample=48000,volume=0.5[bed]`,
        `[${extra}:a]aresample=48000,aformat=channel_layouts=mono,pan=stereo|c0=0.7071*c0|c1=0.7071*c0,adelay=${delay}|${delay},volume=1.15[voice]`,
        `[bed][voice]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=${Math.max(0, total - 0.6).toFixed(3)}:d=0.6[a]`
      );
    } else {
      chains.push(`[${bed}:a]aresample=48000[a]`);
    }
  } else if (audio.voice) {
    extraInputs.push('-i', audio.voice);
    const delay = Math.round((audio.voiceDelay ?? 0.35) * 1000);
    chains.push(
      `[${extra}:a]aresample=48000,aformat=channel_layouts=mono,pan=stereo|c0=0.7071*c0|c1=0.7071*c0,adelay=${delay}|${delay},apad=whole_dur=${total.toFixed(3)},alimiter=limit=0.89:level=false,afade=t=out:st=${Math.max(0, total - 0.4).toFixed(3)}:d=0.4[a]`
    );
  } else {
    extraInputs.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${total.toFixed(3)}`);
    chains.push(`[${extra}:a]aresample=48000[a]`);
  }
  return [
    ...inputs.flatMap((file) => ['-protocol_whitelist', 'file,pipe', '-i', file]),
    ...extraInputs,
    '-filter_complex', chains.join(';'),
    '-map', '[v]', '-map', '[a]',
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

/** Writes the voice-over (when there is one) and optional music bed of `total` seconds into `dir`. */
async function prepareAudio(dir: string, total: number, seed: string, voice?: Buffer, noMusic = false): Promise<ReelAudio> {
  let bed: string | undefined;
  if (!noMusic) {
    bed = path.join(dir, 'bed.wav');
    await fs.writeFile(bed, musicBedWav(total, seed));
  }
  if (!voice) return { bed };
  const file = path.join(dir, 'voice.wav');
  await fs.writeFile(file, voice);
  return { bed, voice: file, voiceDelay: 0.35 };
}

export async function buildShortVideo(req: VideoBuildRequest & ReelExtras): Promise<VideoBuildResponse> {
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

  const fashion = req.fashion && req.fashion.shots.length > 0 ? req.fashion : undefined;
  const fashionScenes = fashion ? planFashionScenes(fashion) : [];
  const scenes = fashion
    ? fashionScenes.map((scene, index) => ({
        sceneNumber: index + 1,
        durationSeconds: scene.seconds,
        visualDescription: path.basename(scene.shot.path),
        overlayTextAr: scene.title,
        overlayTextEn: '',
      }))
    : normaliseScenes(req);
  let seconds = fashion
    ? stretchScenes(fashionScenes, fashionScenes.reduce((sum, scene) => sum + scene.seconds, 0) + FASHION_END_SEC, FPS)
    : planDurations(scenes, req.durationSeconds);
  const endSeconds = fashion ? FASHION_END_SEC : END_CARD_SEC;
  let total = seconds.reduce((sum, value) => sum + value, 0) + endSeconds;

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
  let renderer = (fashion ? 'slideshow' : 'drawn') as 'story' | 'slideshow' | 'drawn';
  const startedAt = Date.now();
  // The voice first: a fashion reel stretches to fit it (up to 20 s); others keep their length.
  // Fashion: the story reel (video/storyReel.ts); its captions are what she says.
  const story: StoryPlan | undefined = fashion
    ? planStory({
        kit: fashion.kit,
        product: fashion.product,
        shots: fashion.shots,
        promises: fashion.promises,
        cta: req.ctaText,
        seed: fashion.seed ?? hashSeed(`${slug}|${req.title}`),
        copy: { hook: fashion.hook, desire: fashion.desire, voice: fashion.voice, tag: fashion.tag },
      })
    : undefined;
  // A story reel speaks its own script (ending on the call to action; the price is shown, never said), so its
  // captions and pictures follow what she says.
  const spoken = cleanDisplayText(
    (story ? storyVoiceText(story) : '') ||
      req.voiceoverText ||
      (Array.isArray(req.scenes) ? req.scenes : []).map((scene) => String(scene?.voiceoverAr ?? '').trim()).filter(Boolean).join('، ') ||
      (fashion ? defaultVoiceover(fashion) : ''),
    600
  );
  // One take, one voice, the whole script (tts/ttsService.ts): never pieces, never two voices.
  const voice = spoken ? await reelVoiceover(spoken, { voice: fashion?.kit.assets?.voice }) : undefined;
  const voiceOnly = Boolean(fashion && (fashion.kit.assets?.noMusic ?? true));
  if (fashion && voiceOnly && spoken && !voice && geminiEnabled()) {
    // A voice-only brand's reel says the call to action; a mute one does not ship.
    throw new VoiceUnavailableError();
  }
  const voiceSec = voice ? voice.seconds : 0;
  const tempo = story ? voiceTempo(story, voiceSec) : 1;
  const timeline = story ? storyTimeline(story, voiceSec, 0.35, voice?.pauses ?? []) : undefined;
  const storySeconds = timeline?.seconds;
  if (storySeconds) {
    total = storySeconds.reduce((sum, value) => sum + value, 0);
    remotionProps.durationInFrames = Math.round(total * FPS);
    remotionProps.scenes = story!.scenes.map((scene, index) => ({
      sceneNumber: index + 1,
      durationSeconds: Number(storySeconds[index].toFixed(2)),
      visualDescription: scene.kind,
      overlayTextAr: scene.headline ?? scene.caption,
      overlayTextEn: '',
      voiceoverAr: scene.caption,
    }));
  } else if (fashion && voiceSec > 0 && voiceSec + 1.4 > total) {
    seconds = stretchScenes(fashionScenes, voiceSec + 1.4, FPS);
    total = seconds.reduce((sum, value) => sum + value, 0) + endSeconds;
    remotionProps.durationInFrames = Math.round(total * FPS);
  }
  if (voiceSec > total) console.warn(`[video] The voice-over (${voiceSec.toFixed(1)} s) is longer than the reel; its end is cut.`);
  const noMusic = voiceOnly;
  try {
    await renderQueue(() =>
      withRenderDir(async (dir) => {
        const audio = await prepareAudio(dir, total, `${slug}|${req.title}`, voice?.wav, noMusic);
        if (fashion && story && storySeconds) {
          try {
            args = await renderStoryReel(
              dir,
              { kit: fashion.kit, product: fashion.product, shots: fashion.shots, promises: fashion.promises, cta: req.ctaText, seed: 0 },
              story,
              storySeconds,
              outputPath,
              { ...audio, voiceTempo: tempo, voiceGaps: timeline?.gaps },
              STORY_TIMEOUT_MS
            );
            renderer = 'story';
            return;
          } catch (error) {
            // The slideshow below still gives her a real video of the piece.
            console.error('[video] Story reel failed, rendering the slideshow:', error instanceof Error ? error.message : error);
            await fs.rm(outputPath, { force: true }).catch(() => undefined);
            seconds = stretchScenes(fashionScenes, Math.min(MAX_REEL_SEC, total), FPS);
            total = seconds.reduce((sum, value) => sum + value, 0) + endSeconds;
            if (!noMusic) {
              audio.bed = path.join(dir, 'bed.wav');
              await fs.writeFile(audio.bed, musicBedWav(total, `${slug}|${req.title}`));
            }
          }
        }
        if (fashion) {
          const palette = fashionPalette(fashion.kit);
          const stills = await renderSceneStills(dir, fashionScenes, palette);
          stills.push(await renderEndStill(dir, fashion.kit));
          const doc = new AssDocument(WIDTH, HEIGHT);
          drawFashionOverlay(doc, fashion, fashionScenes, seconds, CROSSFADE_SEC, total);
          await fs.writeFile(path.join(dir, 'overlay.ass'), doc.toString(), 'utf8');
          // The crown on the paper masthead, still while the photos move.
          const crown = fashion.kit.assets?.logo.onLight;
          const logo = crown
            ? {
                path: crown,
                x: (WIDTH - REEL_CROWN.w) / 2,
                y: REEL_CROWN.y,
                w: REEL_CROWN.w,
                h: REEL_CROWN.w / (fashion.kit.assets?.logo.aspect ?? 1),
                until: seconds.reduce((a, b) => a + b, 0) + CROSSFADE_SEC,
              }
            : undefined;
          args = buildFfmpegArgs(stills, [...seconds.map((value) => value + CROSSFADE_SEC), endSeconds], total, outputPath, audio, logo);
          await runFfmpeg(args, { cwd: dir, timeoutMs: RENDER_TIMEOUT_MS });
          return;
        }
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

        args = buildFfmpegArgs(inputs, [...seconds.map((value) => value + CROSSFADE_SEC), END_CARD_SEC], total, outputPath, audio);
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
      `(${fashion ? `${renderer === 'story' ? 'story reel' : 'slideshow'} of real photos of ${fashion.product.slug}` : photos.length > 0 ? 'supplied images' : 'drawn scenes'}, ` +
      `${voice ? `voice-over (${voice.voice} on ${voice.model}, one take, ${voiceSec.toFixed(1)} s)${noMusic ? ', no music' : ' over a music bed'}` : noMusic ? 'silent (no music)' : 'music bed'}, ${storage} storage).`,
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
