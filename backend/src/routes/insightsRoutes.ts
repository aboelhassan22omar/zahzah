import { hasServiceToken } from '../auth/session.js';
import { config } from '../config/env.js';
import { buildAdsReport } from '../insights/adsReport.js';
import { catalogForWorkspace } from '../insights/catalog.js';
import { sendTestReport } from '../insights/dailyReport.js';
import { insightsConfig, reportDeps, scoutNow } from '../insights/index.js';
import { smtpMailer } from '../insights/mailer.js';
import { quotaPeriod, TAVILY_PROVIDER } from '../insights/scout.js';
import { insightsStore } from '../insights/store.js';
import { jobAllowed, JOBS, requireWorkspace, setSwitch, switches, visibleWorkspaces, type Caller } from '../insights/workspaces.js';
import { HttpError, type Route, type RouteContext } from './http.js';

const SCOUT_GAP_MS = 6 * 60 * 60_000;

/** Who is calling, decided on the server: the service token (n8n) or the owner's session. */
const callerOf = ({ req }: RouteContext): Caller => (hasServiceToken(req) ? { kind: 'service' } : { kind: 'owner', email: config.ownerEmail });

const workspaceOf = (ctx: RouteContext) => requireWorkspace(ctx.params.ws, callerOf(ctx));

/** Read-only insights per workspace. Behind the login like every /api route; membership checked per workspace. */
export const insightsRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/insights/workspaces',
    handler: async (ctx) => ({ workspaces: visibleWorkspaces(callerOf(ctx)).map((w) => ({ slug: w.slug, label: w.label, real: w.real })) }),
  },
  {
    method: 'GET',
    path: '/api/insights/:ws',
    handler: async (ctx) => {
      const ws = workspaceOf(ctx);
      const store = insightsStore();
      const c = insightsConfig();
      const mailer = smtpMailer();
      return {
        workspace: { slug: ws.slug, label: ws.label, real: ws.real, markets: ws.markets.map((m) => ({ code: m.code, nameAr: m.nameAr, currency: m.currency })) },
        switches: await switches(store, ws),
        providers: {
          tavily: { configured: Boolean(c.tavilyKey), cap: c.tavilyCap, maxQueriesPerRun: c.scoutMaxQueries, usage: await store.usage(TAVILY_PROVIDER, quotaPeriod(new Date())) },
          email: { configured: mailer.configured, to: mailer.configured ? mailer.to.replace(/^(.{2}).*(@.*)$/, '$1…$2') : null },
        },
        catalogSource: (await catalogForWorkspace(ws)).source,
        scout: { briefs: (await store.list(ws.slug, 'scout-brief', 6)).map((r) => r.data), runs: (await store.list(ws.slug, 'scout-run', 5)).map((r) => ({ at: r.key, ...(r.data as object) })) },
        ads: (await store.list(ws.slug, 'ads-report', 1))[0]?.data ?? null,
        deliveries: (await store.list(ws.slug, 'report-delivery', 10)).map((r) => ({ key: r.key, ...(r.data as object) })),
        lastReport: (await store.list(ws.slug, 'daily-report', 1))[0]?.data ?? null,
        incidents: (await store.list(ws.slug, 'incident', 10)).map((r) => r.data),
        audit: await store.auditLog(ws.slug, 20),
      };
    },
  },
  {
    method: 'POST',
    path: '/api/insights/:ws/scout/run',
    handler: async (ctx) => {
      const ws = workspaceOf(ctx);
      const store = insightsStore();
      const [last] = await store.list<{ status: string }>(ws.slug, 'scout-run', 1);
      if (last && !hasServiceToken(ctx.req) && Date.now() - Date.parse(last.key) < SCOUT_GAP_MS && last.data.status !== 'not_configured') {
        throw new HttpError(429, 'The scout ran less than 6 hours ago.', { ar: 'لسه دوّرنا من شوية. تقدر تدوّر تاني بعد 6 ساعات، عشان الرصيد المجاني.' });
      }
      return scoutNow(ws, ctx.req && hasServiceToken(ctx.req) ? 'n8n' : 'owner', store);
    },
  },
  {
    // Body: { metaCsv, ordersCsv } (the two exports as text). Read-only: never calls Meta.
    method: 'POST',
    path: '/api/insights/:ws/ads/report',
    handler: async (ctx) => {
      const ws = workspaceOf(ctx);
      const store = insightsStore();
      const allowed = await jobAllowed(store, ws, 'ads');
      if (!allowed.ok) throw new HttpError(409, 'Paused.', { ar: allowed.reasonAr });
      const { metaCsv, ordersCsv } = ctx.body;
      if (typeof metaCsv !== 'string' || typeof ordersCsv !== 'string' || !metaCsv.trim() || !ordersCsv.trim()) {
        throw new HttpError(400, 'metaCsv and ordersCsv (CSV text) are required.', { ar: 'ارفع ملف إعلانات ميتا (CSV) وملف طلبات المتجر (CSV) الاتنين.' });
      }
      const report = buildAdsReport(metaCsv, ordersCsv, ws.costs);
      await store.put(ws.slug, 'ads-report', report.generatedAt, report);
      await store.audit(ws.slug, callerOf(ctx).kind, 'ads_report', { rows: report.meta.rows, orders: report.orders.total });
      return report;
    },
  },
  {
    method: 'POST',
    path: '/api/insights/:ws/report/test',
    handler: async (ctx) => {
      const ws = workspaceOf(ctx);
      const { delivery, report } = await sendTestReport(ws, reportDeps(ws));
      return { delivery, report: { subject: report.subject, text: report.text, nextActionAr: report.nextActionAr } };
    },
  },
  {
    // Body: { target: 'workspace' | 'scout' | 'ads' | 'report', paused }. The owner's login only.
    method: 'POST',
    path: '/api/insights/:ws/switch',
    handler: async (ctx) => {
      if (hasServiceToken(ctx.req)) throw new HttpError(403, 'Only the owner can change switches.', { ar: 'المفتاح ده بيتغير من حسابك إنت بس.' });
      const ws = workspaceOf(ctx);
      const { target, paused } = ctx.body;
      if (target !== 'workspace' && !(JOBS as readonly unknown[]).includes(target)) throw new HttpError(400, 'Unknown switch.');
      if (typeof paused !== 'boolean') throw new HttpError(400, 'paused must be true or false.');
      const store = insightsStore();
      await setSwitch(store, ws, target as 'workspace', paused, 'owner');
      return { switches: await switches(store, ws) };
    },
  },
];
