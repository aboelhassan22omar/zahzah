/**
 * API tests against a throwaway database (`growth_command_test`) on the configured Postgres server.
 * The main database is never opened. Run with `npm run test:api`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import dotenv from 'dotenv';
import pg from 'pg';
import type { BootstrapState } from './repo/domain.js';

const TEST_DATABASE = 'growth_command_test';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// --- Environment: must be set before config/env.ts is imported (hence the dynamic imports below).
const fileEnv = fs.existsSync(path.join(repoRoot, '.env'))
  ? dotenv.parse(fs.readFileSync(path.join(repoRoot, '.env')))
  : {};
const testUrl = new URL(
  process.env.TEST_DATABASE_URL || fileEnv.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/postgres'
);
// The compose file publishes Postgres on POSTGRES_PORT, whatever an older DATABASE_URL says.
if (!process.env.TEST_DATABASE_URL) testUrl.port = fileEnv.POSTGRES_PORT || '5433';
const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';
testUrl.pathname = `/${TEST_DATABASE}`;

const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-api-test-'));
const OWNER = { email: 'owner@test.local', password: 'correct horse battery staple' };
Object.assign(process.env, {
  DATABASE_URL: testUrl.href,
  DEMO_MODE: 'true',
  AI_DEMO_MODE: 'true',
  CONTENT_ENGINE: 'on',
  ANTHROPIC_API_KEY: '',
  GEMINI_API_KEY: '',
  S3_BUCKET: '',
  PUBLIC_MEDIA_BASE_URL: '',
  MEDIA_OUTPUT_DIR: mediaDir,
  OWNER_EMAIL: OWNER.email,
  OWNER_PASSWORD: OWNER.password,
  SESSION_SECRET: 'test-session-secret',
  SERVICE_TOKEN: 'test-service-token',
  WHATSAPP_VERIFY_TOKEN: 'test-verify-token',
  TIKTOK_CLIENT_KEY: '',
  TIKTOK_CLIENT_SECRET: '',
  TIKTOK_REDIRECT_URI: '',
  TIKTOK_REFRESH_TOKEN: '',
  TIKTOK_ACCESS_TOKEN: '',
  // Approving a media buyer change nudges n8n: nothing listens here.
  N8N_INTERNAL_URL: 'http://127.0.0.1:9',
});

const { config } = await import('./config/env.js');
const { migrate, sqlDir } = await import('./db/migrate.js');
const { closePool, query } = await import('./db/pool.js');
const { ensureOwner, loadOwner } = await import('./auth/owner.js');
const { createSessionToken } = await import('./auth/session.js');
const { resetLoginThrottle } = await import('./auth/throttle.js');
const { whenRendersFinish } = await import('./repo/media.js');
const { seasonFor } = await import('./repo/contentEngine.js');
const { addDays, cairoDay } = await import('./repo/time.js');
const { createServicesServer } = await import('./server.js');

const server = createServicesServer();
let base = '';
let cookie = '';

interface Reply<T = any> {
  status: number;
  headers: Headers;
  body: T;
}

async function call<T = any>(
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = { Cookie: cookie }
): Promise<Reply<T>> {
  const response = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: (await response.json()) as T };
}

/** A mutation that must succeed; checks that the complete state comes back. */
async function mutate(method: string, url: string, body: unknown = {}): Promise<BootstrapState & Record<string, any>> {
  const reply = await call(method, url, body);
  assert.equal(reply.status, 200, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
  for (const key of STATE_KEYS) assert.ok(key in reply.body, `${url} response lacks ${key}`);
  return reply.body;
}

async function rejected(method: string, url: string, status: number, body: unknown = {}): Promise<string> {
  const reply = await call(method, url, body);
  assert.equal(reply.status, status, `${method} ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`);
  assert.equal(typeof reply.body.error, 'string');
  assert.equal(typeof reply.body.message, 'string');
  return reply.body.message;
}

const state = async () => (await call<BootstrapState>('GET', '/api/bootstrap')).body;

const STATE_KEYS = [
  'owner', 'projects', 'snapshots', 'campaigns', 'leads', 'posts', 'workflows', 'workflowRuns',
  'notifications', 'competitors', 'weeklyReports', 'buyerActions', 'library', 'rollingBufferDaysReady', 'storeOrders', 'competitorRadar',
];
const MISSING_ID = '99999999-9999-4999-8999-999999999999';

before(async () => {
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await admin.end();
  await migrate();
  await ensureOwner();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await whenRendersFinish();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await closePool();
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
  await admin.end();
  fs.rmSync(mediaDir, { recursive: true, force: true });
});

// --- Database ------------------------------------------------------------------

test('backend/sql is an exact copy of /database', () => {
  for (const file of ['schema.sql', 'seed.sql']) {
    assert.ok(
      fs.readFileSync(path.join(sqlDir, file)).equals(fs.readFileSync(path.join(repoRoot, 'database', file))),
      `${file} differs: run "npm run sync" in /backend`
    );
  }
});

test('migrating twice neither duplicates nor resurrects nor overwrites rows', async () => {
  const count = async () =>
    (await query(`SELECT (SELECT COUNT(*) FROM content_posts) AS posts, (SELECT COUNT(*) FROM whatsapp_leads) AS leads,
                         (SELECT COUNT(*) FROM automation_runs) AS runs, (SELECT COUNT(*) FROM competitors) AS competitors`))[0];
  const original = await count();
  const [removed] = await query('DELETE FROM competitors WHERE id = (SELECT id FROM competitors LIMIT 1) RETURNING *');
  await query(`UPDATE projects SET public_price_summary = 'edited by owner' WHERE slug = 'nile-roast'`);
  await migrate();
  assert.deepEqual(await count(), { ...original, competitors: original.competitors - 1 });
  const [nile] = await query(`SELECT public_price_summary FROM projects WHERE slug = 'nile-roast'`);
  assert.equal(nile.public_price_summary, 'edited by owner');
  assert.ok(removed.id);
});

// --- Auth ----------------------------------------------------------------------

test('everything private answers 401 without a login', async () => {
  for (const [method, url] of [
    ['GET', '/api/bootstrap'],
    ['POST', '/api/projects'],
    ['PATCH', `/api/content-posts/${MISSING_ID}`],
    ['POST', '/api/automations/wf-01/run'],
    ['POST', '/api/copy/generate'],
    ['POST', '/api/media/tts'],
    ['GET', '/api/does-not-exist'],
  ]) {
    const reply = await call(method, url, method === 'GET' ? undefined : {}, {});
    assert.equal(reply.status, 401, `${method} ${url}`);
  }
  assert.equal((await call('GET', '/health', undefined, {})).status, 200);
  assert.deepEqual((await call('GET', '/api/auth/me', undefined, {})).body, { authenticated: false });
});

test('login sets a hardened cookie; tampered, expired and logged-out sessions are refused', async () => {
  assert.equal((await call('POST', '/api/auth/login', { email: OWNER.email, password: 'nope' }, {})).status, 401);
  assert.equal((await call('POST', '/api/auth/login', {}, {})).status, 400);
  assert.equal((await call('POST', '/api/auth/login', { email: { $ne: '' }, password: ['x'] }, {})).status, 400);

  const login = await call('POST', '/api/auth/login', { password: OWNER.password }, {});
  assert.equal(login.status, 200);
  assert.deepEqual(login.body, { ok: true });
  const setCookie = login.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /^orbit_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/);
  cookie = setCookie.split(';')[0];
  assert.deepEqual((await call('GET', '/api/auth/me')).body, { authenticated: true });

  const https = await call('POST', '/api/auth/login', OWNER, { 'X-Forwarded-Proto': 'https' });
  assert.match(https.headers.get('set-cookie') ?? '', /; Secure/);

  const last = cookie.at(-2);
  const tampered = `${cookie.slice(0, -2)}${last === 'A' ? 'B' : 'A'}${cookie.at(-1)}`;
  assert.equal((await call('GET', '/api/bootstrap', undefined, { Cookie: tampered })).status, 401);
  const owner = (await loadOwner())!;
  const expired = createSessionToken(owner, Date.now() - 8 * 24 * 3600 * 1000);
  assert.equal((await call('GET', '/api/bootstrap', undefined, { Cookie: `orbit_session=${expired}` })).status, 401);
  const extended = expired.split('.').with(1, String(Math.floor(Date.now() / 1000) + 9999)).join('.');
  assert.equal((await call('GET', '/api/bootstrap', undefined, { Cookie: `orbit_session=${extended}` })).status, 401);

  const logout = await call('POST', '/api/auth/logout', {});
  assert.match(logout.headers.get('set-cookie') ?? '', /orbit_session=;.*Max-Age=0/);
});

test('repeated failures are throttled per client, also when sent in parallel', async () => {
  const attempt = (ip: string, password = 'wrong') =>
    call('POST', '/api/auth/login', { email: OWNER.email, password }, { 'X-Forwarded-For': `1.2.3.4, ${ip}` });
  const replies = await Promise.all(Array.from({ length: 12 }, () => attempt('10.0.0.1')));
  const statuses = replies.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 401).length, 5);
  assert.equal(statuses.filter((s) => s === 429).length, 7);
  const blocked = await attempt('10.0.0.1', OWNER.password);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal((await attempt('10.0.0.2', OWNER.password)).status, 200);
  resetLoginThrottle();
});

test('the service token opens the API, a wrong one does not', async () => {
  assert.equal((await call('GET', '/api/bootstrap', undefined, { 'X-Service-Token': 'test-service-token' })).status, 200);
  assert.equal((await call('GET', '/api/bootstrap', undefined, { 'X-Service-Token': 'test-service-tokem' })).status, 401);
  assert.equal((await call('GET', '/api/bootstrap', undefined, { 'X-Service-Token': '' })).status, 401);
  const configured = config.serviceToken;
  config.serviceToken = '';
  assert.equal((await call('GET', '/api/bootstrap', undefined, { 'X-Service-Token': '' })).status, 401);
  config.serviceToken = configured;
});

test('cross-origin mutations with the cookie are rejected and no CORS header is sent', async () => {
  const url = '/api/notifications/read-all';
  const host = new URL(base).host;
  const send = (headers: Record<string, string>) => call('POST', url, {}, { Cookie: cookie, ...headers });
  assert.equal((await send({ Origin: 'https://evil.example' })).status, 403);
  assert.equal((await send({ Origin: 'null' })).status, 403);
  assert.equal((await send({ Origin: `http://${host.split(':')[0]}:1` })).status, 403);
  const same = await send({ Origin: `http://${host}` });
  assert.equal(same.status, 200);
  assert.equal(same.headers.get('access-control-allow-origin'), null);
  const preflight = await fetch(base + url, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  assert.notEqual(preflight.status, 204);
});

test('bodies are limited, parsed strictly, and errors never leak internals', async () => {
  const raw = (body: string) =>
    fetch(`${base}/api/projects`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body });
  assert.equal((await raw('{oops')).status, 400);
  assert.equal((await raw('[1]')).status, 400);
  assert.equal((await raw(JSON.stringify({ name: 'x'.repeat(1_100_000) }))).status, 413);
  await rejected('POST', '/api/nope', 404);
  await rejected('PATCH', "/api/content-posts/1'%20OR%201=1--", 404);

  const realQuery = pg.Pool.prototype.query;
  const realError = console.error;
  console.error = () => undefined;
  pg.Pool.prototype.query = (() => Promise.reject(new Error('relation "secret_table" does not exist'))) as any;
  const broken = await call('GET', '/api/bootstrap', undefined, { 'X-Service-Token': 'test-service-token' });
  pg.Pool.prototype.query = realQuery;
  console.error = realError;
  assert.equal(broken.status, 500);
  assert.doesNotMatch(JSON.stringify(broken.body), /secret_table|at /);
});

// --- Bootstrap -----------------------------------------------------------------

test('bootstrap matches the dashboard shapes and the demo content is complete', async () => {
  const s = await state();
  assert.deepEqual(Object.keys(s).sort(), [...STATE_KEYS].sort());
  assert.equal(s.owner.email, OWNER.email);
  assert.ok(!('passwordHash' in s.owner));
  assert.deepEqual(s.projects.map((p) => p.slug), ['pocket-pager', 'nile-roast']);

  const today = cairoDay();
  for (const project of s.projects) {
    const days = s.snapshots.filter((x) => x.projectId === project.id && x.platform === 'tiktok').map((x) => x.snapshotDate);
    assert.equal(days.length, 60);
    assert.equal(days.at(-1), today);
    assert.equal(s.rollingBufferDaysReady[project.id], 7);
    const queue = s.posts.filter((p) => p.projectId === project.id && p.status === 'scheduled');
    assert.ok(queue.some((p) => p.approvalStatus === 'approved') && queue.some((p) => p.approvalStatus === 'pending_review'));
    assert.ok(s.posts.some((p) => p.projectId === project.id && p.status === 'published' && p.views > 0 && p.engagement > 0));
    assert.equal(s.weeklyReports.filter((r) => r.projectId === project.id).length, 1);
  }
  assert.equal(s.leads.filter((l) => l.projectId === s.projects[0].id).length, 70);
  assert.equal(s.leads.filter((l) => l.projectId === s.projects[1].id).length, 35);
  const waiting = s.leads.filter((l) => l.needsHuman);
  assert.equal(waiting.length, 3);
  for (const lead of waiting) {
    const minutes = (Date.now() - Date.parse(lead.createdAt)) / 60_000;
    assert.ok(minutes > 5 && minutes < 60, `${lead.customerName} waits ${minutes} min`);
  }
  assert.ok(s.leads.every((l) => ['deterministic_bot', 'claude_ai'].includes(l.handledBy)));
  assert.deepEqual(s.workflows.map((w) => w.id), ['wf-01', 'wf-02', 'wf-03', 'wf-04', 'wf-05', 'wf-06']);
  assert.ok(s.workflows.filter((w) => !['wf-05', 'wf-06'].includes(w.id)).every((w) => w.lastRunAt && w.successRate > 90 && w.avgDurationMs > 0 && !('runWebhook' in w)));
  assert.ok(Array.isArray(s.buyerActions));
  assert.deepEqual(s.projects.map((p) => [p.mediaBuyerMode, p.adMonthlyBudgetEgp]), [['suggest', 25000], ['suggest', 12000]]);
  assert.ok(s.workflowRuns.every((r) => r.summary && /^wf-0[1-4]$/.test(r.workflowId)));
  assert.ok(s.competitors.every((c) => c.whatTheyHaveAr.length && c.topViralVideo.views && c.aiUpgradeRecommendations.length));

  // Dates stay plain, timestamps are ISO, money is a number.
  assert.match(s.campaigns[0].startDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(s.posts[0].scheduledFor, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.equal(typeof s.campaigns[0].totalSpendEgp, 'number');
});

test('the seed quotes no product price except the public price summary', async () => {
  const s = await state();
  const text = JSON.stringify([s.posts, s.leads, s.competitors, s.notifications, s.weeklyReports]);
  for (const stale of ['499', '799', '899', '1,490', '1,950', '2,400', '2,790', '780', '660', '720', '890']) {
    assert.doesNotMatch(text, new RegExp(`(^|[^\\d,])${stale}\\+? ?(EGP|ج\\.م|جنيه)`), stale);
  }
  assert.match(s.projects[0].publicPriceSummary ?? '', /1,200 ج\.م/);
  for (const p of s.projects) assert.doesNotMatch(p.autoLearnedBestHook ?? '', /\dx|%/, 'no unmeasured claim');
});

test('WhatsApp seller: answers from the facts, remembers the conversation and closes the sale', async () => {
  const pp = (await state()).projects.find((p) => p.slug === 'pocket-pager')!;
  await mutate('PATCH', `/api/projects/${pp.id}/channels`, {
    salesFacts: 'مناسب للكافيه الصغير بفرع واحد وللسلاسل الكبيرة.\nالعميل مش محتاج ينزل أي تطبيق.\nالتشغيل بياخد حوالي 5 دقايق.',
    publicPriceSummary: 'الباقة الأساسية 1,200 ج.م في الشهر',
  });
  const phone = '+201099990001';
  const say = async (messageText: string) => {
    const reply = await call('POST', '/api/whatsapp/reply', { projectId: pp.id, projectName: 'Pocket Pager', fromPhone: phone, messageText });
    assert.equal(reply.status, 200);
    return reply.body;
  };
  const first = await say('عندي كافيه ب فرع واحد بس صغير ينفع معايا دا ولا لا');
  assert.match(first.replyText, /مناسب للكافيه الصغير/);
  assert.match(first.replyText, /1,200 ج\.م/);
  assert.match(first.replyText, /تحب نبدأ معاك/);
  assert.doesNotMatch(first.replyText, /Pocket Pager|ابعت 1 للأسعار/);
  const app = await say('هو العميل محتاج تطبيق؟');
  assert.match(app.replyText, /مش محتاج ينزل أي تطبيق/);
  const yes = await say('ايوه يلا');
  assert.match(yes.replyText, /اسم المكان والمنطقة/);
  assert.equal(yes.dealReady, false);
  const done = await say('كافيه النخلة في المعادي');
  assert.equal(done.dealReady, true);
  assert.match(done.replyText, /مبروك/);
  const [{ n }] = await query(`SELECT COUNT(*) AS n FROM whatsapp_messages WHERE phone = $1`, [phone]);
  assert.equal(n, 8, 'four messages in, four replies out');
  // Another customer starts fresh.
  const other = await call('POST', '/api/whatsapp/reply', { projectId: pp.id, fromPhone: '+201099990002', messageText: 'اهلا' });
  assert.match(other.body.replyText, /1️⃣/);
});

test('brand kit: colours and one style per project; a change sends the waiting posts back to be drawn', async () => {
  const pp = (await state()).projects.find((p) => p.slug === 'pocket-pager')!;
  assert.equal(pp.brandStyle, 'deep');
  await rejected('PATCH', `/api/projects/${pp.id}/channels`, 400, { brandStyle: 'neon' });
  await rejected('PATCH', `/api/projects/${pp.id}/channels`, 400, { brandAccent: 'yellow' });
  await query(`UPDATE content_posts SET asset_url = '/media/x.jpg' WHERE project_id = $1 AND status <> 'published'`, [pp.id]);
  const s = await mutate('PATCH', `/api/projects/${pp.id}/channels`, { brandColor: '#E0141E', brandAccent: '#FACC15', brandStyle: 'paper' });
  const saved = s.projects.find((p) => p.id === pp.id)!;
  assert.deepEqual([saved.brandColor, saved.brandAccent, saved.brandStyle], ['#E0141E', '#FACC15', 'paper']);
  const [{ waiting }] = await query(`SELECT COUNT(*) FILTER (WHERE asset_url = '/media/x.jpg') AS waiting FROM content_posts WHERE project_id = $1 AND status <> 'published'`, [pp.id]);
  assert.equal(waiting, 0, 'unpublished posts are drawn again in the new look');
  await whenRendersFinish();
});

test('every demo text the owner reads is Arabic (owner, 2026-12-08)', async () => {
  const s = await state();
  const shown = JSON.stringify([
    s.owner.fullName,
    s.posts.map((p) => [p.title, p.caption, p.hashtags, p.ctaText, p.visualHeadline, p.visualStyle, p.videoScenes]),
    s.leads.map((l) => [l.customerName, l.sourceAdName, l.lastMessage, l.aiReplySummary, l.humanReason]),
    s.campaigns.map((c) => [c.campaignName, c.performanceNotes]),
    s.notifications.map((n) => [n.titleAr, n.messageAr]),
    s.weeklyReports.map((r) => [r.summaryAr, r.voiceScriptAr, r.topVideoTitle]),
    s.competitors.map((c) => [c.nameAr, c.whatTheyHaveAr, c.whatWeHaveAr]),
    s.buyerActions.map((a) => [a.title, a.reason]),
  ], (_key, value) => value ?? '');
  assert.deepEqual([...new Set(shown.match(/[A-Za-z]{2,}/g) ?? [])], []);
});

test('large JSON is gzipped only when the client accepts it', async () => {
  const get = (encoding: string) =>
    new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      http
        .get(`${base}/api/bootstrap`, { headers: { Cookie: cookie, 'Accept-Encoding': encoding } }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
        })
        .on('error', reject);
    });
  const zipped = await get('gzip, deflate');
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  const plain = await get('identity');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.ok(zipped.body.length * 4 < plain.body.length);
  assert.deepEqual(Object.keys(JSON.parse(gunzipSync(zipped.body).toString())), Object.keys(JSON.parse(plain.body.toString())));
});

// --- Mutations -----------------------------------------------------------------

test('owner profile', async () => {
  const s = await mutate('PATCH', '/api/owner-profile', { fullName: 'Omar', preferredLocale: 'ar', phone: '+20 100 555 0199' });
  assert.equal(s.owner.fullName, 'Omar');
  assert.equal(s.owner.preferredLocale, 'ar');
  await rejected('PATCH', '/api/owner-profile', 400, { email: 'not-an-email' });
  await rejected('PATCH', '/api/owner-profile', 400, { fullName: '  ' });
  await rejected('PATCH', '/api/owner-profile', 400, { preferredLocale: 'fr' });

  // An email changed in the dashboard survives a restart with the same .env.
  await mutate('PATCH', '/api/owner-profile', { email: 'new@test.local' });
  await ensureOwner();
  assert.equal((await state()).owner.email, 'new@test.local');
  assert.equal((await call('POST', '/api/auth/login', { email: 'new@test.local', password: OWNER.password }, {})).status, 200);
  await mutate('PATCH', '/api/owner-profile', { email: OWNER.email });
});

test('create a project: slug, defaults, first queue day, no invented metrics', async () => {
  await rejected('POST', '/api/projects', 400, { nameAr: 'بدون اسم' });
  await rejected('POST', '/api/projects', 400, { name: 'X', brandColor: 'red' });
  await rejected('POST', '/api/projects', 400, { name: 'X', whatsappNumber: 'call me' });
  const input = {
    name: 'Koshary Lab', nameAr: 'معمل الكشري', industry: 'Restaurants', whatsappNumber: '+201001112223', brandColor: '#FF8800',
    fbPageId: '', igAccountId: '', tiktokHandle: '', postingCadencePerDay: 2, dailyPostsTarget: 1, dailyVideosTarget: 0,
  };
  const s = await mutate('POST', '/api/projects', input);
  const project = s.projects.find((p) => p.id === s.createdProjectId)!;
  assert.equal(project.slug, 'koshary-lab');
  assert.equal(project.dealAlertPhone, '+201001112223');
  assert.equal(project.escalationPhone, '+201005550199');
  assert.equal(project.publicPriceSummary, undefined);
  assert.equal(s.posts.filter((p) => p.projectId === project.id).length, 1);
  assert.equal(s.snapshots.filter((x) => x.projectId === project.id).length, 0);
  const again = await mutate('POST', '/api/projects', input);
  assert.equal(again.projects.find((p) => p.id === again.createdProjectId)!.slug, 'koshary-lab-2');
  const arabic = await mutate('POST', '/api/projects', { ...input, name: 'مطعم', dailyPostsTarget: 0 });
  assert.equal(arabic.projects.find((p) => p.id === arabic.createdProjectId)!.slug, 'project');
});

test('project channels', async () => {
  const id = (await state()).projects[0].id;
  const url = `/api/projects/${id}/channels`;
  const patched = (s: BootstrapState) => s.projects.find((p) => p.id === id)!;
  let p = patched(await mutate('PATCH', url, { fbPageUrl: 'facebook.com/orbit', typingDelayMinSec: 20, dailyPostsTarget: 1 }));
  assert.equal(p.fbPageUrl, 'https://facebook.com/orbit');
  assert.equal(p.typingDelayMinSec, 20);
  assert.equal(p.typingDelayMaxSec, 20, 'max follows min');
  p = patched(await mutate('PATCH', url, { fbPageUrl: '', typingDelayMinSec: 4, typingDelayMaxSec: 11, dailyPostsTarget: 2 }));
  assert.equal(p.fbPageUrl, undefined);
  assert.equal(p.igProfileUrl, 'https://www.instagram.com/pocketpager.eg', 'untouched fields stay');
  await rejected('PATCH', url, 400, { fbPageUrl: 'javascript:alert(1)' });
  await rejected('PATCH', url, 400, { dailyPostsTarget: 50 });
  await rejected('PATCH', url, 400, { avgDealValueEgp: 'a lot' });
  await rejected('PATCH', `/api/projects/${MISSING_ID}/channels`, 404, {});
});

test('next day: targets, pending review, notification, variety, background media', async () => {
  const before = await state();
  const project = before.projects[0];
  const url = `/api/projects/${project.slug}/rolling-queue/next-day`;

  const [first, second] = await Promise.all([call('POST', url, {}), call('POST', url, {})]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409], 'a double click fills one day only');
  const s = (first.status === 200 ? first : second).body as BootstrapState & { createdPostIds: string[] };
  assert.equal(s.createdPostIds.length, 3);
  const created = s.posts.filter((p) => s.createdPostIds.includes(p.id));
  assert.deepEqual(created.map((p) => p.mediaType).sort(), ['image', 'image', 'short_video']);
  assert.ok(created.every((p) => p.approvalStatus === 'pending_review' && p.status === 'scheduled'));
  assert.ok(created.every((p) => cairoDay(new Date(p.scheduledFor)) === addDays(cairoDay(), 7)));
  assert.equal(new Set(created.map((p) => p.title)).size, 3, 'titles of one day differ');
  assert.ok(created.every((p) => p.visualHeadline && p.hashtags.every((t) => t.startsWith('#'))));
  assert.ok(created.find((p) => p.mediaType === 'short_video')!.videoScenes!.every((x) => /^\d+-\d+s: /.test(x)));
  assert.equal(s.rollingBufferDaysReady[project.id], 8);
  assert.equal(s.notifications[0].type, 'buffer_ready');
  assert.equal(s.notifications[0].targetTab, 'content-monitor');

  await whenRendersFinish();
  const rendered = (await state()).posts.filter((p) => s.createdPostIds.includes(p.id));
  for (const post of rendered.filter((p) => p.mediaType === 'image' || (p.assetUrl ?? '') !== '')) {
    assert.match(post.assetUrl ?? '', /^\/media\//);
    const media = await fetch(base + post.assetUrl); // public: Meta fetches it without a login
    assert.equal(media.status, 200);
    assert.match(media.headers.get('content-type') ?? '', /^(image|video)\//);
  }

  // "all" picks the emptiest active project that has a target.
  await query('DELETE FROM content_posts WHERE project_id = $1 AND status = $2', [before.projects[1].id, 'scheduled']);
  const all = await mutate('POST', '/api/projects/all/rolling-queue/next-day');
  const owners = new Set(all.posts.filter((p) => all.createdPostIds.includes(p.id)).map((p) => p.projectId));
  assert.deepEqual([...owners], [before.projects[1].id]);

  await rejected('POST', `/api/projects/${MISSING_ID}/rolling-queue/next-day`, 404);
  await rejected('POST', '/api/projects/project/rolling-queue/next-day', 409);
});

test('a queue day close to an Egyptian season gets seasonal content', () => {
  const name = (day: string, last: boolean) => seasonFor(day, last)?.nameEn;
  assert.equal(name('2027-03-11', false), 'Eid al-Fitr');
  assert.equal(name('2027-03-08', false), 'Eid al-Fitr', 'two days before the holiday');
  assert.equal(name('2027-02-16', true), 'Ramadan');
  assert.equal(name('2027-02-16', false), undefined, 'a long season takes one post a day');
  assert.equal(name('2027-01-13', true), undefined, 'a plain Wednesday');
  assert.equal(name('2027-01-14', true), 'the Thursday and Friday rush');
});

test('edit and approve a post', async () => {
  const s = await state();
  const post = s.posts.find((p) => p.status === 'scheduled' && p.approvalStatus === 'pending_review')!;
  const published = s.posts.find((p) => p.status === 'published')!;
  const find = (x: BootstrapState) => x.posts.find((p) => p.id === post.id)!;
  const edited = find(await mutate('PATCH', `/api/content-posts/${post.id}`, { title: "It's new; DROP TABLE", hashtags: ['a b', '#c'] }));
  assert.equal(edited.title, "It's new; DROP TABLE");
  assert.deepEqual(edited.hashtags, ['#ab', '#c']);
  assert.equal(edited.caption, post.caption);
  assert.equal(find(await mutate('POST', `/api/content-posts/${post.id}/approve`)).approvalStatus, 'approved');
  await rejected('PATCH', `/api/content-posts/${post.id}`, 400, { title: '' });
  await rejected('PATCH', `/api/content-posts/${post.id}`, 400, { hashtags: 'x' });
  await rejected('PATCH', `/api/content-posts/${published.id}`, 409, { title: 'x' });
  await rejected('POST', `/api/content-posts/${MISSING_ID}/approve`, 404);
  await rejected('POST', '/api/content-posts/not-a-uuid/approve', 404);
});

test('regenerate a post: new copy, back to review, note kept, notification', async () => {
  const s = await state();
  const post = s.posts.find((p) => p.status === 'scheduled' && p.approvalStatus === 'approved' && p.mediaType === 'image')!;
  const url = `/api/content-posts/${post.id}/regenerate`;
  const next = await mutate('POST', url, { feedback: 'اذكر التوصيل' });
  const fresh = next.posts.find((p) => p.id === post.id)!;
  assert.notEqual(fresh.title, post.title);
  assert.equal(fresh.approvalStatus, 'pending_review');
  assert.equal(fresh.revisionNote, 'اذكر التوصيل');
  assert.equal(fresh.scheduledFor, post.scheduledFor);
  assert.equal(next.notifications[0].type, 'content_regenerated');
  await whenRendersFinish();
  assert.match((await state()).posts.find((p) => p.id === post.id)!.assetUrl ?? '', /^\/media\//);
  await rejected('POST', `/api/content-posts/${s.posts.find((p) => p.status === 'published')!.id}/regenerate`, 409);
  await query(`UPDATE content_posts SET approval_status = 'regenerating' WHERE id = $1`, [post.id]);
  await rejected('POST', url, 409);
  await rejected('POST', `/api/content-posts/${post.id}/approve`, 409);
  await migrate(); // a restart releases it
  assert.equal((await state()).posts.find((p) => p.id === post.id)!.approvalStatus, 'pending_review');
});

test('campaign notes and WhatsApp leads', async () => {
  const s = await state();
  const campaign = s.campaigns.find((c) => c.projectId === s.projects[0].id)!;
  const noted = await mutate('PATCH', `/api/paid-campaigns/${campaign.id}`, { performanceNotes: 'stop creative B' });
  assert.equal(noted.campaigns.find((c) => c.id === campaign.id)!.performanceNotes, 'stop creative B');
  await rejected('PATCH', `/api/paid-campaigns/${campaign.id}`, 400, {});
  await rejected('PATCH', `/api/paid-campaigns/${MISSING_ID}`, 404, { performanceNotes: '' });

  const lead = {
    projectId: s.projects[0].id, adCampaignId: campaign.id, customerName: 'Test Café', phone: '+201234567890',
    sourceAdName: campaign.campaignName, menuSelection: 'free_text', lastMessage: 'عايز أكلم المدير', aiReplySummary: 'Escalated',
    handledBy: 'deterministic_bot', status: 'new', needsHuman: true, humanReason: 'Asked for a manager', dealReady: false,
  };
  const added = (await mutate('POST', '/api/whatsapp-leads', lead)).leads[0];
  const { id, createdAt, ...stored } = added;
  assert.ok(createdAt);
  assert.deepEqual({ ...stored, dealAlertSentTo: undefined }, { ...lead, dealAlertSentTo: undefined });
  const status = async (value: string) =>
    (await mutate('PATCH', `/api/whatsapp-leads/${id}`, { status: value })).leads.find((l) => l.id === id)!;
  assert.equal((await status('qualified')).needsHuman, true);
  assert.equal((await status('contacted')).needsHuman, false);
  await rejected('PATCH', `/api/whatsapp-leads/${id}`, 400, { status: 'sold' });
  await rejected('POST', '/api/whatsapp-leads', 400, { ...lead, phone: '' });
  await rejected('POST', '/api/whatsapp-leads', 404, { ...lead, projectId: MISSING_ID });
  await rejected('POST', '/api/whatsapp-leads', 404, { ...lead, projectId: s.projects[1].id });
});

test('notifications', async () => {
  const projectId = (await state()).projects[0].id;
  const input = { projectId, type: 'deal_closed', title: 'Deal', titleAr: 'صفقة', message: 'Done', messageAr: 'تم', targetTab: 'whatsapp-leads' };
  const created = (await mutate('POST', '/api/notifications', input)).notifications[0];
  assert.equal(created.titleAr, 'صفقة');
  assert.equal(created.read, false);
  const read = await mutate('POST', `/api/notifications/${created.id}/read`);
  assert.equal(read.notifications.find((n) => n.id === created.id)!.read, true);
  assert.ok((await mutate('POST', '/api/notifications/read-all')).notifications.every((n) => n.read));
  await rejected('POST', '/api/notifications', 400, { ...input, type: 'spam' });
  await rejected('POST', `/api/notifications/${MISSING_ID}/read`, 404);
});

test('competitors are audited, stored and deletable', async () => {
  const projectId = (await state()).projects[0].id;
  const s = await mutate('POST', '/api/competitors', { projectId, name: 'Rival QR', platform: 'instagram', handleOrUrl: '@rival', notes: 'QR menus' });
  const rival = s.competitors.find((c) => c.name === 'Rival QR')!;
  assert.equal(rival.category, 'QR menus');
  assert.ok(rival.whatTheyHave.length && rival.whatWeHaveAr.length && rival.aiUpgradeRecommendations.length >= 2);
  assert.ok(!(await mutate('DELETE', `/api/competitors/${rival.id}`)).competitors.some((c) => c.id === rival.id));
  await rejected('DELETE', `/api/competitors/${rival.id}`, 404);
  await rejected('POST', '/api/competitors', 400, { projectId, platform: 'instagram' });
});

test('weekly report uses real rows and replaces only an unsent draft', async () => {
  const s = await state();
  const project = s.projects[0];
  const end = cairoDay();
  const start = addDays(end, -6);
  const inWeek = (day: string) => day >= start && day <= end;
  const views = s.snapshots.filter((x) => x.projectId === project.id && inWeek(x.snapshotDate)).reduce((n, x) => n + x.views, 0);
  const leads = s.leads.filter((l) => l.projectId === project.id && inWeek(cairoDay(new Date(l.createdAt)))).length;
  const url = `/api/projects/${project.id}/weekly-report`;
  const own = (x: BootstrapState) => x.weeklyReports.filter((r) => r.projectId === project.id && r.weekEnd === end && !r.sentAt);
  const [report] = own(await mutate('POST', url));
  assert.equal(report.weekStart, start);
  assert.equal(report.totalViews, views);
  assert.equal(report.totalLeads, leads);
  assert.ok(report.summaryAr && report.voiceScriptAr);
  assert.equal(own(await mutate('POST', url)).length, 1);
  await query('UPDATE weekly_reports SET sent_at = NOW() WHERE id = $1', [report.id]);
  assert.equal(own(await mutate('POST', url)).length, 1, 'a sent report is kept next to the new draft');
});

test('automations: toggle, real n8n trigger, WhatsApp health check, clear failures', async () => {
  const workflow = (s: BootstrapState, id: string) => s.workflows.find((w) => w.id === id)!;
  assert.equal(workflow(await mutate('POST', '/api/automations/wf-02/toggle'), 'wf-02').status, 'paused');
  assert.match(await rejected('POST', '/api/automations/wf-02/run', 409), /paused/);
  assert.equal(workflow(await mutate('POST', '/api/automations/wf-02/toggle'), 'wf-02').status, 'active');
  await rejected('POST', '/api/automations/wf-99/toggle', 404);

  const seen: string[] = [];
  const n8n = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://n8n');
    seen.push(`${req.method} ${url.pathname} ${req.headers['x-service-token'] ?? ''}`);
    if (url.pathname === '/webhook/whatsapp') {
      res.end(url.searchParams.get('hub.verify_token') === 'test-verify-token' ? url.searchParams.get('hub.challenge') : 'no');
      return;
    }
    res.statusCode = url.pathname === '/webhook/orbit-run-digest' ? 404 : 200;
    res.end('{}');
  });
  await new Promise<void>((resolve) => n8n.listen(0, '127.0.0.1', resolve));
  config.n8nInternalUrl = `http://127.0.0.1:${(n8n.address() as AddressInfo).port}`;

  await mutate('POST', '/api/automations/wf-01/run');
  assert.deepEqual(seen, ['POST /webhook/orbit-run-content test-service-token']);
  const checked = await mutate('POST', '/api/automations/wf-03/run');
  assert.equal(checked.workflowRuns[0].workflowId, 'wf-03');
  assert.match(await rejected('POST', '/api/automations/wf-04/run', 502), /not imported or not active/);
  config.whatsappVerifyToken = 'changed';
  await rejected('POST', '/api/automations/wf-03/run', 502);

  n8n.closeAllConnections();
  await new Promise((resolve) => n8n.close(resolve));
  assert.match(await rejected('POST', '/api/automations/wf-01/run', 502), /not reachable/);

  await query(`DELETE FROM automation_runs WHERE workflow_name LIKE '04-%'`);
  const never = workflow(await state(), 'wf-04');
  assert.deepEqual([never.lastRunAt, never.successRate, never.avgDurationMs], ['', 0, 0]);
});

// --- Media buyer -----------------------------------------------------------------

test('media buyer: settings, plan, approve and dismiss in demo mode, Meta queue in live mode', async () => {
  const pp = (await state()).projects.find((p) => p.slug === 'pocket-pager')!;
  // One ad that clearly wastes money, one that is clearly cheap.
  const ads = await query(`SELECT id FROM paid_ad_campaigns WHERE project_id = $1 AND status = 'active' AND objective = 'whatsapp_leads' ORDER BY id LIMIT 2`, [pp.id]);
  assert.equal(ads.length, 2);
  await query(`UPDATE paid_ad_campaigns SET total_spend_egp = 6000, whatsapp_leads = 0, start_date = CURRENT_DATE - 5, daily_budget_egp = 300 WHERE id = $1`, [ads[0].id]);
  await query(`UPDATE paid_ad_campaigns SET total_spend_egp = 3000, whatsapp_leads = 150, start_date = CURRENT_DATE - 5, daily_budget_egp = 300 WHERE id = $1`, [ads[1].id]);

  await rejected('PATCH', `/api/projects/${pp.id}/media-buyer`, 400, { mode: 'wild' });
  await rejected('PATCH', `/api/projects/${pp.id}/media-buyer`, 400, { monthlyBudgetEgp: -5 });
  let s = await mutate('PATCH', `/api/projects/${pp.id}/media-buyer`, { mode: 'suggest', monthlyBudgetEgp: 1_000_000 });
  const open = (st: BootstrapState, id: string) => st.buyerActions.find((a) => a.campaignId === id && a.status === 'proposed');
  const stop = open(s, ads[0].id)!;
  const grow = open(s, ads[1].id)!;
  assert.equal(stop.kind, 'pause');
  assert.match(stop.reason, /مجابش ولا عميل/);
  assert.equal(grow.kind, 'scale_up');
  assert.equal(grow.proposedDailyEgp, 360);

  // Running again updates, never repeats.
  s = await mutate('POST', '/api/media-buyer/run', { projectId: pp.id });
  assert.equal(s.buyerActions.filter((a) => a.campaignId === ads[0].id && a.status === 'proposed').length, 1);
  assert.deepEqual(s.createdActionIds, []);

  s = await mutate('POST', `/api/media-buyer/actions/${stop.id}/approve`);
  assert.equal(s.campaigns.find((c) => c.id === ads[0].id)!.status, 'paused');
  assert.equal(s.buyerActions.find((a) => a.id === stop.id)!.status, 'applied');
  assert.match(await rejected('POST', `/api/media-buyer/actions/${stop.id}/approve`, 409), /already decided/);
  s = await mutate('POST', `/api/media-buyer/actions/${grow.id}/dismiss`);
  assert.equal(s.campaigns.find((c) => c.id === ads[1].id)!.dailyBudgetEgp, 300);

  // The n8n addresses are for the service token only.
  assert.equal((await call('GET', '/api/media-buyer/queue')).status, 403);
  const svc = { 'X-Service-Token': 'test-service-token' };

  // Live mode: approving queues the change for n8n, which reports back.
  config.demoMode = false;
  try {
    await query(`UPDATE paid_ad_campaigns SET external_campaign_id = '120000000001' WHERE id = $1`, [ads[1].id]);
    s = await mutate('POST', '/api/media-buyer/run', { projectId: pp.id });
    const again = open(s, ads[1].id)!;
    await mutate('POST', `/api/media-buyer/actions/${again.id}/approve`);
    const queue = await call('GET', '/api/media-buyer/queue', undefined, svc);
    assert.equal(queue.body.demoMode, false);
    assert.deepEqual(queue.body.actions.map((a: any) => [a.id, a.kind, a.external_campaign_id, a.proposed_daily_egp]), [[again.id, 'scale_up', '120000000001', 360]]);
    assert.equal((await call('POST', `/api/media-buyer/actions/${again.id}/result`, { ok: true }, svc)).status, 200);
    s = await state();
    assert.equal(s.campaigns.find((c) => c.id === ads[1].id)!.dailyBudgetEgp, 360);
    assert.equal(s.buyerActions.find((a) => a.id === again.id)!.status, 'applied');
    assert.deepEqual((await call('GET', '/api/media-buyer/queue', undefined, svc)).body.actions, []);
  } finally {
    config.demoMode = true;
  }

  // Off withdraws the open suggestions and plans nothing.
  s = await mutate('PATCH', `/api/projects/${pp.id}/media-buyer`, { mode: 'off' });
  assert.ok(!s.buyerActions.some((a) => a.projectId === pp.id && a.status === 'proposed'));
  assert.equal(s.projects.find((p) => p.id === pp.id)!.mediaBuyerMode, 'off');
  await mutate('PATCH', `/api/projects/${pp.id}/media-buyer`, { mode: 'suggest' });
});

// --- Stateless services ----------------------------------------------------------

test('stateless AI routes keep working behind the login', async () => {
  const reply = await call('POST', '/api/whatsapp/reply', { messageText: '1', publicPriceSummary: 'من 1,200 ج.م' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.menuSelection, '1');
  await rejected('POST', '/api/whatsapp/reply', 400, {});
  await rejected('POST', '/api/media/tts', 400, {});
  await rejected('POST', '/api/copy/generate', 400, { projectSlug: { a: 1 } });
  assert.equal((await call('POST', '/api/media/tts', { text: 'مساء الخير' })).status, 200);
  assert.equal((await fetch(`${base}/media/..%2f..%2fpackage.json`)).status, 404);
});

// --- Arabic errors -------------------------------------------------------------

test('owner-facing errors carry an Arabic sentence', async () => {
  const wrong = await call('POST', '/api/auth/login', { password: 'definitely wrong' }, {});
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.messageAr, 'الباسورد غلط.');
  const gone = await call('POST', `/api/content-posts/${MISSING_ID}/approve`, {});
  assert.equal(gone.status, 404);
  assert.match(gone.body.messageAr, /مبقاش موجود/);
  resetLoginThrottle();
});

// --- TikTok connection -----------------------------------------------------------

test('TikTok: status, token only for the automations, connect needs keys, callback checks state', async () => {
  const status = await call('GET', '/api/integrations/tiktok');
  assert.equal(status.status, 200);
  assert.deepEqual(status.body, { connected: false, username: null, reconnectBy: null, canConnect: false, source: 'none', lastError: null });

  assert.equal((await call('GET', '/api/integrations/tiktok/token')).status, 403, 'the dashboard session cannot read the token');
  const token = await call('GET', '/api/integrations/tiktok/token', undefined, { 'X-Service-Token': 'test-service-token' });
  assert.deepEqual(token.body, { accessToken: null, source: 'none', username: null, expiresAt: null, reason: 'no TikTok account is connected' });

  const connect = await call('POST', '/api/integrations/tiktok/connect', {});
  assert.equal(connect.status, 409);
  assert.match(connect.body.messageAr, /TIKTOK_CLIENT_KEY/);

  for (const qs of ['code=abc&state=forged.1.x', 'error=access_denied&state=x', '']) {
    const reply = await fetch(`${base}/api/integrations/tiktok/callback?${qs}`, { redirect: 'manual' });
    assert.equal(reply.status, 302);
    assert.match(reply.headers.get('location') ?? '', /^\/\?tiktok=(failed|cancelled)$/);
  }
});

test('TikTok: tokens are encrypted, refreshed once when close to expiry, and a dead refresh asks to reconnect', async () => {
  const tiktok = await import('./integrations/tiktok.js');
  const saved = { demoMode: config.demoMode, tiktok: { ...config.tiktok } };
  Object.assign(config, { demoMode: false });
  Object.assign(config.tiktok, { clientKey: 'ck', clientSecret: 'cs', redirectUri: 'https://example.test/api/integrations/tiktok/callback' });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  try {
    assert.equal(tiktok.openToken(tiktok.sealToken('secret')), 'secret');
    assert.equal(tiktok.openToken(tiktok.sealToken('secret').replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);

    const state = tiktok.createOAuthState();
    assert.ok(tiktok.isOAuthStateValid(state));
    assert.ok(!tiktok.isOAuthStateValid(tiktok.createOAuthState(Date.now() - 20 * 60_000)), 'old state refused');
    const authorize = new URL(tiktok.authorizeUrl(state));
    assert.equal(authorize.searchParams.get('client_key'), 'ck');
    assert.match(authorize.searchParams.get('scope') ?? '', /video\.publish/);

    const sent: URLSearchParams[] = [];
    let next = 1;
    const tikTokApi = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/user/info/')) return json({ data: { user: { username: 'pocketpager.eg' } } });
      sent.push(new URLSearchParams(String(init?.body)));
      return json({ access_token: `access-${next}`, refresh_token: `refresh-${next++}`, expires_in: 86_400, refresh_expires_in: 31_536_000, open_id: 'o1', scope: 'video.publish' });
    }) as typeof fetch;

    assert.equal(await tiktok.completeOAuth('the-code', tikTokApi), 'pocketpager.eg');
    assert.equal(sent[0].get('grant_type'), 'authorization_code');
    const [row] = await query(`SELECT access_token, refresh_token FROM integration_tokens WHERE provider = 'tiktok'`);
    assert.ok(!row.access_token.includes('access-1') && !row.refresh_token.includes('refresh-1'), 'stored encrypted');

    const fresh = await tiktok.getTikTokToken(tikTokApi);
    assert.equal(fresh.accessToken, 'access-1');
    assert.equal(sent.length, 1, 'a fresh token is not refreshed');

    await query(`UPDATE integration_tokens SET expires_at = NOW() + INTERVAL '2 minutes'`);
    const [a, b] = await Promise.all([tiktok.getTikTokToken(tikTokApi), tiktok.getTikTokToken(tikTokApi)]);
    assert.deepEqual([a.accessToken, b.accessToken], ['access-2', 'access-2'], 'parallel callers share one refresh');
    assert.equal(sent.length, 2);
    assert.equal(sent[1].get('refresh_token'), 'refresh-1');

    const status = await call('GET', '/api/integrations/tiktok');
    assert.equal(status.body.connected, true);
    assert.equal(status.body.username, 'pocketpager.eg');
    assert.equal(status.body.canConnect, true);

    // TikTok down while the token still works: keep using it.
    await query(`UPDATE integration_tokens SET expires_at = NOW() + INTERVAL '2 minutes'`);
    const outage = await tiktok.getTikTokToken((async () => json({ error: 'server_error' }, 503)) as typeof fetch);
    assert.equal(outage.accessToken, 'access-2');

    // Refresh token revoked and access token expired: hold with a clear reason.
    await query(`UPDATE integration_tokens SET expires_at = NOW() - INTERVAL '1 minute'`);
    const dead = await tiktok.getTikTokToken((async () => json({ error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' }, 400)) as typeof fetch);
    assert.equal(dead.accessToken, null);
    assert.match(dead.reason ?? '', /Connect TikTok again/);
    const [{ last_error }] = await query(`SELECT last_error FROM integration_tokens`);
    assert.match(last_error, /invalid or expired/);

    const off = await call('DELETE', '/api/integrations/tiktok');
    assert.equal(off.body.source, 'none');
  } finally {
    Object.assign(config, { demoMode: saved.demoMode });
    Object.assign(config.tiktok, saved.tiktok);
  }
});

test('production makes the first real project once, and a deleted one stays deleted', async () => {
  const { ensureFirstProject } = await import('./repo/firstProject.js');
  const { brainFor } = await import('./claude/brain.js');
  const saved = config.demoMode;
  try {
    await ensureFirstProject();
    assert.equal((await query(`SELECT 1 FROM projects WHERE slug = 'dar-al-amira'`)).length, 0, 'demo mode adds no real project');

    Object.assign(config, { demoMode: false });
    await ensureFirstProject();
    const [amira] = await query(`SELECT * FROM projects WHERE slug = 'dar-al-amira'`);
    assert.equal(amira.name_ar, 'دار الأميرة للحجاب والنقاب');
    assert.equal(amira.status, 'active');
    assert.equal(amira.public_price_summary, null, 'no invented price');
    assert.match(brainFor(amira.slug), /دار الأميرة/, 'the bot reads its brain file');

    await query(`DELETE FROM projects WHERE slug = 'dar-al-amira'`);
    await ensureFirstProject();
    assert.equal((await query(`SELECT 1 FROM projects WHERE slug = 'dar-al-amira'`)).length, 0);
  } finally {
    Object.assign(config, { demoMode: saved });
    await query(`DELETE FROM data_migrations WHERE id = 'first-project-dar-al-amira'`);
  }
});

test('library: upload a product photo, the bot sends it on request, then delete it', async () => {
  const pp = (await state()).projects.find((p) => p.slug === 'pocket-pager')!;
  // Smallest valid JPEG header is enough: the backend checks the signature, not the picture.
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const upload = (type: string, data: Buffer, query = 'kind=product&label=%D8%AE%D9%85%D8%A7%D8%B1%20%D8%A8%D9%8A%D8%AC') =>
    fetch(`${base}/api/projects/${pp.id}/library?${query}`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': type }, body: new Uint8Array(data) });

  // A file that is not what it says is refused, and nothing is left behind.
  assert.equal((await upload('image/jpeg', Buffer.from('<html>not a photo</html>'))).status, 415);
  assert.equal((await upload('application/pdf', jpeg)).status, 415);
  assert.equal((await upload('image/jpeg', jpeg, 'kind=menu')).status, 400);

  const okReply = await upload('image/jpeg', jpeg);
  assert.equal(okReply.status, 200);
  const created = (await okReply.json()) as BootstrapState & { createdLibraryItemId: string };
  const item = created.library.find((i) => i.id === created.createdLibraryItemId)!;
  assert.equal(item.kind, 'product');
  assert.equal(item.label, 'خمار بيج');
  assert.equal(item.mediaType, 'image');
  assert.match(item.url, /^\/media\/lib-[0-9a-f-]+\.jpg$/);
  const served = await fetch(base + item.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/jpeg');

  const savedBase = config.publicMediaBaseUrl;
  Object.assign(config, { publicMediaBaseUrl: 'https://zahzah.example' });
  try {
    const reply = await call('POST', '/api/whatsapp/reply', { projectId: pp.id, fromPhone: '+201099990077', messageText: 'ممكن صور على الطبيعة للخمار؟' });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.photos?.length, 1);
    assert.equal(reply.body.photos[0].url, `https://zahzah.example${item.url}`);
    assert.equal(reply.body.photos[0].caption, 'خمار بيج');
    // Not asked: no photos.
    const plain = await call('POST', '/api/whatsapp/reply', { projectId: pp.id, fromPhone: '+201099990078', messageText: 'بتشتغلوا لحد امتى؟' });
    assert.equal(plain.body.photos, undefined);
  } finally {
    Object.assign(config, { publicMediaBaseUrl: savedBase });
  }

  const renamed = await mutate('PATCH', `/api/library/${item.id}`, { label: 'خمار شيفون بيج' });
  assert.equal(renamed.library.find((i: { id: string }) => i.id === item.id)!.label, 'خمار شيفون بيج');
  const gone = await mutate('DELETE', `/api/library/${item.id}`);
  assert.equal(gone.library.some((i: { id: string }) => i.id === item.id), false);
  assert.equal((await fetch(base + item.url)).status, 404);

  // No photos in the library: the customer's request reaches the owner.
  const none = await call('POST', '/api/whatsapp/reply', { projectId: pp.id, fromPhone: '+201099990079', messageText: 'ابعتلي صور المنتج' });
  assert.equal(none.body.needsHuman, true);
  assert.match(none.body.humanReason, /المكتبة/);
});

test('real photos («على الطبيعة»): the bot sends the originals untouched, posters and reels never use them', async () => {
  const crypto = await import('node:crypto');
  const { ensureFirstProject } = await import('./repo/firstProject.js');
  const { importRealPhotos, BRANDS_DIR } = await import('./store/realPhotos.js');
  const { productForPost } = await import('./repo/media.js');
  const { brandKitFor } = await import('./media/brandKit.js');
  const { isStudioPicture } = await import('./media/productSource.js');
  const saved = { demoMode: config.demoMode, publicMediaBaseUrl: config.publicMediaBaseUrl };
  const sha = (bytes: Buffer | Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex');
  try {
    Object.assign(config, { demoMode: false, publicMediaBaseUrl: 'https://zahzah.example' });
    await query(`DELETE FROM data_migrations WHERE id = 'first-project-dar-al-amira'`);
    await ensureFirstProject();
    const [amira] = await query(`SELECT id, slug FROM projects WHERE slug = 'dar-al-amira'`);
    assert.ok(amira, 'the real project exists');
    assert.ok((await importRealPhotos()) > 0, 'the real photos join the library');
    const real = await query(`SELECT file_name FROM library_items WHERE project_id = $1 AND note LIKE 'real:%'`, [amira.id]);
    assert.ok(real.length > 0);

    const reply = await call('POST', '/api/whatsapp/reply', { projectId: amira.id, fromPhone: '+201099990091', messageText: 'ممكن صور على الطبيعة للطقم الماليزي؟' });
    assert.equal(reply.status, 200);
    const photos = reply.body.photos as Array<{ url: string; caption: string }>;
    assert.ok(photos?.length > 0, JSON.stringify(reply.body));
    const sourceDir = path.join(BRANDS_DIR, 'dar-al-amira', 'real-photos', 'khimar-malaysian-set');
    const sources = new Map(fs.readdirSync(sourceDir).map((f) => [sha(fs.readFileSync(path.join(sourceDir, f))), f]));
    for (const photo of photos) {
      const name = photo.url.replace('https://zahzah.example/media/', '');
      assert.match(name, /^real-dar-al-amira-khimar-malaysian-set-[a-z0-9.-]+\.jpg$/, photo.url);
      // Served as it is: the very bytes of the owner's file, no logo, watermark, text or re-encode.
      const served = Buffer.from(await (await fetch(`${base}/media/${name}`)).arrayBuffer());
      assert.ok(sources.has(sha(served)), `${name} is the original file, unchanged`);
      assert.equal(sha(served), sha(fs.readFileSync(path.join(config.mediaOutputDir, name))));
    }

    // A post of the same project: studio pictures only, although the library holds its real photos.
    const kit = brandKitFor({ slug: 'dar-al-amira', name: 'دار الأميرة' });
    const offline = { ...kit, assets: { ...kit.assets!, store: undefined } };
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const piece = await productForPost({ kit: offline, projectId: amira.id, text: 'الطقم الماليزي شريطة', seed, maxShots: 9 });
      assert.ok(piece && piece.shots.length > 0);
      for (const shot of piece!.shots) {
        assert.ok(isStudioPicture(shot.path), shot.path);
        assert.ok(!path.resolve(shot.path).startsWith(path.resolve(config.mediaOutputDir)), `${shot.path} is not from the media folder`);
        assert.doesNotMatch(path.basename(shot.path), /^(real|lib)-/);
      }
    }
  } finally {
    Object.assign(config, saved);
  }
});

test('ad question («بكام الطقم الماليزي؟»): details, real photos, the real video and the colours card in one turn, governorate hook, no repeats', async () => {
  const { ensureFirstProject } = await import('./repo/firstProject.js');
  const { importRealPhotos } = await import('./store/realPhotos.js');
  const { importRealVideos } = await import('./store/realVideos.js');
  const { GOV_HOOK } = await import('./claude/salesBot.engine.js');
  const { productForPost } = await import('./repo/media.js');
  const { brandKitFor } = await import('./media/brandKit.js');
  const saved = { demoMode: config.demoMode, publicMediaBaseUrl: config.publicMediaBaseUrl };
  try {
    Object.assign(config, { demoMode: false, publicMediaBaseUrl: 'https://zahzah.example' });
    await query(`DELETE FROM data_migrations WHERE id = 'first-project-dar-al-amira'`);
    await ensureFirstProject();
    const [amira] = await query(`SELECT id FROM projects WHERE slug = 'dar-al-amira'`);
    // The seller's own flow (memory of what was sent) is what a live channel does.
    await query(`INSERT INTO bot_reply_modes (project_id, channel, mode) VALUES ($1, 'whatsapp', 'live') ON CONFLICT (project_id, channel) DO UPDATE SET mode = 'live'`, [amira.id]);
    await importRealPhotos();
    assert.ok((await importRealVideos()) > 0, 'the cleaned videos join the library');
    assert.equal(await importRealVideos(), 0, 'each video is imported once');
    const videos = await query(`SELECT file_name, note, media_type, size_bytes FROM library_items WHERE project_id = $1 AND note LIKE 'real-video:%'`, [amira.id]);
    assert.ok(videos.length >= 7 && videos.every((v) => v.media_type === 'video' && Number(v.size_bytes) <= 16 * 1024 * 1024));
    assert.ok(!videos.some((v) => /unmatched/.test(String(v.note))), 'footage of an unnamed product is not imported');

    const ask = (messageText: string) => call('POST', '/api/whatsapp/reply', { projectId: amira.id, fromPhone: '+201099990093', channel: 'whatsapp', messageText });
    const first = await ask('بكام الطقم الماليزي؟');
    assert.equal(first.status, 200);
    const text = first.body.replyText as string;
    assert.match(text, /الطقم الماليزي/);
    assert.match(text, /350 جنيه/, 'the real price from the catalog');
    assert.ok(text.trim().endsWith(GOV_HOOK), `ends with the governorate hook: ${text}`);
    assert.equal((text.match(/[?؟]/g) ?? []).length, 1, 'one question only');
    assert.doesNotMatch(text, /(هنكلمك|هيكلمك|نتصل|هتصل|مكالم|اتصال)/, 'no call words');
    assert.doesNotMatch(text, /(دفع|كاش|فودافون|انستاباي|فيزا)/, 'no payment talk');
    assert.doesNotMatch(text, /\b(75|80|65|70|115|155|185)\b/, 'no shipping price before her governorate');
    const media = first.body.media as Array<{ type: string; id: string; url: string; caption: string }>;
    assert.ok(media?.length >= 3, JSON.stringify(first.body));
    const kinds = media.map((m) => m.type).join(',');
    assert.match(kinds, /^(image,)+video,image$/, `photos, then the video, then the colours card: ${kinds}`);
    assert.ok(media.filter((m) => m.type === 'image').length - 1 <= 4, 'up to 4 real photos');
    const video = media.find((m) => m.type === 'video')!;
    assert.match(video.url, /^https:\/\/zahzah\.example\/media\/real-dar-al-amira-video-khimar-malaysian-set-[a-z0-9.-]+\.mp4$/);
    const served = await fetch(`${base}/media/${video.url.split('/media/')[1]}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'video/mp4');
    await served.arrayBuffer();
    assert.match(media.at(-1)!.url, /palette/);
    assert.match(media.at(-1)!.caption, /ألوان/);
    for (const m of media) assert.match(m.url, /^https:\/\/zahzah\.example\/media\/real-dar-al-amira-/);
    assert.deepEqual((first.body.photos as Array<{ id: string }>).map((p) => p.id), media.filter((m) => m.type === 'image').map((m) => m.id), 'photos = the images, for old clients');

    // She answers the hook: her governorate's real price and the offer.
    const cairo = await ask('القاهرة');
    assert.match(cairo.body.replyText, /بدل 75 جنيه هيبقى الشحن 65 بس/);
    assert.equal(cairo.body.media, undefined);

    // The second question about the same piece: no media sent again.
    const second = await ask('طب هو الخامة بتاعته إيه؟');
    const again = [...(second.body.media ?? []), ...(second.body.photos ?? [])].map((m: { id: string }) => m.id);
    assert.ok(again.every((id: string) => !media.some((m) => m.id === id)), 'nothing sent twice');
    assert.doesNotMatch(second.body.replyText, /(هنكلمك|هيكلمك|نتصل|مكالم)/);
    const photosAgain = await ask('ممكن صور على الطبيعة للطقم الماليزي؟');
    const repeated = (photosAgain.body.photos ?? []).filter((ph: { id: string }) => media.some((m) => m.id === ph.id));
    assert.deepEqual(repeated, [], 'the real photos are not sent twice');

    const shorouk = await ask('لا انا في الشروق');
    assert.match(shorouk.body.replyText, /الشروق.*بدل 80 جنيه هيبقى الشحن 70 بس/s);
    const sinai = await ask('انا من العريش');
    assert.equal(sinai.body.needsHuman, true, 'North Sinai is not in the table: the team confirms');
    assert.doesNotMatch(sinai.body.replyText, /\d{2,3} جنيه/);

    // Real media never goes into posts or reels.
    const kit = brandKitFor({ slug: 'dar-al-amira', name: 'دار الأميرة' });
    const offline = { ...kit, assets: { ...kit.assets!, store: undefined } };
    const piece = await productForPost({ kit: offline, projectId: amira.id, text: 'الطقم الماليزي شريطة', seed: 'v', maxShots: 9 });
    for (const shot of piece!.shots) assert.doesNotMatch(shot.path, /real-(photos|videos)|[\\/]real-|\.mp4$/);
  } finally {
    Object.assign(config, saved);
  }
});

test('one-time content reset: every post and its media files go, everything else stays, once', async () => {
  const { resetContentOnce, refillQueue, renderStem, CONTENT_RESET_MARKER } = await import('./repo/contentReset.js');
  assert.equal(renderStem('https://zahzah.aurexis.cc/media/dar-al-amira-1797091452949-061a9d-reel.mp4'), 'dar-al-amira-1797091452949-061a9d');
  assert.equal(renderStem('/media/pocket-pager-1797091452949-0a1b2c-poster.jpg'), 'pocket-pager-1797091452949-0a1b2c');
  assert.equal(renderStem('/media/real-dar-al-amira-niqab-1797091452949-0a1b2c.jpg'), undefined);
  assert.equal(renderStem('/media/lib-1797091452949-0a1b2c.jpg'), undefined);
  assert.equal(renderStem(null), undefined);

  const [project] = await query(`SELECT id FROM projects WHERE status = 'active' ORDER BY created_at LIMIT 1`);
  const stem = 'pocket-pager-1797000000000-abc123';
  const video = 'pocket-pager-1797000000001-def456';
  const write = (name: string) => fs.writeFileSync(path.join(config.mediaOutputDir, name), 'x');
  for (const name of [`${stem}-poster.jpg`, `${stem}-poster.png`, `${stem}-photo.png`, `${video}-reel.mp4`, `${video}-reel-manifest.json`]) write(name);
  const kept = ['lib-keep.jpg', 'real-dar-al-amira-x-1.jpg', 'pocket-pager-1797000000002-aaaaaa-poster.jpg', 'notes.txt'];
  for (const name of kept) write(name);
  const insertPost = async (status: string, asset: string | null, scheduled: string) =>
    (await query(
      `INSERT INTO content_posts (project_id, platform, media_type, title, caption, asset_url, status, scheduled_for)
       VALUES ($1, 'facebook', 'image', 'reset test', 'x', $2, $3, $4::timestamptz) RETURNING id`,
      [project.id, asset, status, scheduled]
    ))[0].id as string;
  const published = await insertPost('published', `https://zahzah.aurexis.cc/media/${stem}-poster.jpg`, '2026-12-01T10:00:00Z');
  await insertPost('scheduled', `/media/${video}-reel.mp4`, '2026-12-15T18:00:00Z');
  await insertPost('draft', null, '2026-12-16T08:00:00Z');
  const [campaign] = await query(
    `INSERT INTO paid_ad_campaigns (project_id, platform, objective, campaign_name, post_id, start_date)
     VALUES ($1, 'facebook', 'whatsapp_leads', 'reset test ad', $2, CURRENT_DATE) RETURNING id`,
    [project.id, published]
  );
  await query(
    `INSERT INTO notifications (project_id, type, title, message) VALUES ($1, 'buffer_ready', 'day ready', 'x'), ($1, 'human_handoff', 'customer', 'x')`,
    [project.id]
  );
  const count = async (sql: string) => Number((await query(sql))[0].n);
  const before = {
    projects: await count('SELECT COUNT(*) AS n FROM projects'),
    leads: await count('SELECT COUNT(*) AS n FROM whatsapp_leads'),
    messages: await count('SELECT COUNT(*) AS n FROM whatsapp_messages'),
    library: await count('SELECT COUNT(*) AS n FROM library_items'),
    ads: await count('SELECT COUNT(*) AS n FROM paid_ad_campaigns'),
    analytics: await count('SELECT COUNT(*) AS n FROM daily_analytics_snapshots'),
    handoffs: await count(`SELECT COUNT(*) AS n FROM notifications WHERE type = 'human_handoff'`),
    owner: await count('SELECT COUNT(*) AS n FROM owner_profile'),
  };
  const posts = await count('SELECT COUNT(*) AS n FROM content_posts');
  assert.ok(posts >= 3);

  await query(`DELETE FROM data_migrations WHERE id = $1`, [CONTENT_RESET_MARKER]);
  const result = await resetContentOnce();
  assert.equal(result.ran, true);
  assert.equal(result.posts, posts, 'every post, past and upcoming');
  assert.equal(await count('SELECT COUNT(*) AS n FROM content_posts'), 0);
  assert.equal(await count(`SELECT COUNT(*) AS n FROM notifications WHERE type IN ('buffer_ready', 'content_regenerated')`), 0);
  assert.equal(await count('SELECT COUNT(*) AS n FROM media_buyer_actions WHERE post_id IS NOT NULL'), 0);
  assert.deepEqual(
    result.files.filter((f) => f.startsWith(stem) || f.startsWith(video)).sort(),
    [`${stem}-photo.png`, `${stem}-poster.jpg`, `${stem}-poster.png`, `${video}-reel-manifest.json`, `${video}-reel.mp4`]
  );
  for (const name of result.files) assert.equal(fs.existsSync(path.join(config.mediaOutputDir, name)), false, name);
  for (const name of kept) assert.ok(fs.existsSync(path.join(config.mediaOutputDir, name)), `${name} is kept`);
  assert.deepEqual(
    {
      projects: await count('SELECT COUNT(*) AS n FROM projects'),
      leads: await count('SELECT COUNT(*) AS n FROM whatsapp_leads'),
      messages: await count('SELECT COUNT(*) AS n FROM whatsapp_messages'),
      library: await count('SELECT COUNT(*) AS n FROM library_items'),
      ads: await count('SELECT COUNT(*) AS n FROM paid_ad_campaigns'),
      analytics: await count('SELECT COUNT(*) AS n FROM daily_analytics_snapshots'),
      handoffs: await count(`SELECT COUNT(*) AS n FROM notifications WHERE type = 'human_handoff'`),
      owner: await count('SELECT COUNT(*) AS n FROM owner_profile'),
    },
    before,
    'projects, settings, WhatsApp, library, ads and analytics stay'
  );
  assert.equal((await query(`SELECT post_id FROM paid_ad_campaigns WHERE id = $1`, [campaign.id]))[0].post_id, null, 'the ad stays, its post link is cleared');

  // Once only: a later start deletes nothing.
  await insertPost('scheduled', null, '2026-12-17T08:00:00Z');
  assert.deepEqual(await resetContentOnce(), { ran: false, posts: 0, notifications: 0, files: [] });
  assert.equal(await count('SELECT COUNT(*) AS n FROM content_posts'), 1);

  // Owner, 2026-12-18 (posts off): a second marker deletes every post once more, then never again.
  const { CONTENT_REMOVED_MARKER } = await import('./repo/contentReset.js');
  assert.equal((await resetContentOnce(undefined, CONTENT_REMOVED_MARKER)).posts, 1);
  assert.equal(await count('SELECT COUNT(*) AS n FROM content_posts'), 0);
  await insertPost('scheduled', null, '2026-12-17T08:00:00Z');
  assert.equal((await resetContentOnce(undefined, CONTENT_REMOVED_MARKER)).ran, false);
  assert.equal(await count('SELECT COUNT(*) AS n FROM content_posts'), 1);

  // The week fills again with the current code: today to today + 7, then the queue is full.
  // One project with one image a day keeps the test quick.
  const others = await query(`UPDATE projects SET status = 'paused' WHERE status = 'active' AND id <> $1 RETURNING id`, [project.id]);
  const [targets] = await query(`SELECT daily_posts_target, daily_videos_target FROM projects WHERE id = $1`, [project.id]);
  await query(`UPDATE projects SET daily_posts_target = 1, daily_videos_target = 0 WHERE id = $1`, [project.id]);
  try {
    await query('DELETE FROM content_posts');
    const days = await refillQueue();
    assert.ok(days >= 7 && days <= 8, `${days} days queued`);
    const filled = await query(
      `SELECT DISTINCT to_char(scheduled_for AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS day FROM content_posts`
    );
    assert.equal(filled.length, days);
    assert.ok(filled.every((r) => r.day >= cairoDay() && r.day <= addDays(cairoDay(), 7)));
    assert.equal(await refillQueue(), 0, 'a full week is left alone');
    await whenRendersFinish();
  } finally {
    await query(`UPDATE projects SET daily_posts_target = $2, daily_videos_target = $3 WHERE id = $1`, [project.id, targets.daily_posts_target, targets.daily_videos_target]);
    if (others.length) await query(`UPDATE projects SET status = 'active' WHERE id = ANY($1::uuid[])`, [others.map((o) => o.id)]);
  }
});

test('bot switch: draft by default, kept once per message, only the owner turns a channel live', async () => {
  const [project] = await query(`SELECT id FROM projects WHERE status = 'active' ORDER BY created_at LIMIT 1`);
  const service = { 'X-Service-Token': 'test-service-token' };
  await query(`DELETE FROM bot_reply_modes WHERE project_id = $1`, [project.id]);
  const ask = (messageText: string, messageId: string, channel = 'whatsapp') =>
    call('POST', '/api/whatsapp/reply', { projectId: project.id, fromPhone: '+201099990555', channel, messageText, messageId }, service);
  const first = await ask('بكام؟', 'wamid.draft-1');
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.deliver, first.body.replyMode, first.body.needsHuman], [false, 'draft', true]);
  assert.ok(first.body.draftId);
  // The same delivery again: the same draft, not a second one.
  const repeat = await ask('بكام؟', 'wamid.draft-1');
  assert.equal(repeat.body.draftId, first.body.draftId);
  assert.equal(repeat.body.duplicate, true);
  // Draft keeps only her message in the chat memory, never the reply she did not get.
  const memory = await query(`SELECT direction FROM whatsapp_messages WHERE project_id = $1 AND phone = '+201099990555'`, [project.id]);
  assert.ok(memory.length >= 1 && memory.every((m) => m.direction === 'in'));
  const bot = await call('GET', `/api/projects/${project.id}/bot`);
  assert.equal(bot.status, 200);
  assert.deepEqual(bot.body.switches.map((s: { channel: string; mode: string }) => `${s.channel}:${s.mode}`), ['whatsapp:draft', 'messenger:draft', 'instagram:draft', 'tiktok:off']);
  assert.equal(bot.body.drafts.filter((d: { id: string }) => d.id === first.body.draftId).length, 1);

  // n8n cannot flip the switch; live needs the owner's confirmation; TikTok stays off.
  assert.equal((await call('POST', `/api/projects/${project.id}/bot/switch`, { channel: 'whatsapp', mode: 'live', confirm: true }, service)).status, 403);
  await rejected('POST', `/api/projects/${project.id}/bot/switch`, 409, { channel: 'whatsapp', mode: 'live' });
  await rejected('POST', `/api/projects/${project.id}/bot/switch`, 409, { channel: 'tiktok', mode: 'draft' });
  await rejected('POST', `/api/projects/${project.id}/bot/switch`, 400, { channel: 'whatsapp', mode: 'loud' });
  const on = await call('POST', `/api/projects/${project.id}/bot/switch`, { channel: 'whatsapp', mode: 'live', confirm: true });
  assert.equal(on.status, 200);
  const live = await ask('بكام؟', 'wamid.live-1');
  assert.deepEqual([live.body.deliver, live.body.replyMode], [true, 'live']);
  // Live still hands a money or order change to the owner.
  const refund = await ask('عايزة الغي الطلب وترجعولي فلوسي', 'wamid.live-2');
  assert.deepEqual([refund.body.deliver, refund.body.needsHuman, refund.body.category], [true, true, 'transaction']);
  const audit = await query(`SELECT actor, detail FROM autopilot_audit WHERE action = 'bot_reply_mode' AND workspace = $1`, [project.id]);
  assert.ok(audit.some((a) => a.actor === 'owner' && a.detail.mode === 'live'));
  // Off: no reply prepared at all.
  await call('POST', `/api/projects/${project.id}/bot/switch`, { channel: 'messenger', mode: 'off' });
  const off = await ask('بكام؟', 'mid.off-1', 'messenger');
  assert.deepEqual([off.body.deliver, off.body.replyText, off.body.replyMode], [false, '', 'off']);
  // Drafts are marked by the owner.
  const used = await call('POST', `/api/projects/${project.id}/bot/drafts/${first.body.draftId}`, { status: 'used' });
  assert.equal(used.status, 200);
  await rejected('POST', `/api/projects/${project.id}/bot/drafts/${MISSING_ID}`, 404, { status: 'used' });
  await query(`DELETE FROM bot_reply_modes WHERE project_id = $1`, [project.id]);
});

test('insights: workspace membership on the server, one shared free cap in Postgres, test report never claims a sender', async () => {
  const { PgStore } = await import('./insights/store.js');
  const service = { 'X-Service-Token': 'test-service-token' };
  const list = await call('GET', '/api/insights/workspaces');
  assert.deepEqual(list.body.workspaces.map((w: { slug: string }) => w.slug), ['dar-al-amira']);
  assert.equal((await call('GET', '/api/insights/fixture-isolation')).status, 403, 'not a member');
  assert.equal((await call('GET', '/api/insights/fixture-isolation', undefined, service)).status, 403, 'no service access');
  assert.equal((await call('GET', '/api/insights/nope')).status, 404);
  const overview = await call('GET', '/api/insights/dar-al-amira');
  assert.equal(overview.status, 200);
  assert.equal(overview.body.providers.tavily.configured, false);
  assert.equal(overview.body.providers.email.configured, false);
  // No Tavily key: the scout says so and spends nothing.
  const run = await call('POST', '/api/insights/dar-al-amira/scout/run', {});
  assert.equal(run.body.status, 'not_configured');
  // The test report without a sender: kept, never "sent".
  const test1 = await call('POST', '/api/insights/dar-al-amira/report/test', {});
  assert.equal(test1.status, 200);
  assert.equal(test1.body.delivery.status, 'no_sender');
  assert.match(test1.body.report.subject, /^\[ZAHZAH\] Daily report \| \d{4}-\d{2}-\d{2}$/);
  assert.doesNotMatch(test1.body.report.text, /\+20\d{9,}|01\d{9}/);
  // The ads report from the labelled fixtures, read-only.
  const fixtures = path.join(repoRoot, 'backend/config/fixtures');
  const ads = await call('POST', '/api/insights/dar-al-amira/ads/report', {
    metaCsv: fs.readFileSync(path.join(fixtures, 'FIXTURE-meta-ads-export.csv'), 'utf8'),
    ordersCsv: fs.readFileSync(path.join(fixtures, 'FIXTURE-store-orders.csv'), 'utf8'),
  });
  assert.equal(ads.status, 200);
  assert.equal(ads.body.contribution.breakEvenRoas, null, 'costs are not given yet for the real workspace');
  await rejected('POST', '/api/insights/dar-al-amira/ads/report', 400, { metaCsv: '' });
  // Switches: owner only.
  assert.equal((await call('POST', '/api/insights/dar-al-amira/switch', { target: 'scout', paused: true }, service)).status, 403);
  const paused = await call('POST', '/api/insights/dar-al-amira/switch', { target: 'scout', paused: true });
  assert.equal(paused.body.switches.scout, true);
  await call('POST', '/api/insights/dar-al-amira/switch', { target: 'scout', paused: false });
  // The shared cap holds when reservations race.
  const store = new PgStore();
  const results = await Promise.all(Array.from({ length: 12 }, () => store.reserve('tavily-test', '2026-12', 5)));
  assert.equal(results.filter((r) => r.ok).length, 5);
  assert.deepEqual(await store.usage('tavily-test', '2026-12'), { used: 5, cap: 5 });
  assert.equal(await store.claim('dar-al-amira', 'report-delivery', 'daily:2026-12-18', {}), true);
  assert.equal(await store.claim('dar-al-amira', 'report-delivery', 'daily:2026-12-18', {}), false, 'a restart cannot send twice');
});

test('posts off (CONTENT_ENGINE): no day is made and the posting run cannot be turned on or run', async () => {
  const project = (await state()).projects[0];
  const before = (await query(`SELECT COUNT(*)::int AS n FROM content_posts`))[0].n;
  config.contentEngine = false;
  try {
    const r = await mutate('POST', `/api/projects/${project.slug}/rolling-queue/next-day`);
    assert.deepEqual(r.createdPostIds, []);
    assert.equal((await query(`SELECT COUNT(*)::int AS n FROM content_posts`))[0].n, before);
    assert.match(await rejected('POST', '/api/automations/wf-01/toggle', 409), /switched off/);
    assert.match(await rejected('POST', '/api/automations/wf-01/run', 409), /switched off/);
  } finally {
    config.contentEngine = true;
  }
});
