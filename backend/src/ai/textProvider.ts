import Anthropic from '@anthropic-ai/sdk';
import { ThinkingLevel } from '@google/genai';
import { config } from '../config/env.js';
import { describeError, UnusableOutputError } from './errors.js';
import { currentGeminiModel, geminiClient, geminiEnabled } from './geminiClient.js';

export type JsonSchema = Record<string, unknown>;

/** Object schema in the subset Claude and Gemini both accept: all keys required, no extras. */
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

/** Answers when the main Gemini model is overloaded, which happens for minutes at a time. */
const GEMINI_BACKUP_MODEL = 'gemini-flash-lite-latest';

async function askGemini(task: JsonTask<unknown>, model: string): Promise<{ text: string; model: string }> {
  const response = await geminiClient().models.generateContent({
    model,
    contents: JSON.stringify(task.input),
    config: {
      systemInstruction: task.system,
      responseMimeType: 'application/json',
      responseJsonSchema: task.schema,
      maxOutputTokens: MAX_TOKENS,
      // Short marketing text: deeper thinking mostly adds waiting time. Gemini 2 has no levels.
      ...(/^gemini-[3-9]/.test(model) ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      abortSignal: AbortSignal.timeout(Math.min(task.timeoutMs / 2, 30_000)),
    },
  });
  const reason = response.candidates?.[0]?.finishReason;
  if (response.promptFeedback?.blockReason) throw new UnusableOutputError('the prompt was blocked');
  if (reason && reason !== 'STOP') throw new UnusableOutputError(`the answer stopped early (${reason})`);
  return { text: response.text ?? '', model: response.modelVersion || model };
}

function parseObject(text: string): Record<string, unknown> {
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
 * Claude, then Gemini, then Gemini's small model. Returns undefined when no provider is enabled or none gave a usable
 * answer; the caller then uses its template.
 */
export async function generateJson<T>(task: JsonTask<T>): Promise<JsonResult<T> | undefined> {
  if (config.aiDemoMode) return undefined;
  const providers = [
    ...(config.anthropicApiKey ? [{ name: 'Claude', ask: askClaude }] : []),
    ...(geminiEnabled()
      ? [...new Set([currentGeminiModel(config.geminiTextModel), GEMINI_BACKUP_MODEL])].map((model) => ({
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
