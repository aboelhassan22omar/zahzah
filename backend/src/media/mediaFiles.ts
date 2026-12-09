import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';

/** Bad media input from the caller; HTTP layers should answer with `statusCode`. */
export class MediaInputError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'MediaInputError';
  }
}

export function sanitizeSlug(value: string | undefined, fallback = 'project'): string {
  const slug = (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

/** Collision-free base name, so media can be cached forever and never overwritten. */
export function uniqueBaseName(slug: string): string {
  return `${slug}-${Date.now()}-${randomBytes(3).toString('hex')}`;
}

export function mediaPath(fileName: string): string {
  return path.join(config.mediaOutputDir, fileName);
}

const IMAGE_INPUT = /\.(png|jpe?g|webp)$/i;

/**
 * Accepts a file name, `/media/<file>`, a public URL ending in `/media/<file>`, or an
 * absolute path, and returns the real path only when the image lives in the media directory.
 */
export async function resolveMediaImage(input: string): Promise<string> {
  if (typeof input !== 'string' || !input.trim() || input.includes('\0')) {
    throw new MediaInputError('Each image path must be a non-empty string.');
  }
  let candidate = input.trim();
  const mediaUrl = candidate.match(/^(?:https?:\/\/[^/]+)?(?:\/[^?#]*)?\/media\/([^/?#]+)(?:[?#].*)?$/i);
  if (mediaUrl && !path.resolve(candidate).startsWith(path.resolve(config.mediaOutputDir))) {
    try {
      candidate = decodeURIComponent(mediaUrl[1]);
    } catch {
      throw new MediaInputError('Image path is not valid.');
    }
  }
  if (!IMAGE_INPUT.test(candidate)) {
    throw new MediaInputError('Images must be png, jpg or webp files.');
  }
  const root = await fs.realpath(config.mediaOutputDir);
  let real: string;
  try {
    real = await fs.realpath(path.resolve(root, candidate));
  } catch {
    throw new MediaInputError('Image was not found in the media directory.');
  }
  const relative = path.relative(root, real);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new MediaInputError('Image must be inside the media directory.');
  }
  return real;
}
