/**
 * TikTok connection: one account, its tokens stored encrypted in `integration_tokens`.
 *
 * TikTok access tokens live 24 hours, refresh tokens 365 days. n8n never holds a token itself:
 * it asks `GET /api/integrations/tiktok/token` before each use, and the backend refreshes when the
 * token has less than REFRESH_MARGIN_MS left. A Postgres advisory lock makes sure two workflows
 * running at once never refresh twice (TikTok may rotate the refresh token).
 *
 * Ways to connect, best first:
 *   1. "اربط تيك توك" in the dashboard (OAuth; needs TIKTOK_CLIENT_KEY/SECRET and TIKTOK_REDIRECT_URI).
 *   2. TIKTOK_REFRESH_TOKEN in .env (used once to start the stored connection).
 *   3. TIKTOK_ACCESS_TOKEN in .env (old way: works for 24 hours, never refreshed).
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { getPool, query, withTransaction, type Db } from '../db/pool.js';

const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/';
/** Publishing (creator_info + init), metrics (video/query), and the account name/followers. */
export const TIKTOK_SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list', 'video.publish'];
const PROVIDER = 'tiktok';
const LOCK_KEY = 482_027;
const REFRESH_MARGIN_MS = 10 * 60_000;
const STATE_MAX_AGE_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

export type Fetch = typeof fetch;

export interface TikTokToken {
  /** null = TikTok cannot be used now; `reason` says why in one sentence. */
  accessToken: string | null;
  source: 'stored' | 'env' | 'none';
  username: string | null;
  expiresAt: string | null;
  reason?: string;
}

export interface TikTokStatus {
  connected: boolean;
  username: string | null;
  /** The owner has to connect again before this date (refresh token end). */
  reconnectBy: string | null;
  /** The dashboard can start the OAuth flow (client key, secret and redirect address are set). */
  canConnect: boolean;
  source: 'stored' | 'env' | 'none';
  lastError: string | null;
}

interface StoredToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  refreshExpiresAt: Date | null;
  username: string | null;
  seed: string | null;
  lastError: string | null;
}

// --- Encryption at rest (AES-256-GCM, key derived from SESSION_SECRET) --------

function key(): Buffer | null {
  return config.sessionSecret ? createHash('sha256').update(`integration-tokens:${config.sessionSecret}`).digest() : null;
}

export function sealToken(plain: string): string {
  const k = key();
  if (!k) throw new Error('SESSION_SECRET must be set to store a TikTok connection.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** null when the secret changed or the value was tampered with: the owner then connects again. */
export function openToken(sealed: string | null): string | null {
  const k = key();
  const [version, iv, tag, data] = String(sealed ?? '').split('.');
  if (!k || version !== 'v1' || !iv || !tag || data === undefined) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Fingerprint of TIKTOK_REFRESH_TOKEN, so pasting a new one in .env replaces the stored connection. */
const fingerprint = (value: string) => createHash('sha256').update(`tiktok-seed:${value}`).digest('hex').slice(0, 32);

// --- Storage ------------------------------------------------------------------

async function load(db: Db): Promise<StoredToken | null> {
  const { rows } = await db.query('SELECT * FROM integration_tokens WHERE provider = $1', [PROVIDER]);
  const row = rows[0];
  if (!row) return null;
  const accessToken = openToken(row.access_token);
  if (accessToken === null) return null;
  return {
    accessToken,
    refreshToken: row.refresh_token ? openToken(row.refresh_token) : null,
    expiresAt: row.expires_at,
    refreshExpiresAt: row.refresh_expires_at,
    username: row.account_name,
    seed: row.seed_fingerprint,
    lastError: row.last_error,
  };
}

interface Grant {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  open_id?: string;
  scope?: string;
}

async function save(db: Db, grant: Grant, extra: { username: string | null; seed: string | null; previousRefresh?: string | null }) {
  const now = Date.now();
  const refresh = grant.refresh_token || extra.previousRefresh || null;
  await db.query(
    `INSERT INTO integration_tokens (provider, access_token, refresh_token, expires_at, refresh_expires_at, account_id, account_name, scope, seed_fingerprint, last_error, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, NOW())
     ON CONFLICT (provider) DO UPDATE SET
       access_token = EXCLUDED.access_token, refresh_token = EXCLUDED.refresh_token, expires_at = EXCLUDED.expires_at,
       refresh_expires_at = COALESCE(EXCLUDED.refresh_expires_at, integration_tokens.refresh_expires_at),
       account_id = COALESCE(EXCLUDED.account_id, integration_tokens.account_id),
       account_name = COALESCE(EXCLUDED.account_name, integration_tokens.account_name),
       scope = COALESCE(EXCLUDED.scope, integration_tokens.scope),
       seed_fingerprint = COALESCE(EXCLUDED.seed_fingerprint, integration_tokens.seed_fingerprint),
       last_error = NULL, updated_at = NOW()`,
    [
      PROVIDER,
      sealToken(grant.access_token),
      refresh ? sealToken(refresh) : null,
      grant.expires_in ? new Date(now + grant.expires_in * 1000) : null,
      grant.refresh_expires_in ? new Date(now + grant.refresh_expires_in * 1000) : null,
      grant.open_id ?? null,
      extra.username,
      grant.scope ?? null,
      extra.seed,
    ]
  );
}

async function recordError(db: Db, message: string): Promise<void> {
  await db.query('UPDATE integration_tokens SET last_error = $2, updated_at = NOW() WHERE provider = $1', [PROVIDER, message.slice(0, 300)]);
}

// --- TikTok calls -------------------------------------------------------------

class TikTokError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

async function tokenRequest(fetchImpl: Fetch, fields: Record<string, string>): Promise<Grant> {
  let response: Response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
      body: new URLSearchParams({ client_key: config.tiktok.clientKey, client_secret: config.tiktok.clientSecret, ...fields }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new TikTokError(`TikTok did not answer (${(err as Error).name === 'TimeoutError' ? 'timeout' : 'network error'}).`, false);
  }
  const body = (await response.json().catch(() => ({}))) as Grant & { error?: string; error_description?: string };
  if (response.ok && body.access_token) return body;
  const detail = body.error_description || body.error || `HTTP ${response.status}`;
  // invalid_grant / invalid_client etc. will not heal by retrying; 5xx and 429 may.
  throw new TikTokError(`TikTok refused the token request: ${detail}`, response.status < 500 && response.status !== 429);
}

async function readUsername(fetchImpl: Fetch, accessToken: string): Promise<string | null> {
  try {
    const response = await fetchImpl(`${USER_INFO_URL}?fields=open_id,username`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const body = (await response.json()) as { data?: { user?: { username?: string } } };
    return body.data?.user?.username ?? null;
  } catch {
    return null;
  }
}

const hasClient = () => Boolean(config.tiktok.clientKey && config.tiktok.clientSecret);
const fresh = (t: StoredToken, now: number) => !t.expiresAt || t.expiresAt.getTime() - now > REFRESH_MARGIN_MS;
const alive = (t: StoredToken, now: number) => !t.expiresAt || t.expiresAt.getTime() > now;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

const RECONNECT = 'The TikTok connection has ended. Connect TikTok again from the project settings.';

/**
 * A usable access token, refreshed when needed. Never throws for TikTok problems: the answer says why
 * TikTok cannot be used, so the workflow can hold the post with that reason.
 */
export async function getTikTokToken(fetchImpl: Fetch = fetch, now = Date.now()): Promise<TikTokToken> {
  const envToken = (): TikTokToken =>
    config.tiktok.accessToken
      ? { accessToken: config.tiktok.accessToken, source: 'env', username: null, expiresAt: null }
      : { accessToken: null, source: 'none', username: null, expiresAt: null, reason: 'no TikTok account is connected' };

  return withTransaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    let stored = await load(tx);
    const seed = config.tiktok.refreshToken ? fingerprint(config.tiktok.refreshToken) : null;

    // A new TIKTOK_REFRESH_TOKEN in .env starts (or replaces) the stored connection.
    if (seed && stored?.seed !== seed && hasClient() && !config.demoMode) {
      try {
        const grant = await tokenRequest(fetchImpl, { grant_type: 'refresh_token', refresh_token: config.tiktok.refreshToken });
        await save(tx, grant, { username: await readUsername(fetchImpl, grant.access_token), seed });
        stored = await load(tx);
      } catch (err) {
        if (!stored) return { ...envToken(), reason: (err as Error).message };
      }
    }
    if (!stored) return envToken();

    const result = (t: StoredToken): TikTokToken => ({ accessToken: t.accessToken, source: 'stored', username: t.username, expiresAt: iso(t.expiresAt) });
    // Demo mode never calls TikTok, so it never refreshes either.
    if (fresh(stored, now) || config.demoMode) return result(stored);

    if (!stored.refreshToken || !hasClient()) {
      return alive(stored, now) ? result(stored) : { ...result(stored), accessToken: null, reason: RECONNECT };
    }
    try {
      const grant = await tokenRequest(fetchImpl, { grant_type: 'refresh_token', refresh_token: stored.refreshToken });
      await save(tx, grant, { username: stored.username, seed: null, previousRefresh: stored.refreshToken });
      return result((await load(tx))!);
    } catch (err) {
      const error = err as TikTokError;
      await recordError(tx, error.message);
      // A passing TikTok outage must not stop a token that still works.
      if (!error.permanent && alive(stored, now)) return result(stored);
      return { ...result(stored), accessToken: null, reason: error.permanent ? `${RECONNECT} (${error.message})` : error.message };
    }
  });
}

export async function getTikTokStatus(): Promise<TikTokStatus> {
  const canConnect = hasClient() && Boolean(config.tiktok.redirectUri) && Boolean(config.sessionSecret);
  const stored = await load(getPool());
  const lastError = stored?.lastError ?? null;
  if (stored) {
    const now = Date.now();
    const usable = stored.refreshToken ? !stored.refreshExpiresAt || stored.refreshExpiresAt.getTime() > now : alive(stored, now);
    return { connected: usable, username: stored.username, reconnectBy: iso(stored.refreshExpiresAt), canConnect, source: 'stored', lastError };
  }
  if (config.tiktok.accessToken) {
    return { connected: true, username: null, reconnectBy: null, canConnect, source: 'env', lastError };
  }
  return { connected: false, username: null, reconnectBy: null, canConnect, source: 'none', lastError };
}

export async function disconnectTikTok(): Promise<void> {
  await query('DELETE FROM integration_tokens WHERE provider = $1', [PROVIDER]);
}

// --- OAuth (dashboard "connect" button) ---------------------------------------

function stateSignature(payload: string): Buffer {
  return createHmac('sha256', config.sessionSecret).update(`tiktok-oauth:${payload}`).digest();
}

export function createOAuthState(now = Date.now()): string {
  const payload = `${now}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${stateSignature(payload).toString('base64url')}`;
}

export function isOAuthStateValid(state: string, now = Date.now()): boolean {
  const parts = String(state).split('.');
  if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || !config.sessionSecret) return false;
  const given = Buffer.from(parts[2], 'base64url');
  const expected = stateSignature(`${parts[0]}.${parts[1]}`);
  const age = now - Number(parts[0]);
  return given.length === expected.length && timingSafeEqual(given, expected) && age >= 0 && age < STATE_MAX_AGE_MS;
}

/** What is missing before the dashboard can start the connection, in Arabic for the owner. */
export function connectBlocker(): { en: string; ar: string } | null {
  if (!hasClient()) {
    return { en: 'Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in .env first.', ar: 'لازم TIKTOK_CLIENT_KEY و TIKTOK_CLIENT_SECRET يتحطوا في ملف .env الأول.' };
  }
  if (!config.tiktok.redirectUri) {
    return { en: 'Set TIKTOK_REDIRECT_URI in .env to the public https address of /api/integrations/tiktok/callback.', ar: 'لازم TIKTOK_REDIRECT_URI يتحط في ملف .env (اللينك العام بتاع /api/integrations/tiktok/callback).' };
  }
  if (!config.sessionSecret) return { en: 'Set SESSION_SECRET in .env first.', ar: 'لازم SESSION_SECRET يتحط في ملف .env الأول.' };
  return null;
}

export function authorizeUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_key: config.tiktok.clientKey,
    scope: TIKTOK_SCOPES.join(','),
    response_type: 'code',
    redirect_uri: config.tiktok.redirectUri,
    state,
  }).toString();
  return url.href;
}

/** Exchanges the code TikTok sent back and stores the connection. Throws with a short reason. */
export async function completeOAuth(code: string, fetchImpl: Fetch = fetch): Promise<string | null> {
  const grant = await tokenRequest(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: config.tiktok.redirectUri });
  const username = await readUsername(fetchImpl, grant.access_token);
  await withTransaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    // Keep the .env seed fingerprint so an unchanged TIKTOK_REFRESH_TOKEN does not override this connection.
    const seed = config.tiktok.refreshToken ? fingerprint(config.tiktok.refreshToken) : null;
    await save(tx, grant, { username, seed });
  });
  return username;
}
