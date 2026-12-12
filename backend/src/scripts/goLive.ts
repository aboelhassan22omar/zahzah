/**
 * Going live, from the project root:
 *   npm run golive:check            what is still missing before DEMO_MODE=false (changes nothing)
 *   npm run golive:reset            shows what the reset would delete (changes nothing)
 *   npm run golive:reset -- --yes   backs up the database, then deletes all demo data
 *
 * Reset keeps the owner, the projects and their settings (price, phones, pages) and the automation
 * switches. It deletes posts, customers, ads, numbers, reports, competitors, alerts and the run log,
 * which were all made in demo mode: approved demo posts would otherwise be published for real.
 * Add --drop-sample to also delete the sample brand Nile Roast Coffee.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { closePool, query, withTransaction } from '../db/pool.js';
import { ownerAlertStatus } from '../alerts/ownerAlerts.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RESET_MARKER = 'go-live-reset';
/** Demo rows carry fixed ids: 30000000-… posts, 40000000-… ads, 50000000-… customers and so on. */
const DEMO_ID = String.raw`^[2-9]0000000-0000-4000-8000-`;
const SAMPLE_PROJECT_ID = '20000000-0000-4000-8000-000000000002';
/** Phone numbers written by the demo seed and the browser demo. */
const SAMPLE_PHONES = [
  '+201005550199', '+201009988771', '+201009998811', '+201112223344', '+201118889900', '+201224455660',
];
const DEMO_TABLES = [
  'owner_alerts', 'media_buyer_actions', 'whatsapp_leads', 'paid_ad_campaigns', 'content_posts', 'notifications', 'competitors',
  'weekly_reports', 'daily_analytics_snapshots', 'automation_runs',
] as const;

type Level = 'ok' | 'warn' | 'fail';
const results: { level: Level; text: string }[] = [];
const mark: Record<Level, string> = { ok: '  ok  ', warn: ' warn ', fail: ' FAIL ' };
const report = (level: Level, text: string) => results.push({ level, text });
const raw = (name: string) => process.env[name]?.trim() ?? '';
const digits = (phone: string | null) => String(phone ?? '').replace(/[^\d+]/g, '');

function section(title: string): void {
  results.push({ level: 'ok', text: `\n${title}` });
}

function checkSecrets(): void {
  section('Secrets in .env');
  const password = raw('OWNER_PASSWORD');
  if (!password) report('fail', 'OWNER_PASSWORD is empty.');
  else if (password.length < 12 || /change|demo|password|1234/i.test(password)) report('fail', 'OWNER_PASSWORD is short or a sample. Use 12+ characters.');
  else report('ok', 'OWNER_PASSWORD is long enough.');
  for (const name of ['SESSION_SECRET', 'SERVICE_TOKEN']) {
    if (raw(name).length >= 32) report('ok', `${name} is set.`);
    else report('fail', `${name} must be a random value of 32+ characters (node -e "console.log(require('crypto').randomBytes(32).toString('hex'))").`);
  }
  if (!raw('N8N_BASIC_AUTH_PASSWORD') || /change-this/i.test(raw('N8N_BASIC_AUTH_PASSWORD'))) report('fail', 'N8N_BASIC_AUTH_PASSWORD is still the sample value.');
  if (!raw('N8N_ENCRYPTION_KEY') || /change-this/i.test(raw('N8N_ENCRYPTION_KEY'))) {
    report('warn', 'N8N_ENCRYPTION_KEY is the sample value. Changing it later makes n8n lose its saved credentials: decide before going live.');
  }
}

function checkProviders(): void {
  section('Accounts in .env');
  // AI = Google Gemini only, with the free key from https://aistudio.google.com (owner, 2026-12-12). No Claude key.
  if (config.geminiApiKey) report('ok', `GEMINI_API_KEY is set (free AI Studio key): replies, captions, comments, the Friday report and the competitor radar use ${config.geminiTextModel}, then the lite model, then templates.`);
  else report('fail', 'GEMINI_API_KEY is empty: get the free key at https://aistudio.google.com/apikey (your Google account), else every reply comes from fixed templates.');
  if (config.aiDemoMode) report('warn', 'AI_DEMO_MODE is on: no AI is used. Set AI_DEMO_MODE=false.');

  const s3 = config.s3;
  const s3Ready = Boolean(s3.endpoint && s3.bucket && s3.accessKeyId && s3.secretAccessKey && s3.publicBaseUrl);
  if (s3Ready) report('ok', 'Media upload (S3) is set.');
  else if (config.publicMediaBaseUrl.startsWith('https://')) report('ok', 'Public media address is set.');
  else report('fail', 'Instagram and TikTok need public https media: set the S3_* values or PUBLIC_MEDIA_BASE_URL.');

  const need = (names: string[], why: string, level: Level = 'fail') => {
    const missing = names.filter((n) => !raw(n));
    if (missing.length) report(level, `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} empty: ${why}`);
    else report('ok', `${names.join(', ')} set.`);
  };
  need(['META_SYSTEM_USER_TOKEN'], 'nothing can be posted on Facebook or Instagram.');
  need(['META_APP_SECRET'], 'anyone who finds the webhook address could send fake messages.');
  need(['META_AD_ACCOUNT_ID'], 'ad spend will not be read.', 'warn');
  need(['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN'], 'customers on WhatsApp get no answer.');
  if (!raw('WHATSAPP_VERIFY_TOKEN') || raw('WHATSAPP_VERIFY_TOKEN') === 'pocket-pager-wa-verify-2026') {
    report('warn', 'WHATSAPP_VERIFY_TOKEN is empty or the sample from .env.example: pick your own.');
  }
  // Owner alerts are free text (no paid template): they arrive while the owner's phone wrote to the bot number in
  // the last 24 hours, else they wait for his next message (alerts/ownerAlerts.ts).
  if (config.whatsapp.alertTemplate) report('ok', 'WHATSAPP_ALERT_TEMPLATE is set (optional, paid per message): used only when the owner did not write in 24 hours.');
  else report('ok', 'Owner alerts are free: send any message (e.g. "صباح الخير") from your alert phone to the bot number once a day, and every alert reaches you. Missed ones arrive together with your next message.');

  const tiktokClient = Boolean(config.tiktok.clientKey && config.tiktok.clientSecret);
  if (tiktokClient && config.tiktok.redirectUri.startsWith('https://')) report('ok', 'TikTok can be connected from the dashboard (project settings).');
  else if (config.tiktok.accessToken) report('warn', 'TikTok uses TIKTOK_ACCESS_TOKEN, which ends after 24 hours. Set TIKTOK_CLIENT_KEY/SECRET and TIKTOK_REDIRECT_URI, then connect from the dashboard.');
  else report('warn', 'TikTok is not set up: TikTok posts stay waiting.');

  // Production writes N8N_WEBHOOK_BASE_URL (deploy.sh); n8n itself reads WEBHOOK_URL.
  const webhookBase = raw('N8N_WEBHOOK_BASE_URL') || raw('WEBHOOK_URL');
  if (webhookBase.startsWith('https://')) report('ok', `Webhooks are public at ${webhookBase}.`);
  else report('fail', 'N8N_WEBHOOK_BASE_URL must be the public https address (Cloudflare Tunnel) so Meta can reach the webhooks.');
}

async function checkDatabase(): Promise<boolean> {
  section('Database');
  try {
    await query('SELECT 1');
  } catch (err) {
    const message = (err as Error).message;
    const hint = /does not exist/.test(message)
      ? 'Another PostgreSQL answers on that port: give this project a free POSTGRES_PORT and the same port in DATABASE_URL, then docker compose up -d database'
      : 'Start it: docker compose up -d database';
    report('fail', `Cannot reach the project database at ${new URL(config.databaseUrl).host} (${message}). ${hint}`);
    return false;
  }
  report('ok', 'Postgres answers.');

  const [{ reset }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS reset`, [RESET_MARKER]);
  const [{ demo }] = await query(
    `SELECT (SELECT COUNT(*) FROM content_posts WHERE id::text ~ $1)
          + (SELECT COUNT(*) FROM whatsapp_leads WHERE id::text ~ $1)
          + (SELECT COUNT(*) FROM paid_ad_campaigns WHERE id::text ~ $1) AS demo`,
    [DEMO_ID]
  );
  if (demo > 0) report('fail', `${demo} demo posts, customers and ads are still there. Run: npm run golive:reset -- --yes`);
  else if (!reset) report('warn', 'No go-live reset has run. If this database was used in demo mode, run: npm run golive:reset -- --yes');
  else report('ok', 'Demo data was removed.');

  const projects = await query(`SELECT * FROM projects WHERE status = 'active' ORDER BY created_at`);
  if (!projects.length) report('fail', 'No active project.');
  for (const p of projects) {
    const name = p.name_ar || p.name;
    const problems: string[] = [];
    if (!String(p.public_price_summary ?? '').trim()) problems.push('no public price (price comments are not answered)');
    for (const [column, label] of [['whatsapp_number', 'WhatsApp number'], ['deal_alert_phone', 'deal alert phone'], ['escalation_phone', 'escalation phone'], ['weekly_digest_phone', 'Friday report phone']]) {
      const phone = digits(p[column]);
      if (!phone) problems.push(`no ${label}`);
      else if (SAMPLE_PHONES.includes(phone)) problems.push(`${label} is a sample number (${phone})`);
    }
    if (problems.length) report('fail', `${name}: ${problems.join('; ')}. Fix in the dashboard: project settings.`);
    else report('ok', `${name}: price and phones set. Price shown to customers: "${String(p.public_price_summary).replace(/\s+/g, ' ').slice(0, 90)}"`);
    const pages = [p.fb_page_id || p.fb_page_url, p.ig_account_id || p.ig_profile_url, p.tiktok_handle || p.tiktok_profile_url];
    if (pages.some((x) => !x)) report('warn', `${name}: not every page (Facebook, Instagram, TikTok) is filled in; those are skipped.`);
  }

  // When each owner phone last wrote to the bot number (the free 24-hour window for alerts).
  const owners = await ownerAlertStatus().catch(() => []);
  for (const o of owners) {
    const waiting = o.pending ? `, ${o.pending} alert${o.pending === 1 ? '' : 's'} waiting` : '';
    if (o.windowOpen) report('ok', `${o.phone}: wrote to the bot number in the last 24 hours, alerts arrive now${waiting}.`);
    else report('warn', `${o.phone}: has not written to the bot number in the last 24 hours${waiting}. Send any message (e.g. "صباح الخير") from it to the bot number.`);
  }
  return true;
}

async function checkServices(): Promise<void> {
  section('Running services');
  const probe = async (url: string) => {
    try {
      return (await fetch(url, { signal: AbortSignal.timeout(4_000) })).ok;
    } catch {
      return false;
    }
  };
  const backend = `http://localhost:${raw('SERVICES_PORT') || 4000}/health`;
  report((await probe(backend)) ? 'ok' : 'warn', `Backend ${backend}`);
  report((await probe('http://localhost:5678/healthz')) ? 'ok' : 'warn', 'n8n http://localhost:5678');
  report('ok', `Now: DEMO_MODE=${config.demoMode ? 'true' : 'false'}, AI_DEMO_MODE=${config.aiDemoMode ? 'true' : 'false'}`);
}

async function check(): Promise<number> {
  checkSecrets();
  checkProviders();
  if (await checkDatabase()) await checkServices();
  for (const r of results) console.log(r.text.startsWith('\n') ? r.text : `${mark[r.level]} ${r.text}`);
  const fails = results.filter((r) => r.level === 'fail').length;
  const warns = results.filter((r) => r.level === 'warn').length;
  console.log(`\n${fails ? `${fails} to fix` : 'Nothing blocks going live'}${warns ? `, ${warns} to look at` : ''}.`);
  if (!fails) console.log('Next: set DEMO_MODE=false in .env, then: docker compose up -d --build');
  return fails ? 1 : 0;
}

function backup(): string {
  const dir = path.join(rootDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `before-go-live-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
  const user = raw('POSTGRES_USER') || 'postgres';
  const db = raw('POSTGRES_DB') || 'growth_command';
  const dump = execFileSync('docker', ['exec', 'growth-command-database', 'pg_dump', '-U', user, db], { maxBuffer: 512 * 1024 * 1024 });
  fs.writeFileSync(file, dump);
  return file;
}

async function reset(args: string[]): Promise<number> {
  const yes = args.includes('--yes');
  const dropSample = args.includes('--drop-sample');
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [RESET_MARKER]);
  if (done && !args.includes('--again')) {
    console.log('The go-live reset already ran on this database. Everything since then may be real data, so nothing was deleted.');
    console.log('Only if you are sure it is all demo data: npm run golive:reset -- --yes --again');
    return 1;
  }
  if (!config.demoMode && !args.includes('--again')) {
    console.log('DEMO_MODE is already false: the rows may be real. Nothing was deleted. Add --again if you are sure.');
    return 1;
  }

  const counts: string[] = [];
  for (const table of DEMO_TABLES) {
    const [{ n }] = await query(`SELECT COUNT(*) AS n FROM ${table}`);
    counts.push(`${String(n).padStart(6)}  ${table}`);
  }
  const sample = dropSample ? await query('SELECT name FROM projects WHERE id = $1 OR slug = $2', [SAMPLE_PROJECT_ID, 'nile-roast']) : [];
  console.log(`${yes ? 'Deleting' : 'Would delete'}:\n${counts.join('\n')}`);
  if (sample.length) console.log(`and the sample project: ${sample.map((s) => s.name).join(', ')}`);
  console.log('Kept: owner login, projects with their price, phones and pages, automation on/off switches.');
  if (!yes) {
    console.log('\nNothing changed. To do it: npm run golive:reset -- --yes');
    return 0;
  }

  if (!args.includes('--no-backup')) {
    try {
      console.log(`Backup saved: ${backup()}`);
    } catch (err) {
      console.log(`The backup failed (${(err as Error).message.split('\n')[0]}). Nothing was deleted.`);
      console.log('Start Docker (the database container must run), or add --no-backup to skip it.');
      return 1;
    }
  }

  await withTransaction(async (tx) => {
    for (const table of DEMO_TABLES) await tx.query(`DELETE FROM ${table}`);
    // Learned from demo numbers, so it would steer real posts the wrong way.
    await tx.query('UPDATE projects SET auto_learned_best_hook = NULL');
    if (dropSample) await tx.query('DELETE FROM projects WHERE id = $1 OR slug = $2', [SAMPLE_PROJECT_ID, 'nile-roast']);
    await tx.query('INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET applied_at = NOW()', [RESET_MARKER]);
  });
  console.log('\nDone. The demo data is gone; the 7-day queue fills itself again on the next content run.');
  console.log('Next: npm run golive:check');
  return 0;
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  let code = 1;
  try {
    if (command === 'check') code = await check();
    else if (command === 'reset') code = await reset(args);
    else console.log('Use: npm run golive:check | npm run golive:reset [-- --yes] [--drop-sample]');
  } catch (err) {
    console.error(`Stopped: ${(err as Error).message}`);
  } finally {
    await closePool();
  }
  // Not process.exit(): on Windows it can abort while fetch sockets are still closing.
  process.exitCode = code;
}

await main();
