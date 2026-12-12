import fs from 'node:fs/promises';
import { describeError, UnusableOutputError } from '../ai/errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from '../ai/geminiClient.js';
import { config } from '../config/env.js';
import { checkFfmpegAvailable, runFfmpeg } from '../media/ffmpeg.js';
import { mediaPath, sanitizeSlug, uniqueBaseName } from '../media/mediaFiles.js';
import { publishMedia } from '../media/mediaStorage.js';
import type { SpeechRequest, SpeechResponse } from '../types/index.js';

export const TTS_VOICE = 'Aoede';
const MAX_CHARACTERS = 3000;
const FALLBACK_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'] as const;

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

async function synthesize(text: string, model: string, voice = TTS_VOICE, timeoutMs = 120_000): Promise<{ wav: Buffer; model: string }> {
  const response = await geminiClient().models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text }] }],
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

/** Warm Egyptian Arabic female voice for reels (Gemini free-tier prebuilt female voice). */
export const REEL_VOICE = 'Aoede';

/**
 * Spoken line for a reel: a warm, fluent Egyptian Arabic woman's voice, as a WAV.
 * Sends pure Egyptian Arabic text (never an English instruction prefix, which TTS models
 * would otherwise read aloud). Falls back across free-tier Gemini TTS models on rate limits.
 */
const voiceBudget = { day: '', used: 0, pausedUntil: 0 };
const VOICE_PAUSE_MS = 6 * 60 * 60_000;

function voiceAllowed(): boolean {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  if (voiceBudget.day !== day) Object.assign(voiceBudget, { day, used: 0 });
  const limit = Number(process.env.REEL_VOICE_PER_DAY ?? 30);
  return Date.now() >= voiceBudget.pausedUntil && voiceBudget.used < (Number.isFinite(limit) ? limit : 30);
}

export async function reelVoiceover(text: string, timeoutMs = 45_000): Promise<{ wav: Buffer; model: string } | undefined> {
  const line = cleanArabicSpeech(text).slice(0, 600);
  if (!line || !geminiEnabled()) return undefined;
  if (!voiceAllowed()) {
    console.warn('[tts] Free-tier voice budget used up for now: skipping voiceover.');
    return undefined;
  }
  voiceBudget.used += 1;
  const primary = currentGeminiModel(config.geminiTtsModel);
  const models = [...new Set([primary, ...FALLBACK_TTS_MODELS])];
  let allQuota = true;
  let lastReason = '';
  for (const model of models) {
    try {
      // Bare Egyptian Arabic only: never prepend English stage directions.
      return await synthesize(line, model, REEL_VOICE, timeoutMs);
    } catch (error) {
      const reason = describeError(error);
      lastReason = reason;
      const isQuota = /429|quota|exhausted|rate/i.test(`${reason} ${(error as Error)?.message ?? ''}`);
      console.warn(`[tts] Reel voice-over failed on ${model}: ${reason}`);
      // Only a used-up quota moves on to the next free model; a slow or broken answer would only repeat.
      if (!isQuota) {
        allQuota = false;
        break;
      }
    }
  }
  if (allQuota && lastReason) voiceBudget.pausedUntil = Date.now() + VOICE_PAUSE_MS;
  console.error(`[tts] Reel voice-over failed, the reel goes out without a voice: ${lastReason}`);
  return undefined;
}
