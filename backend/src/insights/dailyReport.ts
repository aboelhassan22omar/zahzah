/**
 * Daily oversight report (read-only), 19:30 Africa/Cairo, to the inbox the owner chose (REPORT_EMAIL_TO).
 * Subject: "[ZAHZAH] Daily report | YYYY-MM-DD".
 *
 * Only counts, statuses and the public links of published posts: no customer names, phones or messages, no
 * secrets, and no button or link that changes anything. Without a configured sender the report is kept in Zahzah
 * and marked "not sent": reporting is never shown as live when it is not.
 *
 * Incidents (deduplicated, once each): an approved post still not out 2 hours after its time, a lost publishing
 * access (stored TikTok connection expired or failing), and a stopped insights queue (no heartbeat for 45 min).
 */
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { draftCounts, replyModes } from '../claude/replyMode.js';
import type { Mailer } from './mailer.js';
import { quotaPeriod, TAVILY_PROVIDER } from './scout.js';
import type { InsightsStore } from './store.js';
import { jobAllowed, type Workspace } from './workspaces.js';

export const REPORT_HOUR = 19;
export const REPORT_MINUTE = 30;
const MAX_ATTEMPTS = 3;
const RETRY_GAP_MS = 15 * 60_000;
const OVERDUE_MS = 2 * 60 * 60_000;
const HEARTBEAT_STALE_MS = 45 * 60_000;

export interface ReportFacts {
  pendingApprovals: { posts: number; mediaBuyer: number };
  scheduledNext24h: number;
  verifiedLinks: Array<{ platform: string; url: string; publishedAt: string }>;
  failures: Array<{ workflow: string; count: number }>;
  handoffs: { waitingCustomers: number; botHandoffs24h: number; botDrafts24h: number };
  botModes: Array<{ channel: string; mode: string }>;
  overdueApproved: Array<{ id: string; title: string; platform: string; scheduledFor: string }>;
  lostAccess: Array<{ provider: string; reasonAr: string }>;
}

export interface DailyReport {
  workspace: string;
  date: string;
  subject: string;
  text: string;
  html: string;
  facts: ReportFacts;
  quotaWarnings: string[];
  nextActionAr: string;
  generatedAt: string;
}

export interface Delivery {
  kind: 'daily' | 'test' | 'incident';
  /** sending = claimed by a tick that has not finished (a crash leaves it: retried after 10 minutes). */
  status: 'sent' | 'no_sender' | 'failed' | 'sending';
  attempts: number;
  lastAttemptAt: string;
  subject: string;
  messageId?: string;
  reasonAr?: string;
  late?: boolean;
}

/** "YYYY-MM-DD" and minutes since midnight, in Cairo. */
export function cairoClock(at: Date): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export const reportSubject = (date: string) => `[ZAHZAH] Daily report | ${date}`;

/** Reads the facts of one project from the database. Counts only. */
export async function loadReportFacts(projectSlug: string, now = new Date()): Promise<ReportFacts> {
  const [p] = await query(`SELECT id FROM projects WHERE slug = $1`, [projectSlug]);
  const empty: ReportFacts = {
    pendingApprovals: { posts: 0, mediaBuyer: 0 }, scheduledNext24h: 0, verifiedLinks: [], failures: [],
    handoffs: { waitingCustomers: 0, botHandoffs24h: 0, botDrafts24h: 0 }, botModes: [], overdueApproved: [], lostAccess: [],
  };
  if (!p) return empty;
  const id = p.id;
  const one = async (sql: string, params: unknown[] = [id]) => Number((await query(sql, params).catch(() => [{ n: 0 }]))[0]?.n ?? 0);
  const [posts, buyer, scheduled, waiting] = await Promise.all([
    one(`SELECT COUNT(*)::int AS n FROM content_posts WHERE project_id = $1 AND approval_status = 'pending_review' AND status <> 'published'`),
    one(`SELECT COUNT(*)::int AS n FROM media_buyer_actions WHERE project_id = $1 AND status = 'proposed'`),
    one(`SELECT COUNT(*)::int AS n FROM content_posts WHERE project_id = $1 AND approval_status = 'approved' AND status <> 'published' AND scheduled_for BETWEEN $2 AND $2::timestamptz + INTERVAL '24 hours'`, [id, now]),
    one(`SELECT COUNT(*)::int AS n FROM whatsapp_leads WHERE project_id = $1 AND needs_human`),
  ]);
  const links = await query(
    `SELECT platform, platform_url, published_at FROM content_posts WHERE project_id = $1 AND status = 'published' AND platform_url LIKE 'https://%'
     AND published_at > $2::timestamptz - INTERVAL '24 hours' ORDER BY published_at DESC LIMIT 10`,
    [id, now]
  ).catch(() => []);
  const failures = await query(
    `SELECT workflow_name, COUNT(*)::int AS n FROM automation_runs WHERE (project_id = $1 OR project_id IS NULL) AND status = 'failed'
     AND started_at > $2::timestamptz - INTERVAL '24 hours' GROUP BY workflow_name ORDER BY n DESC`,
    [id, now]
  ).catch(() => []);
  const overdue = !config.contentEngine ? [] : await query(
    `SELECT id, title, platform, scheduled_for FROM content_posts WHERE project_id = $1 AND approval_status = 'approved' AND status <> 'published'
     AND scheduled_for < $2::timestamptz - INTERVAL '2 hours' AND scheduled_for > $2::timestamptz - INTERVAL '7 days' ORDER BY scheduled_for LIMIT 10`,
    [id, now]
  ).catch(() => []);
  const tokens = await query(`SELECT provider, expires_at, refresh_expires_at, last_error FROM integration_tokens`).catch(() => []);
  const lostAccess: ReportFacts['lostAccess'] = [];
  for (const t of tokens) {
    const refreshGone = t.refresh_expires_at && new Date(t.refresh_expires_at).getTime() < now.getTime();
    if (refreshGone) lostAccess.push({ provider: t.provider, reasonAr: 'الربط انتهى: لازم توصّل الحساب تاني من الإعدادات.' });
    else if (t.last_error) lostAccess.push({ provider: t.provider, reasonAr: 'تجديد الربط فشل آخر مرة: راجع الحساب من الإعدادات.' });
  }
  const bot = await draftCounts(id);
  return {
    pendingApprovals: { posts: config.contentEngine ? posts : 0, mediaBuyer: buyer },
    scheduledNext24h: config.contentEngine ? scheduled : 0,
    verifiedLinks: links.map((l) => ({ platform: l.platform, url: l.platform_url, publishedAt: new Date(l.published_at).toISOString() })),
    failures: failures.map((f) => ({ workflow: f.workflow_name, count: f.n })),
    handoffs: { waitingCustomers: waiting, botHandoffs24h: bot.handoffs, botDrafts24h: bot.drafts },
    botModes: (await replyModes(id)).map((s) => ({ channel: s.channel, mode: s.mode })),
    overdueApproved: overdue.map((o) => ({ id: o.id, title: String(o.title).slice(0, 80), platform: o.platform, scheduledFor: new Date(o.scheduled_for).toISOString() })),
    lostAccess,
  };
}

const MODE_AR: Record<string, string> = { off: 'مقفول', draft: 'مسودة (مبيبعتش)', live: 'بيرد لوحده' };
const CHANNEL_AR: Record<string, string> = { whatsapp: 'واتساب', messenger: 'ماسنجر', instagram: 'إنستجرام', tiktok: 'تيك توك' };

export function nextAction(f: ReportFacts): string {
  if (f.overdueApproved.length) return `فيه ${f.overdueApproved.length} بوست موافق عليه ومنزلش في ميعاده: افتح زهزه وشوف سبب الفشل.`;
  if (f.lostAccess.length) return `ربط ${f.lostAccess.map((l) => l.provider).join(' و')} وقع: وصّله تاني من الإعدادات.`;
  if (f.handoffs.waitingCustomers) return `فيه ${f.handoffs.waitingCustomers} عميلة مستنية رد منك: ابدأ بيهم.`;
  if (f.pendingApprovals.posts + f.pendingApprovals.mediaBuyer) return `فيه ${f.pendingApprovals.posts + f.pendingApprovals.mediaBuyer} حاجة مستنية موافقتك.`;
  if (f.handoffs.botDrafts24h && f.botModes.some((m) => m.mode === 'draft')) return 'راجع ردود البوت المقترحة، ولما تطمن شغّل القناة من شاشة العملاء.';
  return 'مفيش حاجة مستعجلة النهارده.';
}

export async function buildDailyReport(ws: Workspace, facts: ReportFacts, store: InsightsStore, now = new Date()): Promise<DailyReport> {
  const { date } = cairoClock(now);
  const quota = await store.usage(TAVILY_PROVIDER, quotaPeriod(now));
  const quotaWarnings: string[] = [];
  if (quota && quota.used >= quota.cap) quotaWarnings.push(`رصيد Tavily المجاني خلص (${quota.used}/${quota.cap}): البحث عن المنافسين واقف لحد الشهر الجاي.`);
  else if (quota && quota.used >= quota.cap * 0.8) quotaWarnings.push(`رصيد Tavily المجاني قرب يخلص (${quota.used}/${quota.cap}).`);
  const action = nextAction(facts);
  const lines = [
    `زهزه · ${ws.label} · ${date}`,
    '',
    ...(config.contentEngine
      ? [
          `مستني موافقتك: ${facts.pendingApprovals.posts} بوست، ${facts.pendingApprovals.mediaBuyer} اقتراح إعلانات.`,
          `متجدول في الـ24 ساعة الجاية: ${facts.scheduledNext24h}.`,
          `نزل فعلاً (لينكات متأكد منها): ${facts.verifiedLinks.length}`,
          ...facts.verifiedLinks.map((l) => `  - ${l.platform}: ${l.url}`),
        ]
      : [`مستني موافقتك: ${facts.pendingApprovals.mediaBuyer} اقتراح إعلانات.`]),
    `مشاكل آخر 24 ساعة: ${facts.failures.length ? facts.failures.map((f) => `${f.workflow} (${f.count})`).join('، ') : 'مفيش'}.`,
    ...(config.contentEngine ? [`بوستات موافق عليها ومتأخرة: ${facts.overdueApproved.length}.`] : []),
    `ربط الحسابات: ${facts.lostAccess.length ? facts.lostAccess.map((l) => `${l.provider}: ${l.reasonAr}`).join(' | ') : 'مفيش مشكلة ظاهرة'}.`,
    `العملاء: ${facts.handoffs.waitingCustomers} مستنيين رد منك، البوت حضّر ${facts.handoffs.botDrafts24h} رد (${facts.handoffs.botHandoffs24h} محتاجين إنت).`,
    `البوت: ${facts.botModes.map((m) => `${CHANNEL_AR[m.channel] ?? m.channel} ${MODE_AR[m.mode] ?? m.mode}`).join('، ') || 'مش معروف'}.`,
    ...(quotaWarnings.length ? ['', ...quotaWarnings] : []),
    '',
    `الخطوة الجاية: ${action}`,
    '',
    'التقرير ده للقراية بس: مفيهوش بيانات عملاء ولا زراير بتغيّر حاجة.',
  ];
  const text = lines.join('\n');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;line-height:1.7">${lines.map((l) => (l ? `<div>${esc(l)}</div>` : '<br>')).join('')}</div>`;
  return { workspace: ws.slug, date, subject: reportSubject(date), text, html, facts, quotaWarnings, nextActionAr: action, generatedAt: now.toISOString() };
}

export interface ReportDeps {
  store: InsightsStore;
  mailer: Mailer;
  facts: () => Promise<ReportFacts>;
  now?: () => Date;
}

async function deliver(ws: Workspace, deps: ReportDeps, kind: Delivery['kind'], key: string, subject: string, text: string, html: string, late = false): Promise<Delivery> {
  const now = (deps.now ?? (() => new Date()))();
  const old = await deps.store.get<Delivery>(ws.slug, 'report-delivery', key);
  const attempts = (old?.attempts ?? 0) + 1;
  let d: Delivery;
  if (!deps.mailer.configured) {
    const r = await deps.mailer.send({ to: deps.mailer.to, subject, text, html });
    d = { kind, status: 'no_sender', attempts, lastAttemptAt: now.toISOString(), subject, reasonAr: r.reasonAr };
  } else {
    const r = await deps.mailer.send({ to: deps.mailer.to, subject, text, html });
    d = r.sent
      ? { kind, status: 'sent', attempts, lastAttemptAt: now.toISOString(), subject, messageId: r.messageId, late }
      : { kind, status: 'failed', attempts, lastAttemptAt: now.toISOString(), subject, reasonAr: r.reasonAr, late };
  }
  await deps.store.put(ws.slug, 'report-delivery', key, d);
  await deps.store.audit(ws.slug, 'scheduler', `report_${kind}`, { key, status: d.status, attempts });
  return d;
}

/**
 * The scheduler's step: sends today's report once from 19:30 Cairo. A server that was down at 19:30 sends it when
 * it comes back the same evening (marked late); a failed send is retried at most 3 times, 15 minutes apart.
 * Returns what it did (null = nothing due).
 */
export async function dailyReportStep(ws: Workspace, deps: ReportDeps): Promise<Delivery | null> {
  const now = (deps.now ?? (() => new Date()))();
  const { date, minutes } = cairoClock(now);
  if (minutes < REPORT_HOUR * 60 + REPORT_MINUTE) return null;
  if (!(await jobAllowed(deps.store, ws, 'report')).ok) return null;
  const key = `daily:${date}`;
  const old = await deps.store.get<Delivery>(ws.slug, 'report-delivery', key);
  const since = old ? now.getTime() - Date.parse(old.lastAttemptAt) : Infinity;
  const retry = old && ((old.status === 'failed' && since >= RETRY_GAP_MS) || (old.status === 'sending' && since >= 10 * 60_000));
  if (old && (!retry || old.attempts >= MAX_ATTEMPTS)) return null;
  const sending: Delivery = { kind: 'daily', status: 'sending', attempts: old?.attempts ?? 0, lastAttemptAt: now.toISOString(), subject: reportSubject(date) };
  // First attempt: claimed, so a second scheduler tick or a restart in the same minute cannot send twice.
  if (!old && !(await deps.store.claim(ws.slug, 'report-delivery', key, sending))) return null;
  if (old) await deps.store.put(ws.slug, 'report-delivery', key, sending);
  const report = await buildDailyReport(ws, await deps.facts(), deps.store, now);
  await deps.store.put(ws.slug, 'daily-report', date, report);
  const late = minutes > REPORT_HOUR * 60 + REPORT_MINUTE + 30;
  return deliver(ws, deps, 'daily', key, report.subject, late ? `${report.text}\n\n(اتبعت متأخر: السيرفر كان واقف الساعة 7:30)` : report.text, report.html, late);
}

/** The "Send Test Report" button: today's report now, marked as a test. At most one a minute. */
export async function sendTestReport(ws: Workspace, deps: ReportDeps): Promise<{ delivery: Delivery; report: DailyReport }> {
  const now = (deps.now ?? (() => new Date()))();
  const report = await buildDailyReport(ws, await deps.facts(), deps.store, now);
  const key = `test:${now.toISOString().slice(0, 16)}`;
  const existing = await deps.store.get<Delivery>(ws.slug, 'report-delivery', key);
  if (existing) return { delivery: existing, report };
  await deps.store.put(ws.slug, 'daily-report', `test:${report.date}`, report);
  const delivery = await deliver(ws, deps, 'test', key, `${report.subject} (test)`, `تقرير تجريبي\n\n${report.text}`, report.html);
  return { delivery, report };
}

export interface Incident {
  key: string;
  type: 'approved_post_overdue' | 'lost_access' | 'stopped_queue';
  textAr: string;
}

export function detectIncidents(facts: ReportFacts, heartbeatAt: string | null, now: Date): Incident[] {
  const out: Incident[] = [];
  const day = cairoClock(now).date;
  for (const p of facts.overdueApproved) {
    if (now.getTime() - Date.parse(p.scheduledFor) >= OVERDUE_MS) out.push({ key: `overdue:${p.id}`, type: 'approved_post_overdue', textAr: `بوست موافق عليه على ${p.platform} («${p.title}») كان معاده ${p.scheduledFor} ولسه منزلش.` });
  }
  for (const l of facts.lostAccess) out.push({ key: `access:${l.provider}:${day}`, type: 'lost_access', textAr: `${l.provider}: ${l.reasonAr}` });
  if (heartbeatAt && now.getTime() - Date.parse(heartbeatAt) > HEARTBEAT_STALE_MS) out.push({ key: `queue:${day}`, type: 'stopped_queue', textAr: 'طابور زهزه وقف: آخر مرة اشتغل من أكتر من 45 دقيقة.' });
  return out;
}

/** Sends each new incident once (deduplicated by its key). Returns the ones sent this time. */
export async function incidentStep(ws: Workspace, deps: ReportDeps, heartbeatAt: string | null): Promise<Incident[]> {
  const now = (deps.now ?? (() => new Date()))();
  const fresh: Incident[] = [];
  for (const i of detectIncidents(await deps.facts(), heartbeatAt, now)) {
    if (!(await deps.store.claim(ws.slug, 'incident', i.key, { ...i, at: now.toISOString() }))) continue;
    fresh.push(i);
    await deliver(ws, deps, 'incident', `incident:${i.key}`, `[ZAHZAH] Incident | ${cairoClock(now).date}`, `${i.textAr}\n\nالتنبيه ده بيتبعت مرة واحدة بس.`, `<div dir="rtl">${i.textAr}</div>`);
  }
  return fresh;
}
