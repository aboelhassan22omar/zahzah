/**
 * Read-only insights for each workspace: competitor scout (Tavily free), ads report (CSV), daily report (e-mail)
 * and incident alerts. Nothing here posts, replies, changes an ad or spends money.
 *
 * Schedule (same pattern as the competitor radar and the store sync: one timer in the backend, checked every
 * 5 minutes, idempotent keys in autopilot_records so a restart never repeats a step):
 *   - daily report from 19:30 Cairo, once a day;
 *   - incidents, each once;
 *   - competitor scout once a week (Sunday from 09:00 Cairo), only with TAVILY_API_KEY.
 * INSIGHTS_SCHEDULE=off stops the timer (the buttons still work).
 */
import { catalogForWorkspace } from './catalog.js';
import { dailyReportStep, incidentStep, loadReportFacts, cairoClock, type ReportDeps } from './dailyReport.js';
import { smtpMailer } from './mailer.js';
import { runScout, type ScoutResult } from './scout.js';
import { insightsStore, type InsightsStore } from './store.js';
import { jobAllowed, workspaces, type Workspace } from './workspaces.js';

const int = (v: string | undefined, fallback: number, max: number) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
};

export const insightsConfig = () => ({
  tavilyKey: process.env.TAVILY_API_KEY?.trim() ?? '',
  // The free plan has 1,000 credits a month; 900 keeps a margin. Never above 1,000: no paid credits.
  tavilyCap: int(process.env.TAVILY_MONTHLY_CAP, 900, 1000),
  scoutMaxQueries: int(process.env.SCOUT_MAX_QUERIES, 6, 20),
});

export function reportDeps(ws: Workspace, store: InsightsStore = insightsStore()): ReportDeps {
  return {
    store,
    mailer: smtpMailer(),
    facts: async () => (ws.projectSlug ? loadReportFacts(ws.projectSlug) : loadEmptyFacts()),
  };
}

async function loadEmptyFacts() {
  return loadReportFacts('__none__');
}

export async function scoutNow(ws: Workspace, actor: string, store: InsightsStore = insightsStore()): Promise<ScoutResult> {
  const c = insightsConfig();
  return runScout(ws, { store, catalog: await catalogForWorkspace(ws), apiKey: c.tavilyKey, monthlyCap: c.tavilyCap, maxQueries: c.scoutMaxQueries }, actor);
}

let ticking = false;

export async function insightsTick(store: InsightsStore = insightsStore(), now = new Date()): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const beat = await store.get<{ at: string }>('_shared', 'heartbeat', 'insights');
    await store.put('_shared', 'heartbeat', 'insights', { at: now.toISOString() });
    for (const ws of workspaces().filter((w) => w.real && w.projectSlug && w.serviceAccess)) {
      const deps = reportDeps(ws, store);
      await incidentStep(ws, deps, beat?.at ?? null).catch((err) => console.error('[insights] incidents:', (err as Error).message));
      await dailyReportStep(ws, deps).catch((err) => console.error('[insights] daily report:', (err as Error).message));
      const { date, minutes } = cairoClock(now);
      const sunday = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(now) === 'Sun';
      if (sunday && minutes >= 9 * 60 && insightsConfig().tavilyKey && (await jobAllowed(store, ws, 'scout')).ok) {
        if (await store.claim(ws.slug, 'scout-weekly', date, { at: now.toISOString() })) {
          await scoutNow(ws, 'scheduler', store).catch((err) => console.error('[insights] scout:', (err as Error).message));
        }
      }
    }
  } finally {
    ticking = false;
  }
}

export function startInsightsSchedule(): void {
  if (process.env.INSIGHTS_SCHEDULE === 'off') return;
  const run = () => void insightsTick().catch((err) => console.error('[insights]', (err as Error).message));
  setTimeout(run, 60_000).unref();
  setInterval(run, 5 * 60_000).unref();
}
