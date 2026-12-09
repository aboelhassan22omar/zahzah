import { loadOwner, verifyPassword } from '../auth/owner.js';
import { createSessionToken, hasValidSession, isSameOriginRequest, sessionCookieHeader } from '../auth/session.js';
import { clearLoginFailures, clientAddress, loginRetryAfter, recordLoginAttempt } from '../auth/throttle.js';
import { HttpError, type Route } from './http.js';

// Same cost as a real check when no owner exists yet.
const DUMMY_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(64)}`;

/** Public routes: no session needed. */
export const authRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/auth/login',
    handler: async ({ req, res, body }) => {
      if (!isSameOriginRequest(req)) throw new HttpError(403, 'Cross-origin requests are not allowed.', { ar: 'الطلب ده مش مسموح.' });
      const { password } = body;
      if (typeof password !== 'string' || !password || password.length > 1024) {
        throw new HttpError(400, 'Enter your password.', { ar: 'اكتب الباسورد.' });
      }
      const client = clientAddress(req);
      const retryAfter = loginRetryAfter(client);
      if (retryAfter > 0) {
        const minutes = Math.ceil(retryAfter / 60);
        throw new HttpError(429, `Too many failed logins. Try again in ${minutes} minutes.`, {
          ar: `جربت كتير. استنى ${minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتين' : `${minutes} ${minutes <= 10 ? 'دقايق' : 'دقيقة'}`} وجرّب تاني.`,
          headers: { 'Retry-After': String(retryAfter) },
        });
      }
      recordLoginAttempt(client);
      const owner = await loadOwner();
      const passwordMatches = await verifyPassword(password, owner?.passwordHash ?? DUMMY_HASH);
      if (!owner || !passwordMatches) throw new HttpError(401, 'Wrong password.', { ar: 'الباسورد غلط.' });
      clearLoginFailures(client);
      res.setHeader('Set-Cookie', sessionCookieHeader(req, createSessionToken(owner)));
      return { ok: true };
    },
  },
  {
    method: 'POST',
    path: '/api/auth/logout',
    handler: async ({ req, res }) => {
      if (!isSameOriginRequest(req)) throw new HttpError(403, 'Cross-origin requests are not allowed.', { ar: 'الطلب ده مش مسموح.' });
      res.setHeader('Set-Cookie', sessionCookieHeader(req, ''));
      return { ok: true };
    },
  },
  {
    method: 'GET',
    path: '/api/auth/me',
    handler: async ({ req }) => ({ authenticated: await hasValidSession(req).catch(() => false) }),
  },
];
