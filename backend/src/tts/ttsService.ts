import fs from 'node:fs/promises';
import { describeError, UnusableOutputError } from '../ai/errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from '../ai/geminiClient.js';
import { config } from '../config/env.js';
import { checkFfmpegAvailable, runFfmpeg } from '../media/ffmpeg.js';
import { mediaPath, sanitizeSlug, uniqueBaseName } from '../media/mediaFiles.js';
import { publishMedia } from '../media/mediaStorage.js';
import type { SpeechRequest, SpeechResponse } from '../types/index.js';

export const TTS_VOICE = 'Kore';
const MAX_CHARACTERS = 3000;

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

/** Female voice of the reels (a Gemini prebuilt voice). */
export const REEL_VOICE = 'Kore';

/**
 * Spoken line for a reel: a warm Egyptian woman's voice, as a WAV. Undefined without a Gemini key
 * or when the model fails or is slow: the reel then plays its music bed alone.
 */
/**
 * The free Gemini tier allows few speech calls a day (owner has no billing): reels take at most
 * REEL_VOICE_PER_DAY voices (default 12) and none for 6 hours after the quota answered 429.
 * Without a voice the reel keeps its music bed and captions.
 */
const voiceBudget = { day: '', used: 0, pausedUntil: 0 };
const VOICE_PAUSE_MS = 6 * 60 * 60_000;

function voiceAllowed(): boolean {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  if (voiceBudget.day !== day) Object.assign(voiceBudget, { day, used: 0 });
  const limit = Number(process.env.REEL_VOICE_PER_DAY ?? 12);
  return Date.now() >= voiceBudget.pausedUntil && voiceBudget.used < (Number.isFinite(limit) ? limit : 12);
}

export async function reelVoiceover(text: string, timeoutMs = 45_000): Promise<{ wav: Buffer; model: string } | undefined> {
  const line = String(text ?? '').replace(/[*_~`#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!line || !geminiEnabled()) return undefined;
  if (!voiceAllowed()) {
    console.warn('[tts] Free-tier voice budget used up for now: the reel gets the music bed alone.');
    return undefined;
  }
  voiceBudget.used += 1;
  const model = currentGeminiModel(config.geminiTtsModel);
  try {
    // The instruction sets the delivery; the model speaks only the text after the colon.
    return await synthesize(
      `Say in a warm, confident and friendly Egyptian Arabic woman's voice, like a boutique owner presenting a new piece in a short social video: brisk and lively, short pauses between sentences: ${line}`,
      model,
      REEL_VOICE,
      timeoutMs
    );
  } catch (error) {
    const reason = describeError(error);
    if (/429|quota|exhausted|rate/i.test(`${reason} ${(error as Error)?.message ?? ''}`)) voiceBudget.pausedUntil = Date.now() + VOICE_PAUSE_MS;
    console.error(`[tts] Reel voice-over failed, using the music bed alone: ${reason}`);
    return undefined;
  }
}
