import type { IncomingMessage } from 'node:http';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_CLIENT = 5;
/** Backstop for clients that rotate or spoof their address. */
const MAX_FAILURES_TOTAL = 100;

let failures = new Map<string, number[]>();

function recent(key: string, now: number): number[] {
  return (failures.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
}

export function clientAddress(req: IncomingMessage): string {
  // The last entry is the one our own nginx appended; earlier ones are client-supplied.
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
}

/** Seconds to wait, or 0 when a login attempt is allowed. */
export function loginRetryAfter(client: string, now = Date.now()): number {
  const oldestBlocking = (list: number[], limit: number) =>
    list.length >= limit ? Math.ceil((list[list.length - limit] + WINDOW_MS - now) / 1000) : 0;
  return Math.max(
    oldestBlocking(recent(client, now), MAX_FAILURES_PER_CLIENT),
    oldestBlocking(recent('*', now), MAX_FAILURES_TOTAL)
  );
}

/** Counted before the password is checked so parallel guesses cannot slip through. */
export function recordLoginAttempt(client: string, now = Date.now()): void {
  for (const [key, list] of failures) {
    if (now - list[list.length - 1] >= WINDOW_MS) failures.delete(key);
  }
  for (const key of [client, '*']) failures.set(key, [...recent(key, now), now]);
}

export function clearLoginFailures(client: string): void {
  const own = failures.get(client)?.length ?? 0;
  failures.delete(client);
  const rest = (failures.get('*') ?? []).slice(0, -own || undefined);
  if (rest.length > 0) failures.set('*', rest);
  else failures.delete('*');
}

export function resetLoginThrottle(): void {
  failures = new Map();
}
