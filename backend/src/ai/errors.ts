import Anthropic from '@anthropic-ai/sdk';
import { ApiError as GeminiApiError } from '@google/genai';

/** The model answered, but not with something we can use. */
export class UnusableOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnusableOutputError';
  }
}

/** Short failure category for logs and `notes`. Never includes keys, prompts or payloads. */
export function describeError(error: unknown): string {
  if (error instanceof UnusableOutputError) return error.message;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'timeout';
  if (error instanceof Anthropic.APIConnectionError) return 'network error';
  if (error instanceof Anthropic.AuthenticationError) return 'invalid API key (401)';
  if (error instanceof Anthropic.PermissionDeniedError) return 'not permitted (403)';
  if (error instanceof Anthropic.NotFoundError) return 'model not found (404)';
  if (error instanceof Anthropic.RateLimitError) return 'rate limited (429)';
  if (error instanceof Anthropic.BadRequestError) return 'rejected request (400)';
  if (error instanceof Anthropic.APIError) return `provider error (${error.status ?? 'unknown'})`;
  if (error instanceof GeminiApiError) {
    if (/API key not valid|API_KEY_INVALID/i.test(error.message)) return 'invalid API key (400)';
    if (error.status === 429) return 'quota exhausted or rate limited (429)';
    if (error.status === 404) return 'model not found (404)';
    if (error.status === 403) return 'not permitted (403)';
    if (error.status === 400) return 'rejected request (400)';
    return `provider error (${error.status})`;
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') return 'timeout';
    if (error.name === 'FfmpegError') return 'ffmpeg failed';
    const code = (error as NodeJS.ErrnoException).code;
    return code ? `${error.name} ${code}` : error.name;
  }
  return 'unknown error';
}
