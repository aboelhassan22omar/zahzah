import type { IncomingMessage, ServerResponse } from 'node:http';
import { hasServiceToken } from '../auth/session.js';
import {
  authorizeUrl,
  completeOAuth,
  connectBlocker,
  createOAuthState,
  disconnectTikTok,
  getTikTokStatus,
  getTikTokToken,
  isOAuthStateValid,
} from '../integrations/tiktok.js';
import { HttpError, type Route } from './http.js';

export const TIKTOK_CALLBACK_PATH = '/api/integrations/tiktok/callback';

/** Behind the normal login (session or service token). */
export const integrationRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/integrations/tiktok',
    handler: async () => getTikTokStatus(),
  },
  {
    // Only n8n reads the token itself; the dashboard never needs it.
    method: 'GET',
    path: '/api/integrations/tiktok/token',
    handler: async ({ req }) => {
      if (!hasServiceToken(req)) throw new HttpError(403, 'Only the automations can read the TikTok token.', { ar: 'الطلب ده مش مسموح.' });
      return getTikTokToken();
    },
  },
  {
    method: 'POST',
    path: '/api/integrations/tiktok/connect',
    handler: async () => {
      const blocker = connectBlocker();
      if (blocker) throw new HttpError(409, blocker.en, { ar: blocker.ar });
      return { url: authorizeUrl(createOAuthState()) };
    },
  },
  {
    method: 'DELETE',
    path: '/api/integrations/tiktok',
    handler: async () => {
      await disconnectTikTok();
      return getTikTokStatus();
    },
  },
];

/**
 * TikTok sends the owner's browser back here after "connect". Public (the browser may arrive on the
 * tunnel address without the dashboard cookie); the signed, 15-minute `state` proves we started it.
 * Always answers with a redirect to the dashboard, which shows the result.
 */
export async function handleTikTokCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  let outcome = 'failed';
  if (url.searchParams.get('error')) {
    outcome = 'cancelled';
  } else if (code && isOAuthStateValid(state)) {
    try {
      await completeOAuth(code);
      outcome = 'connected';
    } catch (err) {
      console.error('[tiktok] connecting failed:', (err as Error).message);
    }
  }
  res.writeHead(302, { Location: `/?tiktok=${outcome}`, 'Cache-Control': 'no-store' });
  res.end();
}
