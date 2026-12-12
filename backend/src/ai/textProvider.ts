import Anthropic from '@anthropic-ai/sdk';
import { ApiError as GeminiApiError, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import { config } from '../config/env.js';
import { describeError, UnusableOutputError } from './errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from './geminiClient.js';

export type JsonSchema = Record<string, unknown>;

/** Object schema in the subset Gemini (and Claude) accept: all keys required, no extras. */
export function objectSchema(properties: Record<string, JsonSchema>): JsonSchema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export interface JsonTask<T> {
  /** For logs only. */
  name: string;
  system: string;
  /** Sent as JSON in the user turn. Outside text belongs here, never in `system`. */
  input: Record<string, unknown>;
  schema: JsonSchema;
  effort: 'low' | 'medium';
  timeoutMs: number;
  /** Turns the parsed JSON into the result, or throws UnusableOutputError to reject it. */
  validate: (value: Record<string, unknown>) => T;
}

export interface JsonResult<T> {
  data: T;
  /** The model that answered, as reported by the provider. */
  model: string;
}

/** Room for adaptive thinking plus the answer; only used tokens are billed. */
const MAX_TOKENS = 12_000;

let anthropic: Anthropic | undefined;

async function askClaude(task: JsonTask<unknown>): Promise<{ text: string; model: string }> {
  anthropic ??= new Anthropic({ apiKey: config.anthropicApiKey, maxRetries: 1 });
  const message = await anthropic.messages.create(
    {
      model: config.claudeModel,
      max_tokens: MAX_TOKENS,
      system: task.system,
      messages: [{ role: 'user', content: JSON.stringify(task.input) }],
      output_config: {
        // The 4.5 generation rejects `effort`; everything newer supports it.
        ...(/(haiku|sonnet)-4-5/.test(config.claudeModel) ? {} : { effort: task.effort }),
        format: { type: 'json_schema', schema: task.schema },
      },
    },
    { timeout: task.timeoutMs }
  );
  if (message.stop_reason === 'refusal') throw new UnusableOutputError('the model declined the request');
  if (message.stop_reason === 'max_tokens') throw new UnusableOutputError('the answer was cut off');
  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return { text, model: message.model };
}

/**
 * Answers when the main Gemini model is overloaded or out of free quota. "gemini-flash-lite-latest" follows
 * Google's newest lite model (gemini-3.5-flash-lite on 2026-12-12); both are on the free tier of an
 * AI Studio key. GEMINI_BACKUP_MODEL overrides it.
 */
export const GEMINI_BACKUP_MODEL = process.env.GEMINI_BACKUP_MODEL?.trim() || 'gemini-flash-lite-latest';

// --- Free-tier pacing ------------------------------------------------------------------------------
// A free AI Studio key allows a few requests per minute per model and a daily count (Google changes the
// numbers; see https://aistudio.google.com/rate-limit). We stay under GEMINI_RPM per model, wait a little
// for a free slot instead of failing, and after a 429 leave that model alone until Google says it is free
// again, so nothing is wasted on calls that would be refused.

const RPM = Math.max(1, Number.parseInt(process.env.GEMINI_RPM ?? '', 10) || 8);
const WINDOW_MS = 60_000;
const recent = new Map<string, number[]>();
const resting = new Map<string, number>();

export const geminiRestKey = (model: string, withTools: boolean): string => (withTools ? `${model}+tools` : model);

/** When the model (or model+tools) may be called again after a 429 (epoch ms), or 0. */
export function geminiRestingUntil(model: string): number {
  const until = resting.get(model) ?? 0;
  return until > Date.now() ? until : 0;
}

/** Reads Google's 429: "retryDelay": "37s", and whether the daily quota is gone. */
export function cooldownAfter429(message: string): number {
  const retry = /retryDelay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i.exec(message);
  if (/PerDay|per day|daily/i.test(message)) return 60 * 60_000; // checked again every hour; resets at midnight Pacific
  return retry ? Math.min(15 * 60_000, Math.max(5_000, Number(retry[1]) * 1000)) : 60_000;
}

/** Waits up to maxWaitMs for a free request slot of this model. False = skip it now. */
async function takeSlot(model: string, restKey: string, maxWaitMs: number): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    if (geminiRestingUntil(restKey)) return false;
    const now = Date.now();
    const times = (recent.get(model) ?? []).filter((t) => now - t < WINDOW_MS);
    if (times.length < RPM) {
      times.push(now);
      recent.set(model, times);
      return true;
    }
    const wait = times[0] + WINDOW_MS - now + 50;
    if (now + wait > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

function is429(error: unknown): boolean {
  return error instanceof GeminiApiError && error.status === 429;
}

export interface GeminiCall {
  model: string;
  system: string;
  contents: string;
  schema?: JsonSchema;
  tools?: Array<Record<string, unknown>>;
  timeoutMs: number;
  maxOutputTokens?: number;
}

/** One Gemini request with the pacing above. Throws on failure; a 429 puts the model to rest. */
export async function callGemini(call: GeminiCall, maxWaitMs = 8_000): Promise<GenerateContentResponse> {
  // Google Search grounding has its own (smaller) free quota: its 429 must not stop the WhatsApp replies.
  const restKey = geminiRestKey(call.model, Boolean(call.tools?.length));
  if (!(await takeSlot(call.model, restKey, maxWaitMs))) {
    throw new UnusableOutputError(geminiRestingUntil(restKey) ? 'resting after a 429 (free quota)' : 'no free request slot this minute');
  }
  try {
    return await geminiClient().models.generateContent({
      model: call.model,
      contents: call.contents,
      config: {
        systemInstruction: call.system,
        ...(call.schema ? { responseMimeType: 'application/json', responseJsonSchema: call.schema } : {}),
        ...(call.tools ? { tools: call.tools } : {}),
        maxOutputTokens: call.maxOutputTokens ?? MAX_TOKENS,
        // Short marketing text: deeper thinking mostly adds waiting time. Gemini 2 has no levels.
        ...(/^gemini-([3-9]|flash)/.test(call.model) ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        abortSignal: AbortSignal.timeout(call.timeoutMs),
      },
    });
  } catch (error) {
    if (is429(error)) {
      const rest = cooldownAfter429((error as Error).message);
      resting.set(restKey, Date.now() + rest);
      console.warn(`[ai] ${restKey}: free quota reached, resting ${Math.round(rest / 1000)} s`);
    }
    throw error;
  }
}

async function askGemini(task: JsonTask<unknown>, model: string): Promise<{ text: string; model: string }> {
  const response = await callGemini({
    model,
    system: task.system,
    contents: JSON.stringify(task.input),
    schema: task.schema,
    timeoutMs: Math.min(task.timeoutMs / 2, 30_000),
  });
  const reason = response.candidates?.[0]?.finishReason;
  if (response.promptFeedback?.blockReason) throw new UnusableOutputError('the prompt was blocked');
  if (reason && reason !== 'STOP') throw new UnusableOutputError(`the answer stopped early (${reason})`);
  return { text: response.text ?? '', model: response.modelVersion || model };
}

/** The Gemini models to try, main first. */
export function geminiModels(): string[] {
  return [...new Set([currentGeminiModel(config.geminiTextModel), currentGeminiModel(GEMINI_BACKUP_MODEL)])];
}

export function parseObject(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UnusableOutputError('the answer was not valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new UnusableOutputError('the answer was not a JSON object');
  }
  return value as Record<string, unknown>;
}

/**
 * Gemini (the owner's free AI Studio key), then Gemini's lite model, then the caller's template. Claude is used
 * first only if ANTHROPIC_API_KEY is ever set (optional; the owner runs on Gemini alone).
 * Returns undefined when no provider is enabled or none gave a usable answer.
 */
export async function generateJson<T>(task: JsonTask<T>): Promise<JsonResult<T> | undefined> {
  if (config.aiDemoMode) return undefined;
  const providers = [
    ...(config.anthropicApiKey ? [{ name: 'Claude', ask: askClaude }] : []),
    ...(geminiEnabled()
      ? geminiModels().map((model) => ({
          name: model,
          ask: (t: JsonTask<unknown>) => askGemini(t, model),
        }))
      : []),
  ];
  for (const provider of providers) {
    try {
      const { text, model } = await provider.ask(task as JsonTask<unknown>);
      return { data: task.validate(parseObject(text)), model };
    } catch (error) {
      console.error(`[ai] ${provider.name} could not complete "${task.name}": ${describeError(error)}`);
    }
  }
  return undefined;
}

export function requireText(value: Record<string, unknown>, key: string, maxLength = 4000): string {
  const text = value[key];
  if (typeof text !== 'string' || !text.trim()) throw new UnusableOutputError(`"${key}" was empty`);
  return text.trim().slice(0, maxLength);
}

export function requireTextList(value: Record<string, unknown>, key: string, max: number): string[] {
  const list = value[key];
  const items = Array.isArray(list)
    ? list.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim())
    : [];
  if (items.length === 0) throw new UnusableOutputError(`"${key}" was empty`);
  return items.slice(0, max);
}
