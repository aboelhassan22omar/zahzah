/**
 * A soft music bed for reels, synthesised here (no music files, no licences): warm detuned pads
 * through a slow chord progression, a quiet plucked arpeggio, a stereo echo, fades at both ends.
 * Deterministic: the same seed gives the same music. Used under the voice-over, or alone.
 */
import { pcmToWav } from '../tts/ttsService.js';

const RATE = 44_100;

// Semitones above A2 (110 Hz) for each chord tone; four-bar loops in a calm, bright register.
const PROGRESSIONS: number[][][] = [
  // Dmaj7, Bm7, Gmaj7, A6
  [[5, 9, 12, 16], [2, 5, 9, 12], [-2, 2, 5, 9], [0, 4, 7, 9]],
  // Fmaj7, Am7, Dm9, Cmaj7 (relative, softer)
  [[8, 12, 15, 19], [0, 3, 7, 10], [5, 8, 12, 19], [3, 7, 10, 14]],
  // Ebmaj7, Cm7, Abmaj7, Bb6
  [[6, 10, 13, 17], [3, 6, 10, 13], [-1, 3, 6, 10], [1, 5, 8, 10]],
];

const freq = (semitones: number): number => 110 * 2 ** (semitones / 12);

function seedNumber(seed: string): number {
  let h = 2166136261;
  for (const char of seed) h = Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** Stereo 16-bit WAV of `seconds`, peaking around -14 dBFS. */
export function musicBedWav(seconds: number, seed = 'bed'): Buffer {
  const length = Math.max(1, Math.round(seconds * RATE));
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const pick = seedNumber(seed);
  const chords = PROGRESSIONS[pick % PROGRESSIONS.length];
  const bpm = 76;
  const beat = 60 / bpm;
  const chordSec = beat * 4;
  const fadeChord = 1.1;

  // Pads: each chord swells in and out, overlapping the next one.
  const chordCount = Math.ceil(seconds / chordSec) + 1;
  for (let c = 0; c < chordCount; c += 1) {
    const start = c * chordSec - fadeChord / 2;
    const end = start + chordSec + fadeChord;
    const notes = chords[c % chords.length];
    const from = Math.max(0, Math.floor(start * RATE));
    const to = Math.min(length, Math.ceil(end * RATE));
    notes.forEach((note, n) => {
      const f = freq(note);
      const pan = 0.5 + (n - 1.5) * 0.18;
      for (let i = from; i < to; i += 1) {
        const t = i / RATE;
        const local = t - start;
        const env = Math.min(1, local / fadeChord, (end - t) / fadeChord);
        const swell = env * env * (3 - 2 * env);
        // Three slightly detuned voices make the pad breathe.
        const v =
          Math.sin(2 * Math.PI * f * t) +
          0.7 * Math.sin(2 * Math.PI * f * 1.0035 * t + n) +
          0.7 * Math.sin(2 * Math.PI * f * 0.9965 * t + 2 * n) +
          0.18 * Math.sin(2 * Math.PI * f * 2 * t);
        const s = v * swell * 0.05;
        left[i] += s * (1 - pan);
        right[i] += s * pan;
      }
    });
    // A low root under the chord.
    const root = freq(notes[0] - 12);
    for (let i = from; i < to; i += 1) {
      const t = i / RATE;
      const env = Math.min(1, (t - start) / fadeChord, (end - t) / fadeChord);
      const s = Math.sin(2 * Math.PI * root * t) * env * 0.06;
      left[i] += s;
      right[i] += s;
    }
  }

  // Plucks: the chord tones one by one, every eighth note, from the second bar.
  const eighth = beat / 2;
  for (let k = 0; k * eighth < seconds; k += 1) {
    const t0 = k * eighth;
    if (t0 < chordSec * 0.5) continue;
    const chord = chords[Math.floor(t0 / chordSec) % chords.length];
    const pattern = [0, 2, 1, 3, 2, 1, 3, 2];
    const note = chord[pattern[k % pattern.length]] + 12;
    const f = freq(note);
    const from = Math.floor(t0 * RATE);
    const to = Math.min(length, from + Math.floor(1.4 * RATE));
    const pan = k % 2 === 0 ? 0.35 : 0.65;
    const gain = (k % 4 === 0 ? 0.05 : 0.032) * (0.85 + ((pick >> (k % 16)) & 1) * 0.15);
    for (let i = from; i < to; i += 1) {
      const t = (i - from) / RATE;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * 3.4);
      const s = (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 6)) * env * gain;
      left[i] += s * (1 - pan);
      right[i] += s * pan;
    }
  }

  // Ping-pong echo, a dotted eighth apart, darkened a little each time.
  const delay = Math.round(beat * 0.75 * RATE);
  let lowL = 0;
  let lowR = 0;
  for (let i = delay; i < length; i += 1) {
    lowL += 0.35 * (right[i - delay] - lowL);
    lowR += 0.35 * (left[i - delay] - lowR);
    left[i] += lowL * 0.32;
    right[i] += lowR * 0.32;
  }

  // Gentle low-pass, the fades, and the level.
  let peak = 1e-9;
  let l = 0;
  let r = 0;
  const fadeIn = Math.min(1.2, seconds / 4);
  const fadeOut = Math.min(1.8, seconds / 3);
  for (let i = 0; i < length; i += 1) {
    l += 0.45 * (left[i] - l);
    r += 0.45 * (right[i] - r);
    const t = i / RATE;
    const fade = Math.min(1, t / fadeIn, (seconds - t) / fadeOut);
    left[i] = l * Math.max(0, fade);
    right[i] = r * Math.max(0, fade);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const gain = 0.2 / peak;
  const pcm = Buffer.alloc(length * 4);
  for (let i = 0; i < length; i += 1) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i] * gain)) * 32767), i * 4);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i] * gain)) * 32767), i * 4 + 2);
  }
  return pcmToWav(pcm, RATE, 2);
}

/** Length of a PCM WAV in seconds, from its header; 0 when it is not one. */
export function wavSeconds(wav: Buffer): number {
  if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') return 0;
  let offset = 12;
  let byteRate = 0;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('latin1', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') byteRate = wav.readUInt32LE(offset + 16);
    if (id === 'data') return byteRate ? Math.min(size, wav.length - offset - 8) / byteRate : 0;
    offset += 8 + size + (size % 2);
  }
  return 0;
}
