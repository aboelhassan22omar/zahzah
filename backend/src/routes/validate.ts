import { HttpError, type JsonBody } from './http.js';
import { normalizePhone } from '../lib/phone.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PLATFORMS = ['facebook', 'instagram', 'tiktok'] as const;

function invalid(message: string): HttpError {
  return new HttpError(400, message);
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** An id that is not a UUID cannot exist, so the caller gets a plain 404. */
export function uuidParam(value: string, what: string): string {
  if (!isUuid(value)) throw new HttpError(404, `${what} not found.`);
  return value;
}

export function uuidField(body: JsonBody, field: string): string {
  const value = body[field];
  if (!isUuid(value)) throw invalid(`Field "${field}" must be a valid id.`);
  return value;
}

/** undefined = field not sent. Strings are trimmed; an empty string is returned as ''. */
export function optionalText(body: JsonBody, field: string, maxLength = 500): string | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw invalid(`Field "${field}" must be text.`);
  // Postgres TEXT cannot store NUL.
  const trimmed = value.replaceAll('\u0000', '').trim();
  if (trimmed.length > maxLength) throw invalid(`Field "${field}" is longer than ${maxLength} characters.`);
  return trimmed;
}

export function requiredText(body: JsonBody, field: string, maxLength = 500): string {
  const value = optionalText(body, field, maxLength);
  if (!value) throw invalid(`Field "${field}" is required.`);
  return value;
}

/** Saved as +201xxxxxxxxx whatever the owner typed (01xxxxxxxxx, +20, 0020, spaces, Arabic digits). */
export function optionalPhone(body: JsonBody, field: string): string | undefined {
  const value = optionalText(body, field, 40);
  if (!value) return value;
  const phone = normalizePhone(value);
  if (!phone) {
    throw new HttpError(400, `Field "${field}" must be a phone number, for example 01012345678.`, {
      ar: 'الرقم ده مش مظبوط. اكتبه زي 01012345678.',
    });
  }
  return phone;
}

export function optionalEmail(body: JsonBody, field: string): string | undefined {
  const value = optionalText(body, field, 254)?.toLowerCase();
  if (value !== undefined && !EMAIL_PATTERN.test(value)) {
    throw invalid(`Field "${field}" must be an email address.`);
  }
  return value;
}

/** Accepts "facebook.com/page" too; only http(s) links are ever stored. */
export function optionalUrl(body: JsonBody, field: string): string | undefined {
  const value = optionalText(body, field, 500);
  if (!value) return value;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw invalid(`Field "${field}" must be a web link.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw invalid(`Field "${field}" must start with https://.`);
  }
  return withScheme;
}

export function optionalNumber(
  body: JsonBody,
  field: string,
  range: { min: number; max: number; integer?: boolean }
): number | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid(`Field "${field}" must be a number.`);
  if (value < range.min || value > range.max) {
    throw invalid(`Field "${field}" must be between ${range.min} and ${range.max}.`);
  }
  return range.integer ? Math.round(value) : value;
}

export function optionalBoolean(body: JsonBody, field: string): boolean | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw invalid(`Field "${field}" must be true or false.`);
  return value;
}

export function optionalEnum<T extends string>(
  body: JsonBody,
  field: string,
  allowed: readonly T[]
): T | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (!allowed.includes(value as T)) throw invalid(`Field "${field}" must be one of: ${allowed.join(', ')}.`);
  return value as T;
}

export function requiredEnum<T extends string>(body: JsonBody, field: string, allowed: readonly T[]): T {
  const value = optionalEnum(body, field, allowed);
  if (value === undefined) throw invalid(`Field "${field}" must be one of: ${allowed.join(', ')}.`);
  return value;
}

export function normalizeHashtags(tags: string[]): string[] {
  return tags
    .map((tag) => tag.replaceAll('\u0000', '').trim().replace(/\s+/g, ''))
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`));
}

export function optionalHashtags(body: JsonBody, field: string): string[] | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > 30 || value.some((t) => typeof t !== 'string' || t.length > 100)) {
    throw invalid(`Field "${field}" must be a list of up to 30 hashtags.`);
  }
  return normalizeHashtags(value as string[]);
}
