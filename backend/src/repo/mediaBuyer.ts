/**
 * Media buyer storage and execution. The rules themselves are in mediaBuyer.engine.ts (shared with the
 * dashboard). Changes to Meta are made by the n8n workflow 05-media-buyer.json, which reads
 * GET /api/media-buyer/queue and reports each result; in demo mode the backend applies them itself.
 */
import { config } from '../config/env.js';
import { query, withTransaction, type Db } from '../db/pool.js';
import { HttpError } from '../routes/http.js';
import { loadBootstrapState, mapBuyerAction } from './bootstrap.js';
import type { MediaBuyerAction, MediaBuyerMode } from './domain.js';
import { planMediaBuys, recentlyChanged, spentThisMonth } from './mediaBuyer.engine.js';
import { findProject } from './mutations.js';
import { cairoDay } from './time.js';

/** Budget changes and stops that n8n makes on Meta. */
const META_KINDS = ['scale_up', 'scale_down', 'pause'];

export async function setMediaBuyer(projectId: string, patch: { mode?: MediaBuyerMode; monthlyBudgetEgp?: number }): Promise<void> {
  const project = await findProject(projectId);
  await query(
    `UPDATE projects SET media_buyer_mode = COALESCE($2, media_buyer_mode), ad_monthly_budget_egp = COALESCE($3, ad_monthly_budget_egp) WHERE id = $1`,
    [project.id, patch.mode ?? null, patch.monthlyBudgetEgp ?? null]
  );
  if (patch.mode === 'off') {
    await query(`UPDATE media_buyer_actions SET status = 'dismissed', decided_at = NOW(), error = 'الميديا باير اتقفل' WHERE project_id = $1 AND status = 'proposed'`, [project.id]);
  }
}

/** Reads the ads of one project ('all' = every active project) and stores the plan. Returns new action ids. */
export async function runMediaBuyer(projectId: string): Promise<{ created: string[]; projects: number }> {
  const state = await loadBootstrapState();
  const today = cairoDay();
  const created: string[] = [];
  let projects = 0;
  for (const project of state.projects) {
    if ((projectId !== 'all' && project.id !== projectId && project.slug !== projectId) || project.status !== 'active') continue;
    const mode = project.mediaBuyerMode ?? 'suggest';
    if (mode === 'off') continue;
    projects += 1;
    const plan = planMediaBuys({
      project, campaigns: state.campaigns, posts: state.posts, leads: state.leads, today,
      spentThisMonthEgp: spentThisMonth(state.snapshots, project.id, today),
      recentlyChanged: recentlyChanged(state.buyerActions),
    });
    await withTransaction(async (tx) => {
      const { rows: open } = await tx.query(
        `SELECT id, action_key, kind, status FROM media_buyer_actions WHERE project_id = $1 AND status IN ('proposed', 'approved') FOR UPDATE`,
        [project.id]
      );
      const wanted = new Map(plan.decisions.map((d) => [d.key, d]));
      for (const row of open) {
        const d = wanted.get(row.action_key);
        if (row.status === 'approved') {
          wanted.delete(row.action_key); // already on its way to Meta
        } else if (d && d.kind === row.kind) {
          await tx.query(
            `UPDATE media_buyer_actions SET title = $2, reason = $3, current_daily_egp = $4, proposed_daily_egp = $5 WHERE id = $1`,
            [row.id, d.title, d.reason, d.currentDailyEgp, d.proposedDailyEgp]
          );
          wanted.delete(row.action_key);
        } else {
          await tx.query(`UPDATE media_buyer_actions SET status = 'dismissed', decided_at = NOW(), error = 'مبقاش لازم' WHERE id = $1`, [row.id]);
        }
      }
      for (const d of wanted.values()) {
        const auto = mode === 'auto' && d.automatic;
        const { rows } = await tx.query(
          `INSERT INTO media_buyer_actions (project_id, campaign_id, post_id, kind, status, action_key, title, reason, current_daily_egp, proposed_daily_egp, automatic, decided_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          [project.id, d.campaignId, d.postId, d.kind, auto ? 'approved' : 'proposed', d.key, d.title, d.reason, d.currentDailyEgp, d.proposedDailyEgp, d.automatic, auto ? new Date() : null]
        );
        created.push(rows[0].id);
      }
    });
  }
  if (config.demoMode) await applyApprovedLocally();
  return { created, projects };
}

/** The ad row follows the change, so the dashboard shows the new budget at once. */
async function applyLocally(tx: Db, action: MediaBuyerAction): Promise<void> {
  if (action.campaignId && action.kind === 'pause') {
    await tx.query(`UPDATE paid_ad_campaigns SET status = 'paused', updated_at = NOW() WHERE id = $1`, [action.campaignId]);
  } else if (action.campaignId && (action.kind === 'scale_up' || action.kind === 'scale_down') && action.proposedDailyEgp !== null) {
    await tx.query(`UPDATE paid_ad_campaigns SET daily_budget_egp = $2, updated_at = NOW() WHERE id = $1`, [action.campaignId, action.proposedDailyEgp]);
  }
  await tx.query(`UPDATE media_buyer_actions SET status = 'applied', applied_at = NOW(), error = NULL WHERE id = $1`, [action.id]);
}

/** Demo mode has no Meta: approved changes are made right here. */
async function applyApprovedLocally(): Promise<void> {
  await withTransaction(async (tx) => {
    const { rows } = await tx.query(`SELECT * FROM media_buyer_actions WHERE status = 'approved' FOR UPDATE`);
    for (const row of rows) await applyLocally(tx, mapBuyerAction(row));
  });
}

/** Asks n8n to make the approved changes now instead of at the next scheduled run. Never fails the request. */
function nudgeWorkflow(): void {
  fetch(`${config.n8nInternalUrl}/webhook/orbit-run-buyer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Service-Token': config.serviceToken },
    body: JSON.stringify({ trigger: 'approved' }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}

export async function decideBuyerAction(id: string, decision: 'approve' | 'dismiss'): Promise<void> {
  let sendToMeta = false;
  await withTransaction(async (tx) => {
    const { rows } = await tx.query('SELECT * FROM media_buyer_actions WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw new HttpError(404, 'Suggestion not found.', { ar: 'الاقتراح ده مبقاش موجود.' });
    const action = mapBuyerAction(rows[0]);
    if (action.status !== 'proposed') {
      throw new HttpError(409, 'This suggestion was already decided.', { ar: 'الاقتراح ده اتعمل فيه قرار خلاص. حدّث الصفحة.' });
    }
    if (decision === 'dismiss') {
      await tx.query(`UPDATE media_buyer_actions SET status = 'dismissed', decided_at = NOW() WHERE id = $1`, [id]);
      return;
    }
    // Boosts and new pictures are done by the owner: approving records it.
    if (!META_KINDS.includes(action.kind) || config.demoMode) {
      await tx.query(`UPDATE media_buyer_actions SET decided_at = NOW() WHERE id = $1`, [id]);
      await applyLocally(tx, action);
      return;
    }
    await tx.query(`UPDATE media_buyer_actions SET status = 'approved', decided_at = NOW() WHERE id = $1`, [id]);
    sendToMeta = true;
  });
  if (sendToMeta) nudgeWorkflow();
}

/** For n8n: approved budget changes and stops, with what Meta needs to find the campaign. */
export async function buyerQueue(): Promise<{ demoMode: boolean; actions: Record<string, unknown>[] }> {
  const rows = await query(
    `SELECT a.id, a.kind, a.proposed_daily_egp, a.title, c.platform, c.external_campaign_id, c.campaign_name, p.name AS project_name
     FROM media_buyer_actions a
     JOIN paid_ad_campaigns c ON c.id = a.campaign_id
     JOIN projects p ON p.id = a.project_id
     WHERE a.status = 'approved' AND a.kind = ANY($1)
     ORDER BY a.decided_at, a.id LIMIT 50`,
    [META_KINDS]
  );
  return { demoMode: config.demoMode, actions: rows };
}

/** n8n reports what Meta said. */
export async function recordBuyerResult(id: string, ok: boolean, error?: string): Promise<void> {
  await withTransaction(async (tx) => {
    const { rows } = await tx.query('SELECT * FROM media_buyer_actions WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw new HttpError(404, 'Suggestion not found.');
    if (rows[0].status !== 'approved') return; // reported twice
    if (ok) await applyLocally(tx, mapBuyerAction(rows[0]));
    else await tx.query(`UPDATE media_buyer_actions SET status = 'failed', error = $2 WHERE id = $1`, [id, (error || 'Meta refused the change').slice(0, 300)]);
  });
}
