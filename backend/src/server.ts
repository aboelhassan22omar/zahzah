import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureOwner } from './auth/owner.js';
import { hasServiceToken, hasValidSession, isSameOriginRequest } from './auth/session.js';
import { config } from './config/env.js';
import { migrateWithRetry } from './db/migrate.js';
import { ensureFirstProject } from './repo/firstProject.js';
import { CONTENT_REMOVED_MARKER, CONTENT_RESET_MARKER, refillQueue, resetContentOnce } from './repo/contentReset.js';
import { closePool, isDatabaseUp, query } from './db/pool.js';
import { serveMedia } from './media/staticMedia.js';
import { renderMissingAssets, whenRendersFinish } from './repo/media.js';
import { authRoutes } from './routes/authRoutes.js';
import { HttpError, matchRoute, readJsonBody, sendError, sendJson, type Route } from './routes/http.js';
import { handleTikTokCallback, integrationRoutes, TIKTOK_CALLBACK_PATH } from './routes/integrationRoutes.js';
import { intelRoutes } from './routes/intelRoutes.js';
import { botRoutes } from './routes/botRoutes.js';
import { insightsRoutes } from './routes/insightsRoutes.js';
import { startInsightsSchedule } from './insights/index.js';
import { serviceRoutes } from './routes/serviceRoutes.js';
import { stateRoutes } from './routes/stateRoutes.js';
import { startStoreSync } from './store/storeCatalog.js';
import { startCompetitorRadarSchedule } from './intel/competitorRadar.js';
import { importRealPhotos } from './store/realPhotos.js';
import { importRealVideos } from './store/realVideos.js';
import { receiveStoreOrder, STORE_ORDERS_PATH } from './store/storeOrders.js';
import { checkFfmpegAvailable } from './video/videoBuilderService.js';

const privateRoutes: Route[] = [...stateRoutes, ...serviceRoutes, ...integrationRoutes, ...intelRoutes, ...botRoutes, ...insightsRoutes];

async function healthPayload() {
  return {
    status: 'ok',
    service: '@growth-command/services',
    demoMode: config.demoMode,
    aiDemoMode: config.aiDemoMode,
    database: (await isDatabaseUp()) ? 'up' : 'down',
    port: config.port,
    ffmpegAvailable: checkFfmpegAvailable(),
    models: { text: config.geminiTextModel, geminiImage: config.geminiImageModel, ...(config.anthropicApiKey ? { claude: config.claudeModel } : {}) },
    timestamp: new Date().toISOString(),
  };
}

/** Session cookie (dashboard) or service token (n8n). */
async function authorize(req: IncomingMessage, method: string): Promise<void> {
  if (hasServiceToken(req)) return;
  if (!(await hasValidSession(req))) throw new HttpError(401, 'Please log in first.', { ar: 'سجّل الدخول الأول.' });
  if (method !== 'GET' && !isSameOriginRequest(req)) {
    throw new HttpError(403, 'Cross-origin requests are not allowed.', { ar: 'الطلب ده مش مسموح.' });
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method?.toUpperCase() ?? 'GET';
  const urlPath = (req.url ?? '/').split('?')[0];

  if (method === 'GET' && urlPath === '/health') {
    sendJson(res, 200, await healthPayload());
    return;
  }
  if (await serveMedia(req, res, urlPath)) return;
  if (method === 'GET' && urlPath === TIKTOK_CALLBACK_PATH) {
    await handleTikTokCallback(req, res);
    return;
  }

  // The online store sends new orders with its own secret (STORE_WEBHOOK_SECRET), not a login.
  if (method === 'POST' && urlPath === STORE_ORDERS_PATH) {
    sendJson(res, 200, await receiveStoreOrder(req, await readJsonBody(req)));
    return;
  }

  const isPublic = urlPath.startsWith('/api/auth/');
  // Unknown /api paths also answer 401, so the API cannot be explored without a login.
  if (!isPublic && urlPath.startsWith('/api/')) await authorize(req, method);

  const match = matchRoute(isPublic ? authRoutes : privateRoutes, method, urlPath);
  if (!match) throw new HttpError(404, 'This address does not exist.', { ar: 'الصفحة دي مش موجودة.' });
  if (match === 'method-mismatch') throw new HttpError(404, `${method} is not supported on this address.`);

  const body = method === 'GET' || match.route.rawBody ? {} : await readJsonBody(req);
  sendJson(res, 200, await match.route.handler({ req, res, params: match.params, body }));
}

export function createServicesServer(): Server {
  return http.createServer((req, res) => {
    handle(req, res).catch((err) => sendError(res, err));
  });
}

async function start(): Promise<void> {
  await migrateWithRetry();
  await ensureOwner();
  await ensureFirstProject();
  // Owner, 2026-12-12: everything prepared so far is deleted once (posts, reels, stories and their media
  // files) and the week is made again by the current code right after start. Real data only.
  // Owner, 2026-12-18: posts and videos are off, and every post made so far is deleted once more (same rules).
  const reset = config.demoMode
    ? undefined
    : await resetContentOnce(undefined, config.contentEngine ? CONTENT_RESET_MARKER : CONTENT_REMOVED_MARKER).catch((err) => {
        console.error('[content] the one-time reset failed, it runs again on the next start:', err);
        return undefined;
      });
  // The online stores (projects.store_url): products for the bot, now and every 30 minutes.
  startStoreSync();
  // Competitor radar: Gemini + Google Search, weekly (Saturday 10:00 Cairo), one project at a time.
  startCompetitorRadarSchedule();
  // Read-only insights: daily report 19:30 Cairo, incidents, weekly competitor scout (insights/index.ts).
  startInsightsSchedule();
  // The owner's real product photos (assets/brands/<slug>/real-photos) join the library once.
  await importRealPhotos().catch((err) => console.error('[library] real photos:', (err as Error).message));
  // Their cleaned real videos (assets/brands/<slug>/real-videos): for the bot only, like the photos.
  await importRealVideos().catch((err) => console.error('[library] real videos:', (err as Error).message));
  if (config.contentEngine) {
    // In the background: posts waiting for their picture or video get it.
    renderMissingAssets()
      .then((n) => n && console.log(`[media] drawing ${n} missing post images and videos`))
      .catch((err) => console.error('[media] could not list missing images:', err));
  } else {
    // Owner, 2026-12-18: posts and videos are off. The posting run (wf-01) stays stopped on every start,
    // so nothing is made or published; the posts already prepared stay in the database untouched.
    await query(`UPDATE workflow_settings SET is_active = FALSE WHERE id = 'wf-01' AND is_active`)
      .then((r) => r.length >= 0 && console.log('[content] posts and videos are off (CONTENT_ENGINE is not on)'))
      .catch((err) => console.error('[content] could not stop the posting run:', err));
  }
  if (reset?.ran && config.contentEngine) {
    void refillQueue().catch((err) => console.error('[content] refill after the reset failed:', err));
  }
  if (!config.serviceToken) console.warn('[auth] SERVICE_TOKEN is not set: n8n cannot call this backend.');

  const server = createServicesServer();
  server.listen(config.port, () => {
    console.log(
      `[services] listening on http://localhost:${config.port} (demoMode=${config.demoMode}, aiDemoMode=${config.aiDemoMode})`
    );
  });

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[services] ${signal}: finishing open requests...`);
    // Docker kills the container after 10 s.
    setTimeout(() => process.exit(0), 8_000).unref();
    server.close(async () => {
      await whenRendersFinish();
      await closePool();
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  start().catch((err) => {
    console.error('[services] could not start:', err);
    process.exit(1);
  });
}
