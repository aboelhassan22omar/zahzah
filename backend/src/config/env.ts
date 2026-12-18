import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { normalizePhone } from '../lib/phone.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const servicesDir = path.resolve(currentDir, '../..');
const rootDir = path.resolve(currentDir, '../../..');

// Load monorepo root .env first, then optional services-local .env
for (const envPath of [path.join(rootDir, '.env'), path.join(servicesDir, '.env')]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

/** Trimmed env value; an empty or whitespace-only string counts as "not set". */
function env(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

function resolveMediaOutputDir(rawDir: string): string {
  if (!rawDir) {
    return path.resolve(servicesDir, 'output');
  }
  if (path.isAbsolute(rawDir)) {
    return rawDir;
  }
  // "./backend/output" is written relative to the monorepo root (where .env lives).
  const normalized = path.posix.normalize(rawDir.split(path.win32.sep).join('/'));
  return normalized === 'backend' || normalized.startsWith('backend/')
    ? path.resolve(rootDir, normalized)
    : path.resolve(servicesDir, normalized);
}

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

const demoFlag = env('DEMO_MODE', 'true').toLowerCase();
const aiDemoFlag = env('AI_DEMO_MODE', demoFlag).toLowerCase();
const parsedPort = Number.parseInt(env('SERVICES_PORT', env('PORT', '4000')), 10);

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
}

export interface TikTokConfig {
  clientKey: string;
  clientSecret: string;
  /** Public https address of /api/integrations/tiktok/callback, registered in the TikTok app. */
  redirectUri: string;
  /** Optional: starts the stored, self-refreshing connection once. */
  refreshToken: string;
  /** Old way: a 24-hour token used only while nothing is stored. */
  accessToken: string;
}

export interface ServicesConfig {
  /** true = never call Meta / TikTok / WhatsApp. */
  demoMode: boolean;
  /** true = never call Claude / Gemini. Follows DEMO_MODE unless set explicitly. */
  aiDemoMode: boolean;
  /** Owner, 2026-12-18: posts, reels and videos are off until CONTENT_ENGINE=on. Nothing is made, drawn or published. */
  contentEngine: boolean;
  port: number;
  databaseUrl: string;
  ownerEmail: string;
  ownerPassword: string;
  ownerPhone: string;
  sessionSecret: string;
  serviceToken: string;
  n8nInternalUrl: string;
  whatsappVerifyToken: string;
  anthropicApiKey: string;
  claudeModel: string;
  geminiApiKey: string;
  geminiImageModel: string;
  geminiTextModel: string;
  geminiTtsModel: string;
  ffmpegPath: string;
  mediaOutputDir: string;
  publicMediaBaseUrl: string;
  /** Folder with the reply bot's brain files (brain/<slug>.md). */
  brainDir: string;
  /** Shared secret the online store sends as "Authorization: Bearer ..." with every new order. */
  storeWebhookSecret: string;
  /** WhatsApp Cloud API, for owner alerts the backend sends itself (store orders). */
  whatsapp: { phoneNumberId: string; accessToken: string; alertTemplate: string; alertTemplateLang: string; graphVersion: string };
  s3: S3Config;
  tiktok: TikTokConfig;
}

export const config: ServicesConfig = {
  demoMode: demoFlag !== 'false',
  aiDemoMode: aiDemoFlag !== 'false',
  contentEngine: (process.env.CONTENT_ENGINE ?? 'off').trim().toLowerCase() === 'on',
  port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 4000,
  databaseUrl: env(
    'DATABASE_URL',
    'postgresql://postgres:postgres@localhost:5433/growth_command'
  ),
  ownerEmail: env('OWNER_EMAIL', 'owner@growthcommand.local').toLowerCase(),
  ownerPassword: env('OWNER_PASSWORD'),
  // Written like the owner types it (01xxxxxxxxx); stored as +201xxxxxxxxx.
  ownerPhone: normalizePhone(env('OWNER_PHONE')) ?? env('OWNER_PHONE'),
  sessionSecret: env('SESSION_SECRET'),
  serviceToken: env('SERVICE_TOKEN'),
  n8nInternalUrl: withoutTrailingSlash(env('N8N_INTERNAL_URL', 'http://localhost:5678')),
  whatsappVerifyToken: env('WHATSAPP_VERIFY_TOKEN'),
  anthropicApiKey: env('ANTHROPIC_API_KEY'),
  claudeModel: env('CLAUDE_MODEL', 'claude-opus-5-5'),
  geminiApiKey: env('GEMINI_API_KEY'),
  geminiImageModel: env('GEMINI_IMAGE_MODEL', 'gemini-nano-banana-2.1'),
  geminiTextModel: env('GEMINI_TEXT_MODEL', 'gemini-3.8-flash'),
  geminiTtsModel: env('GEMINI_TTS_MODEL', 'gemini-3.8-flash-tts'),
  ffmpegPath: env('FFMPEG_PATH', 'ffmpeg'),
  mediaOutputDir: resolveMediaOutputDir(env('MEDIA_OUTPUT_DIR')),
  publicMediaBaseUrl: withoutTrailingSlash(env('PUBLIC_MEDIA_BASE_URL')),
  brainDir: path.resolve(rootDir, env('BRAIN_DIR', 'brain')),
  storeWebhookSecret: env('STORE_WEBHOOK_SECRET'),
  whatsapp: {
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
    accessToken: env('WHATSAPP_ACCESS_TOKEN'),
    alertTemplate: env('WHATSAPP_ALERT_TEMPLATE'),
    alertTemplateLang: env('WHATSAPP_ALERT_TEMPLATE_LANG', 'ar'),
    graphVersion: env('META_GRAPH_VERSION', 'v26.0'),
  },
  s3: {
    endpoint: env('S3_ENDPOINT'),
    region: env('S3_REGION', 'auto'),
    bucket: env('S3_BUCKET'),
    accessKeyId: env('S3_ACCESS_KEY_ID'),
    secretAccessKey: env('S3_SECRET_ACCESS_KEY'),
    publicBaseUrl: withoutTrailingSlash(env('S3_PUBLIC_BASE_URL')),
  },
  tiktok: {
    clientKey: env('TIKTOK_CLIENT_KEY'),
    clientSecret: env('TIKTOK_CLIENT_SECRET'),
    redirectUri: env('TIKTOK_REDIRECT_URI'),
    refreshToken: env('TIKTOK_REFRESH_TOKEN'),
    accessToken: env('TIKTOK_ACCESS_TOKEN'),
  },
};
