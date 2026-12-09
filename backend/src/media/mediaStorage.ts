import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config/env.js';
import { describeError } from '../ai/errors.js';
import { contentTypeFor } from './staticMedia.js';

export interface PublishedMedia {
  publicUrl: string;
  storage: 's3' | 'local';
}

let client: S3Client | undefined;

function s3Ready(): boolean {
  const { bucket, accessKeyId, secretAccessKey, publicBaseUrl } = config.s3;
  // Without a public base URL the upload would succeed but nobody could open the file.
  return Boolean(bucket && accessKeyId && secretAccessKey && publicBaseUrl);
}

function s3Client(): S3Client {
  client ??= new S3Client({
    region: config.s3.region || 'auto',
    ...(config.s3.endpoint ? { endpoint: config.s3.endpoint, forcePathStyle: true } : {}),
    credentials: {
      accessKeyId: config.s3.accessKeyId,
      secretAccessKey: config.s3.secretAccessKey,
    },
    // R2, Supabase and MinIO reject the SDK's default trailing checksums.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  });
  return client;
}

/** Local address of a file in the media directory, absolute when PUBLIC_MEDIA_BASE_URL is set. */
export function localMediaUrl(filePath: string): string {
  return `${config.publicMediaBaseUrl}/media/${encodeURIComponent(path.basename(filePath))}`;
}

/** Makes a finished file reachable. An upload problem falls back to the local URL and is logged. */
export async function publishMedia(filePath: string): Promise<PublishedMedia> {
  if (s3Ready()) {
    const fileName = path.basename(filePath);
    try {
      await s3Client().send(
        new PutObjectCommand({
          Bucket: config.s3.bucket,
          Key: `media/${fileName}`,
          Body: await fs.readFile(filePath),
          ContentType: contentTypeFor(fileName) ?? 'application/octet-stream',
          CacheControl: 'public, max-age=31536000, immutable',
        }),
        { abortSignal: AbortSignal.timeout(120_000) }
      );
      return {
        publicUrl: `${config.s3.publicBaseUrl}/media/${encodeURIComponent(fileName)}`,
        storage: 's3',
      };
    } catch (error) {
      console.error(`[media] Object storage upload failed (${describeError(error)}); using the local URL.`);
    }
  }
  return { publicUrl: localMediaUrl(filePath), storage: 'local' };
}
