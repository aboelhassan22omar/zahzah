/**
 * Story reels for fashion brands (owner, 2026-12-12: "videos like the Pocket Pager ad"): a dark velvet
 * stage with drifting gold light, a small pill tag, a big two-line headline with one gold word, the
 * real piece in an arched frame that pops in and breathes, floating badges, and a caption bar whose
 * current word sits in a gold box. Scene by scene: hook -> desire -> the brand and the piece -> its
 * calm colours -> the fabric -> the real price, on screen only (a silent beat: the voice never says it) ->
 * «اطلبي من الموقع أو تواصلي معانا على واتساب», spoken last and on the button. One voice, one take.
 *
 * One FFmpeg process, no browser: the photo cards are RGBA stills moved and zoomed with expressions,
 * every word and shape is an animated libass event. It fits the backend's 768 MB container.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { arcBand, AssDocument, ellipse, roundRect, type Path } from '../media/ass.js';
import { fashionPalette, type BrandKit, type BrandPalette } from '../media/brandKit.js';
import { arch, displayName, promiseList, whatsappCta, type Promises } from '../media/fashionPoster.js';
import { runFfmpeg } from '../media/ffmpeg.js';
import { animPill, animShape, animText, glow, highlightWord, karaokeCaptions, withHighlight, type TextAnim } from '../media/motion.js';
import { colourCountLabel, findProductIn, type ProductFacts, type Shot } from '../media/productSource.js';
import { cleanDisplayText, fitText } from '../media/textLayout.js';
import { fashionHook } from '../claude/copyTemplates.js';
import { mentionsPrice, withoutPayment, withoutSpokenPrice } from '../media/adRules.js';

export const STORY_W = 1080;
export const STORY_H = 1920;
export const STORY_FPS = 30;
export const STORY_MIN_SEC = 15;
export const STORY_MAX_SEC = 35;

export interface StoryCopy {
  /** First on-screen line (copy scene 1, or the post's headline). */
  hook?: string;
  /** Second line: what she wants (copy scene 2). */
  desire?: string;
  /** Spoken lines from the copy, by scene order. */
  voice?: string[];
  tag?: string;
}

export interface StoryReelInput {
  kit: BrandKit;
  product: ProductFacts;
  shots: Shot[];
  promises?: Promises;
  copy?: StoryCopy;
  cta?: string;
  /** Same seed, same hook and layout choices. */
  seed: number;
}

export type SceneKind = 'hook' | 'desire' | 'reveal' | 'colours' | 'detail' | 'price' | 'cta';

export interface StoryScene {
  kind: SceneKind;
  /** The headline of the scene (none on reveal and cta). */
  headline?: string;
  /** The caption bar: what she says, as written on screen. */
  caption: string;
  /** What she says when it differs from the caption; '' = a silent scene (the price: shown, never said). */
  say?: string;
  /** Natural length in seconds. */
  seconds: number;
  shots: Shot[];
}

export interface StoryPlan {
  tag: string;
  chips: string[];
  scenes: StoryScene[];
}

const fronts = (shots: Shot[]): Shot[] => {
  const seen = new Set<string>();
  return shots.filter((shot) => {
    if (shot.view === 'back') return false;
    const key = shot.colour ?? shot.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const clean = (value: string | undefined, max = 60) => cleanDisplayText(value, max);

/** The scenes, their lines and pictures: copy first, then the hook library, then the facts. */
export function planStory(input: StoryReelInput): StoryPlan {
  const { product } = input;
  const name = displayName(product);
  const brand = input.kit.assets?.nameAr ?? input.kit.name;
  const library = fashionHook(input.seed, `${product.nameAr} ${product.category ?? ''}`);
  // A product name alone is no hook: the library opens instead, and the name comes with the reveal.
  // A line that names the piece, its price or a number would repeat the reveal or say the price: the
  // library line stands in for it, so no line is said or shown twice (owner, 2026-12-12).
  const namesPiece = (v: string) => Boolean(findProductIn(v, [product])) || v.includes(brand);
  const usable = (v: string) => Boolean(v) && !namesPiece(v) && !mentionsPrice(v);
  const given = clean(withoutPayment(input.copy?.hook ?? ''));
  const hook = usable(given) ? given : library.hook;
  const desireText = clean(withoutPayment(input.copy?.desire ?? ''));
  const desire = usable(desireText) && desireText !== hook ? desireText : library.desire;
  const voice = (input.copy?.voice ?? []).map((line) => clean(withoutSpokenPrice(withoutPayment(line)), 120));
  const voiceFor = (i: number, fallback: string) => (usable(voice[i] ?? '') && voice[i] !== voice[i - 1] ? voice[i] : fallback);
  const material = clean(product.material ?? product.fabric, 50);
  const front = fronts(input.shots);
  const hero = front[0] ?? input.shots[0];
  const count = product.colourCount > 1 ? product.colourCount : front.length;
  const colourShots = front.slice(0, 4);
  const back = input.shots.find((shot) => shot.view === 'back');
  const price = product.priceEgp ? Math.round(product.priceEgp) : undefined;
  const cta = whatsappCta(input.cta, input.kit.assets?.cta);

  // One flowing pitch in short spoken sentences (owner, 2026-12-12): hook, desire, the piece, its
  // colours and fabric, the real price on screen only, and the call to action said last. Never payment.
  const scenes: StoryScene[] = [
    { kind: 'hook', headline: hook, caption: voiceFor(0, hook), seconds: 2.8, shots: [hero] },
    { kind: 'desire', headline: desire, caption: voiceFor(1, desire), seconds: 2.8, shots: [hero] },
    { kind: 'reveal', caption: `ده ${name} من ${brand}`, seconds: 3, shots: [] },
  ];
  if (colourShots.length >= 2) {
    scenes.push({
      kind: 'colours',
      headline: count > 1 ? `متوفر بـ${colourCountLabel(count)}` : 'ألوان هادية',
      caption: count > 1 ? `متوفر بـ${colourCountLabel(count)}` : 'اختاري لونك الهادي',
      seconds: 1.45 * colourShots.length,
      shots: colourShots,
    });
  }
  if (material || back) {
    scenes.push({
      kind: 'detail',
      headline: material || 'من الضهر',
      caption: material ? `خامته ${material}` : 'وشوفيه من الضهر',
      seconds: 2.8,
      shots: [hero, ...(back ? [back] : [])],
    });
  }
  if (price) {
    // Shown big on screen, never said: a short silent beat in her take.
    scenes.push({ kind: 'price', headline: 'السعر', caption: '', say: '', seconds: PRICE_BEAT_SEC, shots: [] });
  }
  scenes.push({ kind: 'cta', caption: cta, seconds: 3.2, shots: [] });
  return { tag: clean(input.copy?.tag, 40) || library.tag, chips: [...library.chips], scenes };
}

/** Seconds the price stays on screen in silence. */
export const PRICE_BEAT_SEC = 2;

/** What a scene says out loud ('' for a silent scene). */
export const sceneSpeech = (scene: StoryScene): string => scene.say ?? scene.caption;
const spokenScene = (scene: StoryScene) => sceneSpeech(scene).trim().length > 0;

/**
 * The whole script, read in one take: one short sentence per spoken scene, in order, ending on the
 * call to action. Full stops between the scenes give her a breath there, which is where the scenes cut.
 */
export function storyVoiceText(plan: StoryPlan): string {
  return plan.scenes
    .filter(spokenScene)
    .map((scene) => {
      const line = sceneSpeech(scene).trim().replace(/[.،!]+$/u, '');
      return /[؟?]$/u.test(line) ? line : `${line}.`;
    })
    .join(' ');
}

/**
 * Each scene cut on one of her breaths, in order, as close as possible to where its words should
 * end (dynamic programming over breaths); a cut with no breath within 1.6 s keeps its estimate.
 * Scenes stay at least 0.8 s long.
 */
export function cutsOnBreaths(estimates: number[], breaths: number[]): number[] {
  const MISS = 1.6;
  const m = estimates.length;
  const k = breaths.length;
  // best[i][j]: cost of the first i cuts using only the first j breaths; how[i][j] remembers the choice.
  const best = Array.from({ length: m + 1 }, () => new Array<number>(k + 1).fill(Infinity));
  const how = Array.from({ length: m + 1 }, () => new Array<'skip' | 'take' | 'miss'>(k + 1).fill('miss'));
  for (let j = 0; j <= k; j += 1) best[0][j] = 0;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 0; j <= k; j += 1) {
      let cost = best[i - 1][j] + MISS;
      let choice: 'skip' | 'take' | 'miss' = 'miss';
      if (j > 0 && best[i][j - 1] < cost) {
        cost = best[i][j - 1];
        choice = 'skip';
      }
      if (j > 0) {
        const distance = Math.abs(breaths[j - 1] - estimates[i - 1]);
        if (distance < MISS && best[i - 1][j - 1] + distance < cost) {
          cost = best[i - 1][j - 1] + distance;
          choice = 'take';
        }
      }
      best[i][j] = cost;
      how[i][j] = choice;
    }
  }
  const cuts = [...estimates];
  for (let i = m, j = k; i > 0; ) {
    const choice = how[i][j];
    if (choice === 'skip') j -= 1;
    else {
      if (choice === 'take') cuts[i - 1] = breaths[j - 1];
      i -= 1;
      if (choice === 'take') j -= 1;
    }
  }
  for (let i = 0; i < cuts.length; i += 1) cuts[i] = Math.max(cuts[i], (i ? cuts[i - 1] : 0) + 0.8);
  return cuts;
}

/** The voice is never sped up or slowed down: her pace is the pace of the reel. Kept for callers. */
export function voiceTempo(_plan: StoryPlan, _voiceSec: number): number {
  return 1;
}

/** Seconds the call to action stays after her last word. */
const CTA_HOLD = 1.3;

/** A silence put into her take: `sec` seconds at `at` seconds into the voice. */
export interface VoiceGap {
  at: number;
  sec: number;
}

/**
 * Scene lengths in whole frames, and the silences her take needs. With a voice-over the spoken scenes
 * follow her single take: each cut sits on the breath nearest to where that scene's words end (by
 * letters), so a picture changes between two sentences, never inside one; without breaths the letter
 * estimate stands. A silent scene (the price) keeps its own length and her take pauses there (a gap at
 * that breath). The last scene holds the call to action after her last word. A reel is never shorter
 * than 15 s, and is never cut short of her voice.
 */
export function storyTimeline(plan: StoryPlan, voiceSec = 0, lead = 0.35, pauses: number[] = []): { seconds: number[]; gaps: VoiceGap[] } {
  const frame = (s: number) => Math.round(s * STORY_FPS) / STORY_FPS;
  if (voiceSec <= 0) {
    let seconds = plan.scenes.map((scene) => scene.seconds);
    const total = seconds.reduce((a, b) => a + b, 0);
    const target = Math.min(STORY_MAX_SEC, Math.max(STORY_MIN_SEC, total));
    seconds = seconds.map((s) => (s * target) / total);
    return { seconds: seconds.map(frame), gaps: [] };
  }
  const spoken = plan.scenes.filter(spokenScene);
  const letters = spoken.map((scene) => Math.max(6, [...sceneSpeech(scene).replace(/[^\p{L}\p{N}]/gu, '')].length));
  const allLetters = letters.reduce((a, b) => a + b, 0);
  // Where each spoken scene's words end in her take (seconds into the voice), by letters.
  const estimates: number[] = [];
  let sum = 0;
  for (let i = 0; i < spoken.length - 1; i += 1) {
    sum += letters[i];
    estimates.push((voiceSec * sum) / allLetters);
  }
  const cuts = cutsOnBreaths(estimates, pauses.filter((p) => p > 0.6 && p < voiceSec - 0.6).sort((a, b) => a - b));
  const gaps: VoiceGap[] = [];
  const marks = [0];
  let shift = 0;
  let k = 0;
  for (const [i, scene] of plan.scenes.entries()) {
    if (!spokenScene(scene)) {
      // Her take pauses where the previous spoken scene ends.
      gaps.push({ at: k > 0 ? cuts[k - 1] : 0, sec: scene.seconds });
      shift += scene.seconds;
      marks.push(frame(marks[i] + scene.seconds));
      continue;
    }
    const last = k === spoken.length - 1;
    const end = last ? Math.max(STORY_MIN_SEC, lead + voiceSec + shift + CTA_HOLD) : lead + cuts[k] + shift;
    marks.push(frame(Math.max(end, marks[i] + 0.8)));
    k += 1;
  }
  return { seconds: plan.scenes.map((_, i) => frame(marks[i + 1] - marks[i])), gaps };
}

export function timeStory(plan: StoryPlan, voiceSec = 0, lead = 0.35, pauses: number[] = []): number[] {
  return storyTimeline(plan, voiceSec, lead, pauses).seconds;
}

// ---------------------------------------------------------------- the pictures

function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export interface CardSpec {
  shot: Shot;
  w: number;
  h: number;
  shape: 'arch' | 'round';
  zoom?: number;
  focus?: { x: number; y: number };
  rim: number;
  rimColor: string;
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

function maskDoc(width: number, height: number, outline: Path): string {
  return new AssDocument(width, height).shape(outline, { fill: '#FFFFFF' }).toString();
}

/** The photo cut into an arch (or a rounded card) with a gold rim, transparent around it. */
export async function renderCard(dir: string, name: string, spec: CardSpec): Promise<{ file: string; w: number; h: number }> {
  const w = even(spec.w);
  const h = even(spec.h);
  const r = spec.rim;
  const W = w + 2 * r;
  const H = h + 2 * r;
  const shape = (x: number, y: number, bw: number, bh: number, radius: number): Path =>
    spec.shape === 'arch' ? arch({ x, y, w: bw, h: bh }) : roundRect(x, y, bw, bh, radius);
  await fs.writeFile(path.join(dir, `${name}-in.ass`), maskDoc(w, h, shape(0, 0, w, h, 34)), 'utf8');
  await fs.writeFile(path.join(dir, `${name}-out.ass`), maskDoc(W, H, shape(0, 0, W, H, 34 + r)), 'utf8');
  const zoom = Math.max(1, spec.zoom ?? 1);
  const fx = spec.focus?.x ?? 0.5;
  const fy = spec.focus?.y ?? 0.3;
  const file = `${name}.png`;
  await runFfmpeg(
    [
      '-f', 'lavfi', '-i', `color=c=0x${spec.rimColor.slice(1)}:s=${W}x${H}:d=1:r=1`,
      '-protocol_whitelist', 'file,pipe', '-i', spec.shot.path,
      '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:d=1:r=1`,
      '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=1:r=1`,
      '-filter_complex',
      [
        `[1:v]scale=${even(w * zoom)}:${even(h * zoom)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:(iw-ow)*${fx}:(ih-oh)*${fy},setsar=1,format=rgba[p]`,
        `[2:v]format=rgb24,ass=${name}-in.ass:fontsdir=fonts,format=gray[mi]`,
        '[p][mi]alphamerge[pa]',
        `[0:v]format=rgba[rim]`,
        `[rim][pa]overlay=${r}:${r}:format=auto,format=rgba[c]`,
        `[3:v]format=rgb24,ass=${name}-out.ass:fontsdir=fonts,format=gray[mo]`,
        '[c][mo]alphamerge,format=rgba[o]',
      ].join(';'),
      '-map', '[o]', '-frames:v', '1', '-update', '1', file,
    ],
    { cwd: dir, timeoutMs: 30_000 }
  );
  return { file, w: W, h: H };
}

/** Velvet with large soft lights, bigger than the frame so it can drift. */
async function renderBackdrop(dir: string, p: BrandPalette): Promise<string> {
  const BW = 1240;
  const BH = 2140;
  const doc = new AssDocument(BW, BH);
  const soft = (x: number, y: number, r: number, color: string, opacity: number) =>
    doc.shape(ellipse(x, y, r, r * 1.1), { fill: color, opacity, blur: r * 0.5 });
  soft(220, 380, 520, p.plum, 0.85);
  soft(1060, 1500, 560, p.plum, 0.7);
  soft(980, 300, 260, p.gold, 0.22);
  soft(240, 1800, 300, p.gold, 0.16);
  soft(620, 1100, 380, mix(p.plum, p.goldSoft, 0.2), 0.25);
  const file = 'backdrop.png';
  await fs.writeFile(path.join(dir, 'backdrop.ass'), doc.toString(), 'utf8');
  await runFfmpeg(
    [
      '-f', 'lavfi', '-i', `color=c=0x${p.velvet.slice(1)}:s=${BW}x${BH}:d=1:r=1`,
      '-vf', 'format=rgb24,ass=backdrop.ass:fontsdir=fonts,noise=alls=4:allf=u,format=rgb24',
      '-frames:v', '1', '-update', '1', file,
    ],
    { cwd: dir, timeoutMs: 30_000 }
  );
  return file;
}

// ---------------------------------------------------------------- the timeline

/** A still that moves: a photo card or the crown. */
export interface Layer {
  file: string;
  w: number;
  h: number;
  cx: number;
  cy: number;
  start: number;
  end: number;
  enter: 'pop' | 'rise' | 'fade';
  /** Scale at the end of the layer (slow push in). */
  zoomTo?: number;
  /** Slow vertical drift in px over the layer. */
  drift?: number;
}

interface Build {
  under: AssDocument;
  over: AssDocument;
  layers: Layer[];
  total: number;
}

const HEAD_TOP = 360;

/** The big two-line headline with its gold word; returns the y below it. */
function headline(doc: AssDocument, text: string, p: BrandPalette, display: string, start: number, end: number, top = HEAD_TOP, maxEm = 112): number {
  const fitted = fitText(text, { maxWidth: 940, maxHeight: maxEm * 1.3 * 2, maxLines: 2, maxEm, minEm: 58, weight: display as never, leading: 1.3 });
  const gold = highlightWord(text);
  fitted.lines.forEach((line, i) => {
    const word = gold && line.split(' ').includes(gold) ? gold : undefined;
    animText(
      doc,
      { text: withHighlight(line, word, p.paper, p.goldSoft), x: 540, y: top + fitted.leadingPx * (i + 0.5), em: fitted.emPx, weight: fitted.weight, color: p.paper, rich: true },
      { start, end, enter: 'pop', delay: 0.08 + i * 0.12, fadeOut: 0.22 }
    );
  });
  return top + fitted.heightPx;
}

function brandMark(b: Build, kit: BrandKit, p: BrandPalette, start: number, end: number): void {
  const logo = kit.assets?.logo.onDark;
  if (logo) b.layers.push({ file: logo, w: 92, h: Math.round(92 / (kit.assets?.logo.aspect ?? 1)), cx: 540, cy: 146, start, end, enter: 'fade' });
  const name = fitText(cleanDisplayText(kit.assets?.nameAr ?? kit.name, 40), { maxWidth: 520, maxHeight: 60, maxLines: 1, maxEm: 44, minEm: 26, weight: kit.assets?.faces.script ?? 'bold', leading: 1.15 });
  animText(b.over, { text: name.lines[0] ?? '', x: 540, y: 222, em: name.emPx, weight: name.weight, color: p.goldSoft }, { start, end, enter: 'fade', fadeOut: 0.3 });
}

/** Everything but the pixels: the moving layers and both ASS documents. Pure, for tests. */
export async function buildStory(
  input: StoryReelInput,
  plan: StoryPlan,
  seconds: number[],
  card: (name: string, spec: CardSpec) => Promise<{ file: string; w: number; h: number }>
): Promise<Build> {
  const p = fashionPalette(input.kit);
  const display = input.kit.assets?.faces.display ?? 'bold';
  const script = input.kit.assets?.faces.script ?? 'bold';
  const raised = mix(p.velvet, p.plum, 0.55);
  const total = seconds.reduce((a, b) => a + b, 0);
  const b: Build = { under: new AssDocument(STORY_W, STORY_H), over: new AssDocument(STORY_W, STORY_H), layers: [], total };
  const caption = { y: 1650, em: 44, text: p.paper, box: p.goldSoft, boxText: p.velvet, bar: p.velvet, barOpacity: 0.82, maxWidth: 980 };
  const name = displayName(input.product);

  let t = 0;
  for (const [index, scene] of plan.scenes.entries()) {
    const start = t;
    const end = t + seconds[index];
    t = end;
    const span = { start, end };
    // The last scene holds the call to action after her last word: the words follow her, not the hold.
    const spokenEnd = scene.kind === 'cta' && seconds.length > 1 ? Math.max(start + 1.2, end - CTA_HOLD) : end - 0.05;
    if (scene.caption.trim()) karaokeCaptions(b.over, scene.caption, { start: start + 0.1, end: spokenEnd }, caption);
    const light = (x: number, y: number, r: number, color: string, opacity: number) =>
      glow(b.under, x, y, r, r * 1.15, color, opacity, { ...span, drift: { dx: 0, dy: -40 } });

    if (scene.kind === 'hook' || scene.kind === 'desire') {
      brandMark(b, input.kit, p, start, end);
      if (scene.kind === 'hook') {
        animPill(b.over, { text: plan.tag, x: 540, y: 300, em: 30, weight: 'medium', fill: raised, color: p.goldSoft, outline: p.goldSoft, dot: p.goldSoft, maxWidth: 760 }, { ...span, enter: 'rise' });
      }
      const below = headline(b.over, scene.headline ?? '', p, display, start, end);
      const cardTop = Math.max(below + 50, 640);
      const cardH = 1500 - cardTop;
      const shot = scene.shots[0];
      if (shot) {
        const hook = scene.kind === 'hook';
        const spec: CardSpec = hook
          ? { shot, w: cardH * 0.74, h: cardH, shape: 'arch', rim: 7, rimColor: p.goldSoft, focus: { x: 0.5, y: 0.3 } }
          : { shot, w: cardH * 0.74, h: cardH, shape: 'round', rim: 7, rimColor: p.goldSoft, zoom: 1.75, focus: { x: 0.5, y: 0.24 } };
        const made = await card(`${scene.kind}-${index}`, spec);
        light(540, cardTop + cardH / 2, 430, p.gold, 0.4);
        b.layers.push({ ...made, cx: 540, cy: cardTop + cardH / 2 + 7, start, end, enter: hook ? 'pop' : 'fade', zoomTo: 1.05 });
        if (!hook) {
          // Floating badges at the card's edges.
          const spots: Array<[number, number, number]> = [[205, cardTop + cardH * 0.22, -4], [880, cardTop + cardH * 0.5, 3], [215, cardTop + cardH * 0.8, 2]];
          plan.chips.slice(0, 3).forEach((chip, i) => {
            const [x, y, rot] = spots[i];
            animPill(b.over, { text: chip, x, y, em: 34, fill: raised, color: p.paper, outline: p.goldSoft, dot: p.goldSoft, rotate: rot, shine: p.gold }, { ...span, enter: 'pop', delay: 0.35 + i * 0.22, drift: { dx: 0, dy: i % 2 ? 14 : -14 } });
          });
        }
      }
      continue;
    }

    if (scene.kind === 'reveal') {
      light(540, 860, 520, p.gold, 0.55);
      const logo = input.kit.assets?.logo.onDark;
      const crownW = 300;
      const crownH = Math.round(crownW / (input.kit.assets?.logo.aspect ?? 1));
      if (logo) b.layers.push({ file: logo, w: crownW, h: crownH, cx: 540, cy: 690, start, end, enter: 'pop', zoomTo: 1.06 });
      const brand = fitText(cleanDisplayText(input.kit.assets?.nameAr ?? input.kit.name, 40), { maxWidth: 900, maxHeight: 190, maxLines: 1, maxEm: 150, minEm: 60, weight: script, leading: 1.15 });
      animText(b.over, { text: brand.lines[0] ?? '', x: 540, y: 940, em: brand.emPx, weight: brand.weight, color: p.goldSoft }, { ...span, enter: 'pop', delay: 0.25 });
      if (input.kit.assets?.tagline) {
        animText(b.over, { text: input.kit.assets.tagline, x: 540, y: 1075, em: 44, weight: 'medium', color: p.paper, opacity: 0.85 }, { ...span, enter: 'rise', delay: 0.45 });
      }
      animPill(b.over, { text: name, x: 540, y: 1250, em: 46, weight: display, fill: p.goldSoft, color: p.velvet, height: 104, maxWidth: 940, shine: p.gold }, { ...span, enter: 'pop', delay: 0.7 });
      continue;
    }

    if (scene.kind === 'colours') {
      brandMark(b, input.kit, p, start, end);
      headline(b.over, scene.headline ?? '', p, display, start, end, HEAD_TOP, 104);
      const cardTop = 600;
      const cardH = 820;
      const per = (end - start) / scene.shots.length;
      light(540, cardTop + cardH / 2, 420, p.gold, 0.38);
      for (const [i, shot] of scene.shots.entries()) {
        const made = await card(`colour-${index}-${i}`, { shot, w: cardH * 0.74, h: cardH, shape: 'arch', rim: 7, rimColor: p.goldSoft, focus: { x: 0.5, y: 0.28 } });
        const s = start + per * i;
        b.layers.push({ ...made, cx: 540, cy: cardTop + cardH / 2 + 7, start: s, end: i === scene.shots.length - 1 ? end : s + per + 0.25, enter: i === 0 ? 'pop' : 'fade', zoomTo: 1.04 });
        if (shot.colour) {
          const chipSpan = { start: s, end: s + per };
          animPill(b.over, { text: shot.colour, x: 540, y: cardTop + cardH + 62, em: 36, fill: raised, color: p.paper, outline: p.goldSoft, dot: shot.hex ?? p.goldSoft }, { ...chipSpan, enter: 'pop', delay: 0.1, fadeOut: 0.12 });
        }
      }
      // A row of swatches: the current one ringed.
      const dots = scene.shots.filter((s) => s.hex);
      dots.forEach((shot, i) => {
        const x = 540 + (dots.length - 1) * 34 - i * 68;
        const y = 1555;
        animShape(b.over, { path: ellipse(0, 0, 20), x, y, fill: shot.hex!, opacity: 1 }, { ...span, enter: 'pop', delay: 0.2 + i * 0.08 });
        const s = start + per * scene.shots.indexOf(shot);
        animShape(b.over, { path: ring(27, 3), x, y, fill: p.goldSoft }, { start: s, end: s + per, enter: 'fade', fadeOut: 0.1 });
      });
      continue;
    }

    if (scene.kind === 'detail') {
      brandMark(b, input.kit, p, start, end);
      animPill(b.over, { text: 'الخامة', x: 540, y: 300, em: 30, weight: 'medium', fill: raised, color: p.goldSoft, outline: p.goldSoft, dot: p.goldSoft }, { ...span, enter: 'rise' });
      headline(b.over, scene.headline ?? '', p, display, start, end, HEAD_TOP, 100);
      const [front, back] = scene.shots;
      light(540, 1050, 420, p.gold, 0.35);
      if (front) {
        const made = await card(`detail-${index}`, { shot: front, w: back ? 560 : 640, h: back ? 760 : 860, shape: 'round', rim: 7, rimColor: p.goldSoft, zoom: 1.7, focus: { x: 0.5, y: 0.26 } });
        b.layers.push({ ...made, cx: back ? 640 : 540, cy: 1060, start, end, enter: 'pop', zoomTo: 1.07 });
      }
      if (back) {
        const made = await card(`back-${index}`, { shot: back, w: 300, h: 420, shape: 'arch', rim: 6, rimColor: p.goldSoft, focus: { x: 0.5, y: 0.3 } });
        b.layers.push({ ...made, cx: 270, cy: 1290, start: start + 0.5, end, enter: 'rise', drift: -18 });
        animPill(b.over, { text: 'من الضهر', x: 270, y: 1535, em: 30, fill: raised, color: p.paper, outline: p.goldSoft }, { ...span, enter: 'pop', delay: 0.8 });
      }
      continue;
    }

    if (scene.kind === 'price') {
      light(540, 900, 480, p.gold, 0.5);
      brandMark(b, input.kit, p, start, end);
      animPill(b.over, { text: name, x: 540, y: 330, em: 34, weight: display, fill: raised, color: p.goldSoft, outline: p.goldSoft, maxWidth: 900 }, { ...span, enter: 'rise' });
      const price = Math.round(input.product.priceEgp ?? 0);
      // Only the real price ever shows (a count-up flashed wrong prices on paused frames): it pops in and holds.
      const anim: TextAnim = { start: start + 0.2, end, enter: 'pop', fadeOut: 0.25 };
      animText(b.over, { text: String(price), x: 540, y: 820, em: 330, weight: 'bold', color: p.goldSoft, opacity: 0.55, blur: 26 }, { ...anim, layer: 1 });
      animText(b.over, { text: String(price), x: 540, y: 820, em: 330, weight: 'bold', color: p.goldSoft }, anim);
      animText(b.over, { text: 'جنيه', x: 540, y: 1060, em: 92, weight: 'bold', color: p.paper }, { ...span, enter: 'rise', delay: 0.4 });
      const promises = promiseList(input.promises).filter((item) => item.icon !== 'quality');
      promises.forEach((item, i) => {
        animPill(b.over, { text: item.text, x: 540, y: 1250 + i * 120, em: 40, fill: raised, color: p.paper, outline: p.goldSoft, dot: p.goldSoft, height: 92 }, { ...span, enter: 'pop', delay: 0.7 + i * 0.18 });
      });
      continue;
    }

    // cta
    light(540, 1000, 540, p.gold, 0.5);
    const logo = input.kit.assets?.logo.onDark;
    const crownW = 220;
    if (logo) b.layers.push({ file: logo, w: crownW, h: Math.round(crownW / (input.kit.assets?.logo.aspect ?? 1)), cx: 540, cy: 560, start, end, enter: 'pop' });
    const brand = fitText(cleanDisplayText(input.kit.assets?.nameAr ?? input.kit.name, 40), { maxWidth: 860, maxHeight: 150, maxLines: 1, maxEm: 120, minEm: 50, weight: script, leading: 1.15 });
    animText(b.over, { text: brand.lines[0] ?? '', x: 540, y: 770, em: brand.emPx, weight: brand.weight, color: p.goldSoft }, { ...span, enter: 'pop', delay: 0.15, fadeOut: 0 });
    animText(b.over, { text: name, x: 540, y: 900, em: 52, weight: display, color: p.paper }, { ...span, enter: 'rise', delay: 0.3, fadeOut: 0 });
    animPill(b.over, { text: whatsappCta(input.cta, input.kit.assets?.cta), x: 540, y: 1090, em: 62, fill: p.goldSoft, color: p.velvet, height: 150, maxWidth: 900, shine: p.gold }, { ...span, enter: 'pop', delay: 0.5, fadeOut: 0, pulse: 1.1 });
    const promises = promiseList(input.promises).filter((item) => item.icon !== 'quality').map((item) => item.text);
    if (promises.length) {
      animText(b.over, { text: promises.join('  ·  '), x: 540, y: 1250, em: 36, weight: 'medium', color: p.paper, opacity: 0.85 }, { ...span, enter: 'rise', delay: 0.7, fadeOut: 0 });
    }
  }
  return b;
}

/** A ring of `width` px around radius r, centred on 0,0. */
function ring(r: number, width: number): Path {
  return arcBand(0, 0, r - width / 2, width, 0, 360);
}

/** Zoom of a layer at its own frame `in`: pops from 86% with a soft landing, then pushes in. */
function zoomExpr(layer: Layer): string {
  const frames = Math.max(1, Math.round((layer.end - layer.start) * STORY_FPS));
  const to = layer.zoomTo ?? 1;
  const push = `${(to - 1).toFixed(4)}*clip((in-14)/${Math.max(1, frames - 14)},0,1)`;
  if (layer.enter === 'pop') return `(0.86+0.14*(1-pow(1-clip(in/14,0,1),3))+${push})`;
  return `(1+${push})`;
}

/**
 * Her take as mono 48 kHz, labelled [vg], with a silence of each gap's length put in at its place
 * (cut on a breath, so no word is split). Without gaps it is the take as recorded.
 */
export function voiceChain(input: number, gaps: VoiceGap[] = []): string[] {
  const base = `[${input}:a]aresample=48000,aformat=channel_layouts=mono`;
  const used = gaps.filter((g) => g.sec > 0).sort((a, b) => a.at - b.at);
  if (!used.length) return [`${base}[vg]`];
  const parts = used.length + 1;
  const chains = [`${base},asplit=${parts}${Array.from({ length: parts }, (_, i) => `[vs${i}]`).join('')}`];
  for (let i = 0; i < parts; i += 1) {
    const from = i === 0 ? 0 : used[i - 1].at;
    const to = i < used.length ? used[i].at : undefined;
    const trim = `atrim=start=${from.toFixed(3)}${to === undefined ? '' : `:end=${to.toFixed(3)}`},asetpts=PTS-STARTPTS`;
    const pause = i === 0 ? '' : `,adelay=delays=${Math.round(used[i - 1].sec * 1000)}:all=1`;
    chains.push(`[vs${i}]${trim}${pause}[vp${i}]`);
  }
  chains.push(`${Array.from({ length: parts }, (_, i) => `[vp${i}]`).join('')}concat=n=${parts}:v=0:a=1[vg]`);
  return chains;
}

/** The FFmpeg arguments: drifting backdrop, lights, cards and crown, words, audio. */
export function storyFfmpegArgs(params: {
  backdrop: string;
  layers: Layer[];
  total: number;
  output: string;
  /** Optional music bed WAV; omitted when the brand forbids music (noMusic). */
  bed?: string;
  voice?: string;
  voiceDelay?: number;
  /** Speeds the voice up (atempo, pitch kept), 1 = as spoken. */
  voiceTempo?: number;
  /** Silences put into her take (the price beat), in seconds of the voice as recorded. */
  voiceGaps?: VoiceGap[];
}): string[] {
  const { total } = params;
  const frames = Math.round(total * STORY_FPS);
  const inputs: string[] = ['-protocol_whitelist', 'file,pipe', '-i', params.backdrop];
  const chains: string[] = [
    `[0:v]format=yuv420p,loop=loop=${frames}:size=1:start=0,setpts=N/${STORY_FPS}/TB,trim=end_frame=${frames},` +
      `crop=${STORY_W}:${STORY_H}:x='80+70*sin(2*PI*t/11)':y='110+95*sin(2*PI*t/13)',` +
      `ass=under.ass:fontsdir=fonts:shaping=complex[bg]`,
  ];
  let last = 'bg';
  params.layers.forEach((layer, i) => {
    const index = i + 1;
    inputs.push('-protocol_whitelist', 'file,pipe', '-i', layer.file);
    const w = even(layer.w);
    const h = even(layer.h);
    // Room around the card for the zoom.
    const PW = even(w * 1.18);
    const PH = even(h * 1.18);
    const count = Math.max(1, Math.round((layer.end - layer.start) * STORY_FPS));
    const z = zoomExpr(layer);
    const cx = PW / 2;
    const cy = PH / 2;
    const X = (sign: '-' | '+') => `'${cx}${sign}${(w / 2).toFixed(1)}*${z}'`;
    const Y = (sign: '-' | '+') => `'${cy}${sign}${(h / 2).toFixed(1)}*${z}'`;
    const fadeIn = layer.enter === 'pop' ? 0.25 : 0.4;
    chains.push(
      `[${index}:v]scale=${w}:${h}:flags=lanczos,format=yuva444p,pad=${PW}:${PH}:(ow-iw)/2:(oh-ih)/2:color=black@0,` +
        `loop=loop=${count - 1}:size=1:start=0,setpts=N/${STORY_FPS}/TB+${layer.start.toFixed(4)}/TB,` +
        `perspective=x0=${X('-')}:y0=${Y('-')}:x1=${X('+')}:y1=${Y('-')}:x2=${X('-')}:y2=${Y('+')}:x3=${X('+')}:y3=${Y('+')}:sense=destination:eval=frame,` +
        `fade=t=in:st=${layer.start.toFixed(3)}:d=${fadeIn}:alpha=1,fade=t=out:st=${Math.max(layer.start, layer.end - 0.3).toFixed(3)}:d=0.3:alpha=1[l${i}]`
    );
    const rise = layer.enter === 'rise' ? `+130*pow(1-clip((t-${layer.start.toFixed(3)})/0.6,0,1),3)` : '';
    const drift = layer.drift ? `+${layer.drift}*clip((t-${layer.start.toFixed(3)})/${(layer.end - layer.start).toFixed(3)},0,1)` : '';
    chains.push(
      `[${last}][l${i}]overlay=x=${Math.round(layer.cx - PW / 2)}:y='${Math.round(layer.cy - PH / 2)}${rise}${drift}':eval=frame:eof_action=pass:format=auto[v${i}]`
    );
    last = `v${i}`;
  });
  chains.push(`[${last}]format=yuv420p,ass=over.ass:fontsdir=fonts:shaping=complex,format=yuv420p[v]`);

  let next = params.layers.length + 1;
  if (params.bed) {
    inputs.push('-i', params.bed);
    const bed = next;
    next += 1;
    if (params.voice) {
      inputs.push('-i', params.voice);
      const delay = Math.round((params.voiceDelay ?? 0.35) * 1000);
      chains.push(
        `[${bed}:a]aresample=48000,volume=0.32[bed]`,
        ...voiceChain(next, params.voiceGaps),
        `[vg]${params.voiceTempo && params.voiceTempo > 1.01 ? `atempo=${params.voiceTempo.toFixed(3)},` : ''}pan=stereo|c0=0.7071*c0|c1=0.7071*c0,adelay=${delay}|${delay},volume=1.0[voice]`,
        `[bed][voice]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:level=false,afade=t=out:st=${Math.max(0, total - 0.7).toFixed(3)}:d=0.7[a]`
      );
    } else {
      chains.push(`[${bed}:a]aresample=48000,afade=t=out:st=${Math.max(0, total - 0.7).toFixed(3)}:d=0.7[a]`);
    }
  } else if (params.voice) {
    // Voice-only reel (zero music): pad with clean silence to the full reel length.
    inputs.push('-i', params.voice);
    const delay = Math.round((params.voiceDelay ?? 0.35) * 1000);
    chains.push(
      ...voiceChain(next, params.voiceGaps),
      `[vg]${params.voiceTempo && params.voiceTempo > 1.01 ? `atempo=${params.voiceTempo.toFixed(3)},` : ''}pan=stereo|c0=0.7071*c0|c1=0.7071*c0,adelay=${delay}|${delay},apad=whole_dur=${total.toFixed(3)},alimiter=limit=0.89:level=false,afade=t=out:st=${Math.max(0, total - 0.4).toFixed(3)}:d=0.4[a]`
    );
  } else {
    // Silent stereo track when neither music nor voice is used (valid AAC for social platforms).
    inputs.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${total.toFixed(3)}`);
    chains.push(`[${next}:a]aresample=48000[a]`);
  }
  return [
    ...inputs,
    '-filter_complex', chains.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '10M', '-bufsize', '20M',
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(STORY_FPS), '-g', String(STORY_FPS * 2),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-threads', '2',
    '-c:a', 'aac', '-b:a', '128k',
    '-t', (total - 0.5 / STORY_FPS).toFixed(3), '-movflags', '+faststart',
    params.output,
  ];
}

/** Renders the reel into `dir` (a render directory with the fonts) and writes `output`. */
export async function renderStoryReel(
  dir: string,
  input: StoryReelInput,
  plan: StoryPlan,
  seconds: number[],
  output: string,
  audio: { bed?: string; voice?: string; voiceDelay?: number; voiceTempo?: number; voiceGaps?: VoiceGap[] },
  timeoutMs: number
): Promise<string[]> {
  const p = fashionPalette(input.kit);
  const backdrop = await renderBackdrop(dir, p);
  const build = await buildStory(input, plan, seconds, (name, spec) => renderCard(dir, name, spec));
  await fs.writeFile(path.join(dir, 'under.ass'), build.under.toString(), 'utf8');
  await fs.writeFile(path.join(dir, 'over.ass'), build.over.toString(), 'utf8');
  const args = storyFfmpegArgs({ backdrop, layers: build.layers, total: build.total, output, ...audio });
  await runFfmpeg(args, { cwd: dir, timeoutMs });
  return args;
}

