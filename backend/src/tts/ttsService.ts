import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describeError, UnusableOutputError } from '../ai/errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from '../ai/geminiClient.js';
import { config } from '../config/env.js';
import { checkFfmpegAvailable, runFfmpeg } from '../media/ffmpeg.js';
import { mediaPath, sanitizeSlug, uniqueBaseName } from '../media/mediaFiles.js';
import { publishMedia } from '../media/mediaStorage.js';
import { wavSeconds } from '../media/musicBed.js';
import type { SpeechRequest, SpeechResponse } from '../types/index.js';

export const TTS_VOICE = 'Aoede';
const MAX_CHARACTERS = 3000;
/**
 * Free-tier TTS models after the configured one, best first. A reel is spoken whole by one of them:
 * when one fails, the next one speaks the entire script again with the same voice.
 */
export const FALLBACK_TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-lite-tts'] as const;

/** Strips markdown, URLs, hashtags, and stray Latin words so reels speak pure Egyptian Arabic. */
export function cleanArabicSpeech(text: string): string {
  return String(text ?? '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/#[\p{L}\p{N}_]+/gu, '')
    .replace(/[*_~`]/g, '')
    .replace(/[A-Za-z]{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 16-bit PCM (mono unless said otherwise, channels interleaved) in a WAV container. */
export function pcmToWav(pcm: Buffer, sampleRate: number, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2 * channels, 28);
  header.writeUInt16LE(2 * channels, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesize(text: string, model: string, voice = TTS_VOICE, timeoutMs = 120_000, style?: string): Promise<{ wav: Buffer; model: string }> {
  const response = await geminiClient().models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: style ? `${style}\n\n${text}` : text }] }],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });
  const audio = response.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
  if (!audio?.data) throw new UnusableOutputError('the model returned no audio');
  const bytes = Buffer.from(audio.data, 'base64');
  // Newer models answer with a finished WAV, older ones with bare PCM.
  const isWav = bytes.subarray(0, 4).toString('latin1') === 'RIFF';
  const rate = Number(audio.mimeType?.match(/rate=(\d+)/)?.[1]) || 24_000;
  return { wav: isWav ? bytes : pcmToWav(bytes, rate), model: response.modelVersion || model };
}

/** Arabic voice note. WhatsApp shows a file as a voice note only when it is OGG/Opus. */
export async function generateSpeech(req: SpeechRequest): Promise<SpeechResponse> {
  const model = currentGeminiModel(config.geminiTtsModel);
  const silent = (notes: string): SpeechResponse => ({
    mode: 'demo', filePath: '', publicUrl: '', mimeType: '', model, notes,
  });

  const text = String(req.text ?? '').replace(/[*_~`]/g, '').trim().slice(0, MAX_CHARACTERS);
  if (!text) return silent('No audio was generated: the text is empty.');
  if (!geminiEnabled()) {
    return silent(
      config.aiDemoMode
        ? 'No audio was generated: AI demo mode is on (AI_DEMO_MODE).'
        : 'No audio was generated: GEMINI_API_KEY is not set.'
    );
  }

  try {
    const speech = await synthesize(text, model);
    await fs.mkdir(config.mediaOutputDir, { recursive: true });
    const base = `${uniqueBaseName(sanitizeSlug(req.projectSlug, 'voice'))}-voice`;
    const wavPath = mediaPath(`${base}.wav`);
    await fs.writeFile(wavPath, speech.wav);

    let filePath = wavPath;
    let mimeType = 'audio/wav';
    if (checkFfmpegAvailable()) {
      const oggPath = mediaPath(`${base}.ogg`);
      try {
        await runFfmpeg([
          '-i', wavPath, '-ac', '1', '-ar', '48000',
          '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', oggPath,
        ]);
        filePath = oggPath;
        mimeType = 'audio/ogg';
      } catch (error) {
        console.error(`[tts] OGG conversion failed, keeping the WAV: ${describeError(error)}`);
      }
    }
    const { publicUrl } = await publishMedia(filePath);
    return {
      mode: 'live',
      filePath,
      publicUrl,
      mimeType,
      model: speech.model,
      notes:
        mimeType === 'audio/ogg'
          ? `Voice "${TTS_VOICE}", OGG/Opus, ready for a WhatsApp voice note.`
          : `Voice "${TTS_VOICE}", WAV only: WhatsApp will show it as a file, not as a voice note.`,
    };
  } catch (error) {
    const reason = describeError(error);
    console.error(`[tts] Speech generation failed: ${reason}`);
    return silent(`No audio was generated: ${reason}.`);
  }
}

/**
 * The reel voice when the brand names none: Gemini's "warm" female voice. A brand fixes its own in
 * brand.json ("voice"), so every reel of the brand sounds like the same woman.
 */
export const REEL_VOICE = 'Sulafat';

/**
 * How the script is read. Gemini TTS takes a plain-language direction before the text and does not
 * speak it (checked 2026-12-12 on gemini-3.1-flash-tts-preview and gemini-2.5-flash-preview-tts by
 * transcribing the audio back: only the script was spoken; the read was rated far more natural than
 * the bare text, and flowed without the long stops between sentences).
 */
export const REEL_STYLE =
  'Read the following Egyptian Arabic ad script aloud as one continuous, polished commercial voiceover by a warm, friendly young Egyptian woman: ' +
  'natural conversational pace, smiling tone, clear and confident, no pauses longer than a breath. Only speak the script itself.';

const voiceBudget = { day: '', used: 0, pausedUntil: 0 };
const VOICE_PAUSE_MS = 6 * 60 * 60_000;

function voiceAllowed(): boolean {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  if (voiceBudget.day !== day) Object.assign(voiceBudget, { day, used: 0 });
  const limit = Number(process.env.REEL_VOICE_PER_DAY ?? 30);
  return Date.now() >= voiceBudget.pausedUntil && voiceBudget.used < (Number.isFinite(limit) ? limit : 30);
}

/** Letters a woman reads per second in a calm ad, at most: a shorter take was cut off. */
const MAX_LETTERS_PER_SEC = 24;
/** At least: a much longer take also read the style direction aloud, or rambled. */
const MIN_LETTERS_PER_SEC = 6;

/**
 * True when the take's length fits the script: not cut off part way (too short), and not longer than
 * the script can take (the model also spoke the English style direction, or repeated itself).
 */
export function holdsWholeScript(text: string, seconds: number): boolean {
  const letters = [...text.replace(/[^\p{L}\p{N}]/gu, '')].length;
  return seconds > 0.5 && seconds >= letters / MAX_LETTERS_PER_SEC && seconds <= letters / MIN_LETTERS_PER_SEC + 3;
}

export interface ReelVoice {
  wav: Buffer;
  model: string;
  voice: string;
  /** Seconds of the polished take. */
  seconds: number;
  /** Middles of her breaths (pauses of 0.12 s or more), in seconds: where scenes may cut. */
  pauses: number[];
}

/**
 * The whole reel script spoken in ONE take by ONE voice, as a WAV. Never stitched from pieces: when a
 * model fails (quota, timeout, a cut-off take), the next free model speaks the entire script again
 * with the same voice. Undefined when no model could: the reel then has no voice at all, never half.
 * The take is trimmed, loudness-normalised (-16 LUFS, -1.5 dBTP) and faded in and out.
 */
export async function reelVoiceover(text: string, options: { voice?: string; timeoutMs?: number } = {}): Promise<ReelVoice | undefined> {
  const line = cleanArabicSpeech(text).slice(0, 600);
  if (!line || !geminiEnabled()) return undefined;
  if (!voiceAllowed()) {
    console.warn('[tts] Free-tier voice budget used up for now: skipping voiceover.');
    return undefined;
  }
  voiceBudget.used += 1;
  const voice = options.voice?.trim() || REEL_VOICE;
  const primary = currentGeminiModel(config.geminiTtsModel);
  const models = [...new Set([primary, ...FALLBACK_TTS_MODELS])];
  let allQuota = true;
  let lastReason = '';
  for (const model of models) {
    try {
      const take = await synthesize(line, model, voice, options.timeoutMs ?? 100_000, REEL_STYLE);
      const raw = wavSeconds(take.wav);
      if (!holdsWholeScript(line, raw)) throw new UnusableOutputError(`the take is ${raw.toFixed(1)} s, which does not fit the script (cut off, or more than the script was spoken)`);
      const polished = await polishVoice(take.wav).catch((error) => {
        console.warn(`[tts] Could not polish the voice-over, using it as spoken: ${describeError(error)}`);
        return { wav: take.wav, pauses: [] as number[] };
      });
      return { wav: polished.wav, model: take.model, voice, seconds: wavSeconds(polished.wav), pauses: polished.pauses };
    } catch (error) {
      const reason = describeError(error);
      lastReason = reason;
      const isQuota = /429|quota|exhausted|rate/i.test(`${reason} ${(error as Error)?.message ?? ''}`);
      if (!isQuota) allQuota = false;
      console.warn(`[tts] Reel voice-over failed on ${model} (the next model reads the whole script again): ${reason}`);
    }
  }
  if (allQuota && lastReason) voiceBudget.pausedUntil = Date.now() + VOICE_PAUSE_MS;
  console.error(`[tts] Reel voice-over failed on every model: ${lastReason}`);
  return undefined;
}

/** Silence of 0.12 s or more inside the take, as the middle of each pause. */
export function parsePauses(log: string): number[] {
  return parseSilences(log).map(([start, end]) => Number(((start + end) / 2).toFixed(3)));
}

/** silencedetect's [start, end] pairs, in seconds. */
export function parseSilences(log: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let start: number | undefined;
  for (const match of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const at = Number(match[2]);
    if (match[1] === 'start') start = at;
    else if (start !== undefined) {
      spans.push([start, at]);
      start = undefined;
    }
  }
  return spans;
}

/** Longest breath kept between two sentences: longer silences are shortened (in the silence, so no click). */
const MAX_BREATH_SEC = 0.32;

/** An aselect expression that drops the middle of every silence longer than MAX_BREATH_SEC. */
export function tightenExpression(silences: Array<[number, number]>): string | undefined {
  const keep = MAX_BREATH_SEC / 2;
  const cuts = silences.filter(([a, b]) => b - a > MAX_BREATH_SEC + 0.02).map(([a, b]) => `between(t,${(a + keep).toFixed(3)},${(b - keep).toFixed(3)})`);
  return cuts.length ? `not(${cuts.join('+')})` : undefined;
}

/**
 * Broadcast-clean voice: leading and trailing silence cut, breaths held to 0.32 s, two-pass loudnorm to -16 LUFS / -1.5 dBTP
 * (linear, so her dynamics stay), a short fade at both ends (no click), 48 kHz mono.
 */
export async function polishVoice(wav: Buffer): Promise<{ wav: Buffer; pauses: number[] }> {
  if (!checkFfmpegAvailable()) return { wav, pauses: [] };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'reel-voice-'));
  try {
    const raw = path.join(dir, 'raw.wav');
    const trimmed = path.join(dir, 'trimmed.wav');
    const out = path.join(dir, 'voice.wav');
    await fs.writeFile(raw, wav);
    const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.04';
    await runFfmpeg(['-i', raw, '-af', `aresample=48000,${trim},areverse,${trim},areverse`, '-ac', '1', '-c:a', 'pcm_s16le', trimmed], { timeoutMs: 60_000 });
    // Breaths between sentences no longer than a breath: one flowing read, no dead air.
    const found = await runFfmpeg(['-i', trimmed, '-af', 'silencedetect=n=-45dB:d=0.3', '-f', 'null', '-'], { timeoutMs: 60_000, log: 'info' });
    const tighten = tightenExpression(parseSilences(found));
    const flowing = path.join(dir, 'flowing.wav');
    if (tighten) {
      await runFfmpeg(['-i', trimmed, '-af', `aselect='${tighten}',asetpts=N/SR/TB`, '-c:a', 'pcm_s16le', flowing], { timeoutMs: 60_000 });
    } else {
      await fs.copyFile(trimmed, flowing);
    }
    const measured = await runFfmpeg(['-i', flowing, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], { timeoutMs: 60_000, log: 'info' });
    const json = JSON.parse(measured.slice(measured.lastIndexOf('{'), measured.lastIndexOf('}') + 1)) as Record<string, string>;
    const seconds = wavSeconds(await fs.readFile(flowing));
    const loudnorm =
      `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${json.input_i}:measured_TP=${json.input_tp}:measured_LRA=${json.input_lra}` +
      `:measured_thresh=${json.input_thresh}:offset=${json.target_offset}:linear=true`;
    const log = await runFfmpeg(
      [
        '-i', flowing,
        '-af', `${loudnorm},aresample=48000,afade=t=in:d=0.02,afade=t=out:st=${Math.max(0, seconds - 0.08).toFixed(3)}:d=0.08,silencedetect=n=-40dB:d=0.12`,
        '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out,
      ],
      { timeoutMs: 60_000, log: 'info' }
    );
    return { wav: await fs.readFile(out), pauses: parsePauses(log) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
