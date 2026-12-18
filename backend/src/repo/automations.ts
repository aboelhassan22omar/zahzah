import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { HttpError } from '../routes/http.js';
import { WORKFLOWS, type WorkflowDefinition } from './workflows.js';

/** The content workflow may write a whole day of posts before it answers. */
const RUN_TIMEOUT_MS = 240_000;
const CHECK_TIMEOUT_MS = 10_000;

function findWorkflow(id: string): WorkflowDefinition {
  const workflow = WORKFLOWS.find((w) => w.id === id);
  if (!workflow) throw new HttpError(404, 'Automation not found.', { ar: 'مش لاقيين الشغلانة دي.' });
  return workflow;
}

/** Owner, 2026-12-18: the posting run stays off while posts and videos are off (CONTENT_ENGINE). */
function refuseWhileContentOff(id: string): void {
  if (id === 'wf-01' && !config.contentEngine) {
    throw new HttpError(409, 'Posts and videos are switched off for now.', { ar: 'البوستات والفيديوهات مقفولة دلوقتي.' });
  }
}

export async function toggleAutomation(id: string): Promise<void> {
  const workflow = findWorkflow(id);
  refuseWhileContentOff(workflow.id);
  await query(
    `INSERT INTO workflow_settings (id, filename, is_active) VALUES ($1, $2, FALSE)
     ON CONFLICT (id) DO UPDATE SET is_active = NOT workflow_settings.is_active, updated_at = NOW()`,
    [workflow.id, workflow.filename]
  );
}

async function callN8n(path: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; text: string }> {
  try {
    const response = await fetch(`${config.n8nInternalUrl}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, text: await response.text() };
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') {
      throw new HttpError(502, 'n8n did not answer in time. Check the run history in a minute.', { ar: 'الشغل التلقائي اتأخر في الرد. بص على اللي حصل كمان دقيقة.' });
    }
    throw new HttpError(502, 'n8n is not reachable. Check that the workflows container is running.', { ar: 'الشغل التلقائي مش شغال دلوقتي. لازم يتشغل على الجهاز.' });
  }
}

/** There is no message to send by hand, so prove that n8n answers Meta's verification handshake. */
async function checkWhatsAppWebhook(workflow: WorkflowDefinition): Promise<void> {
  if (!config.whatsappVerifyToken) {
    throw new HttpError(409, 'Set WHATSAPP_VERIFY_TOKEN in .env to check the WhatsApp webhook.', { ar: 'واتساب لسه مش متوصل. محتاج WHATSAPP_VERIFY_TOKEN في ملف .env.' });
  }
  const startedAt = new Date();
  const challenge = randomBytes(8).toString('hex');
  const params = new URLSearchParams({
    'hub.mode': 'subscribe',
    'hub.verify_token': config.whatsappVerifyToken,
    'hub.challenge': challenge,
  });
  const hook = workflow.id === 'wf-06' ? 'messenger' : 'whatsapp';
  const { status, text } = await callN8n(`/webhook/${hook}?${params}`, {}, CHECK_TIMEOUT_MS);
  if (status === 404) throw new HttpError(502, 'The WhatsApp workflow is not imported or not active in n8n.', { ar: 'رد واتساب التلقائي مش متركب أو مش شغال.' });
  if (status !== 200 || !text.includes(challenge)) {
    throw new HttpError(502, 'The WhatsApp webhook answered, but not with the expected verification code.', { ar: 'واتساب رد بس مش بالكود الصح. راجع الإعدادات.' });
  }
  await query(
    `INSERT INTO automation_runs (workflow_name, trigger_type, status, items_processed, summary, started_at, finished_at)
     VALUES ($1, 'manual_check', 'success', 0, $4, $2, $3)`,
    [workflow.filename, startedAt, new Date(), `Manual check: the ${hook === 'messenger' ? 'Messenger and Instagram' : 'WhatsApp'} webhook is online and verified.`]
  );
}

export async function runAutomation(id: string): Promise<void> {
  const workflow = findWorkflow(id);
  refuseWhileContentOff(workflow.id);
  const [settings] = await query('SELECT is_active FROM workflow_settings WHERE id = $1', [id]);
  if (settings && !settings.is_active) {
    throw new HttpError(409, 'This automation is paused. Turn it on first, then run it.', { ar: 'الشغلانة دي واقفة. شغّلها الأول.' });
  }
  if (workflow.runWebhook === null) {
    await checkWhatsAppWebhook(workflow);
    return;
  }
  const { status } = await callN8n(
    workflow.runWebhook,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Token': config.serviceToken },
      body: JSON.stringify({ trigger: 'manual' }),
    },
    RUN_TIMEOUT_MS
  );
  if (status === 404) throw new HttpError(502, 'This workflow is not imported or not active in n8n.', { ar: 'الشغلانة دي مش متركبة أو مش شغالة.' });
  if (status >= 400) {
    throw new HttpError(502, `n8n reported an error while running this workflow (${status}). Open n8n to see the failed step.`, {
      ar: 'الشغلانة دي وقفت في النص. شوف اللي حصل في سجل التشغيل.',
    });
  }
}
