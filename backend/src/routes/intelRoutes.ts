import { hasServiceToken } from '../auth/session.js';
import { notifyOwner, ownerAlertStatus, type OwnerAlertKind } from '../alerts/ownerAlerts.js';
import { getWinningPatterns, runCompetitorRadar } from '../intel/competitorRadar.js';
import { loadBootstrapState } from '../repo/bootstrap.js';
import { findProject } from '../repo/mutations.js';
import { HttpError, type Route } from './http.js';

const ALERT_KINDS: OwnerAlertKind[] = ['store_order', 'needs_human', 'deal_ready', 'weekly_digest', 'other'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replaceAll('\u0000', '').trim().slice(0, max) : '');

/** Competitor radar and owner alerts. Behind the login (dashboard session or n8n service token). */
export const intelRoutes: Route[] = [
  {
    // The dashboard button "دوّر على المنافسين" and n8n. Takes up to two minutes (Google Search).
    method: 'POST',
    path: '/api/projects/:id/competitor-radar/run',
    handler: async ({ req, params }) => {
      const project = await findProject(params.id);
      const radar = await runCompetitorRadar(project.id, { manual: !hasServiceToken(req) });
      return { ...(await loadBootstrapState()), radar };
    },
  },
  {
    // For the content generator: what works at the competitors (null until the radar found something).
    method: 'GET',
    path: '/api/projects/:id/winning-patterns',
    handler: async ({ params }) => {
      const project = await findProject(params.id);
      return { projectId: project.id, patterns: await getWinningPatterns(project.id) };
    },
  },
  {
    // Workflows 03, 04 and 06: one owner alert. Sent at once when the owner's 24-hour window is open, else kept
    // until his next message to the bot number. Always answers 200 with what happened.
    method: 'POST',
    path: '/api/owner-alerts',
    handler: async ({ body }) => {
      const kind = body.kind as OwnerAlertKind;
      if (!ALERT_KINDS.includes(kind)) throw new HttpError(400, `Field "kind" must be one of: ${ALERT_KINDS.join(', ')}.`);
      const alert = text(body.text, 4096);
      if (!alert) throw new HttpError(400, 'Field "text" (non-empty string) is required.');
      const projectId = text(body.projectId, 40);
      const refId = text(body.refId, 40);
      return notifyOwner({
        projectId: UUID.test(projectId) ? projectId : null,
        phone: text(body.phone, 40) || null,
        kind,
        text: alert,
        short: text(body.short, 300) || undefined,
        refId: UUID.test(refId) ? refId : null,
      });
    },
  },
  {
    method: 'GET',
    path: '/api/owner-alerts/status',
    handler: async () => ({ phones: await ownerAlertStatus() }),
  },
];
