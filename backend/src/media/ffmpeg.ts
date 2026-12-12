import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config/env.js';
import { fontsAvailable, presentFontFiles } from './fonts.js';

let cached: { at: number; ok: boolean } | undefined;

/** Synchronous because /health uses it; the result is cached so it costs one spawn. */
export function checkFfmpegAvailable(): boolean {
  // A hit is permanent, a miss is re-checked every minute.
  if (cached && (cached.ok || Date.now() - cached.at < 60_000)) return cached.ok;
  let ok = false;
  try {
    const result = spawnSync(config.ffmpegPath, ['-hide_banner', '-version'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    ok = !result.error && result.status === 0;
  } catch {
    ok = false;
  }
  cached = { at: Date.now(), ok };
  return ok;
}

/** Typography needs both the binary and the bundled fonts. */
export function canRenderGraphics(): boolean {
  return fontsAvailable() && checkFfmpegAvailable();
}

export class FfmpegError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FfmpegError';
  }
}

export interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
  /** "info" keeps what filters print (loudnorm, silencedetect); the promise then resolves with it. */
  log?: 'error' | 'info';
}

/** Runs ffmpeg without a shell. Rejects with the tail of stderr on failure; resolves with stderr when log is "info". */
export function runFfmpeg(args: string[], options: RunOptions = {}): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const info = options.log === 'info';
  return new Promise((resolve, reject) => {
    const child = spawn(
      config.ffmpegPath,
      ['-hide_banner', '-loglevel', info ? 'info' : 'error', '-nostats', '-nostdin', '-y', ...args],
      { cwd: options.cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    let full = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr = (stderr + text).slice(-2000);
      if (info && full.length < 2_000_000) full += text;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new FfmpegError(`ffmpeg could not start: ${error.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new FfmpegError(`ffmpeg timed out after ${timeoutMs} ms`));
      else if (code !== 0) reject(new FfmpegError(`ffmpeg exited with ${code}: ${stderr.trim()}`));
      else resolve(full);
    });
  });
}

/** Temp directory holding a `fonts` folder; lets filters use relative names only. */
export async function withRenderDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orbit-render-'));
  try {
    await fs.mkdir(path.join(dir, 'fonts'));
    // Plex plus every brand face that is present; libass finds them by family name.
    await Promise.all(
      presentFontFiles().map((file) => fs.copyFile(file, path.join(dir, 'fonts', path.basename(file))))
    );
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

export class QueueFullError extends Error {
  readonly statusCode = 429;
  constructor() {
    super('Too many renders are waiting. Try again in a minute.');
    this.name = 'QueueFullError';
  }
}

/** FIFO limiter: `concurrency` jobs at once, at most `maxWaiting` queued. */
export function createQueue(concurrency: number, maxWaiting: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function enqueue<T>(job: () => Promise<T>): Promise<T> {
    if (active >= concurrency) {
      if (waiting.length >= maxWaiting) throw new QueueFullError();
      // The finishing job hands its slot over, so `active` stays unchanged.
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}
