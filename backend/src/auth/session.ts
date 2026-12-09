import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { config } from '../config/env.js';
import { loadOwner, type OwnerCredentials } from './owner.js';

export const SESSION_COOKIE = 'orbit_session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;

let ephemeralSecret = '';

function sessionSecret(): string {
  if (config.sessionSecret) return config.sessionSecret;
  if (!ephemeralSecret) {
    ephemeralSecret = randomBytes(32).toString('hex');
    console.warn('[auth] SESSION_SECRET is not set: using a temporary one, logins end when the backend restarts.');
  }
  return ephemeralSecret;
}

/** The password hash is part of the key, so changing the password ends every open session. */
function sign(payload: string, owner: OwnerCredentials): Buffer {
  return createHmac('sha256', sessionSecret()).update(`${payload}.${owner.passwordHash}`).digest();
}

export function createSessionToken(owner: OwnerCredentials, nowMs = Date.now()): string {
  const expires = Math.floor(nowMs / 1000) + SESSION_SECONDS;
  const payload = `${owner.id}.${expires}`;
  return `${payload}.${sign(payload, owner).toString('base64url')}`;
}

export function isSessionTokenValid(token: string, owner: OwnerCredentials, nowMs = Date.now()): boolean {
  const [ownerId, expires, signature] = token.split('.');
  if (ownerId !== owner.id || !/^\d+$/.test(expires ?? '') || !signature) return false;
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(`${ownerId}.${expires}`, owner);
  return (
    given.length === expected.length &&
    timingSafeEqual(given, expected) &&
    Number(expires) * 1000 > nowMs
  );
}

function readCookie(req: IncomingMessage, name: string): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return '';
}

export function sessionCookieHeader(req: IncomingMessage, token: string): string {
  const secure = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
  return [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${token ? SESSION_SECONDS : 0}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export async function hasValidSession(req: IncomingMessage): Promise<boolean> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return false;
  const owner = await loadOwner();
  return owner !== null && isSessionTokenValid(token, owner);
}

export function hasServiceToken(req: IncomingMessage): boolean {
  const given = req.headers['x-service-token'];
  if (!config.serviceToken || typeof given !== 'string') return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(config.serviceToken));
}

/**
 * CSRF guard for cookie-authenticated mutations (on top of SameSite=Lax). Browsers set both
 * headers themselves; a page on another site cannot forge them.
 */
export function isSameOriginRequest(req: IncomingMessage): boolean {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite === 'same-origin' || fetchSite === 'none') return true;
  if (fetchSite === 'cross-site') return false;

  const origin = req.headers.origin;
  if (!origin) return true; // not a browser cross-origin request
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false; // "null" origin (sandboxed frame, file://)
  }
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  // nginx forwards `Host: $host`, which drops the port: then only the hostname can be compared.
  return host.includes(':') ? parsed.host === host : parsed.hostname === host;
}
