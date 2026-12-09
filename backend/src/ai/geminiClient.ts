import { GoogleGenAI } from '@google/genai';
import { config } from '../config/env.js';

let client: GoogleGenAI | undefined;

export function geminiEnabled(): boolean {
  return !config.aiDemoMode && Boolean(config.geminiApiKey);
}

export function geminiClient(): GoogleGenAI {
  client ??= new GoogleGenAI({ apiKey: config.geminiApiKey });
  return client;
}

/**
 * Names that Google has shut down or retired (model list checked 2026-12), so an older .env
 * keeps working. Every other configured name is used as it is.
 */
const RETIRED: Record<string, string> = {
  'gemini-2.5-flash-image-preview': 'gemini-nano-banana-2.1',
  'gemini-2.0-flash': 'gemini-3.8-flash',
  'gemini-2.5-flash': 'gemini-3.8-flash',
  'gemini-2.5-pro': 'gemini-3.8-flash',
  'gemini-2.5-flash-preview-tts': 'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview': 'gemini-3.8-flash-tts',
};

export function currentGeminiModel(configured: string): string {
  const name = configured.replace(/^models\//, '');
  return RETIRED[name] ?? name;
}
