/**
 * Owner alerts on WhatsApp for free (owner, 2026-12-12: no payment card, no paid templates).
 *
 * WhatsApp delivers a free text to a phone only within 24 hours of a message from that phone to the bot
 * number. So:
 *  - every alert (new store order, a customer needs the owner, a deal is ready, the Friday report) is saved
 *    in `owner_alerts` and is always on the dashboard (notifications, weekly reports);
 *  - it goes out at once while the owner's window is open (he wrote to the bot number in the last 24 h);
 *  - otherwise it waits, and every waiting alert is delivered together (short) as the answer to the next
 *    message the owner sends to the bot number. The bot recognises the owner's alert numbers and answers
 *    him with the waiting alerts or a short status, never with the sales talk.
 * The owner keeps the window open by sending any message (e.g. "صباح الخير") to the bot number once a day.
 * WHATSAPP_ALERT_TEMPLATE (paid) is optional: when set, a closed window uses it instead of waiting.
 */
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { alertTemplateSet, sendWhatsAppTemplate, sendWhatsAppText } from '../integrations/whatsappSender.js';
import { normalizePhone } from '../lib/phone.js';

export type OwnerAlertKind = 'store_order' | 'needs_human' | 'deal_ready' | 'weekly_digest' | 'other';

/** WhatsApp says 24 hours; ten minutes less, so a message is never sent into a window that just closed. */
const WINDOW_MS = 24 * 60 * 60_000 - 10 * 60_000;
/** The answer to the owner holds at most this many alerts in full; the rest are counted. */
const MAX_IN_REPLY = 12;
const MAX_REPLY_CHARS = 3_900;

export interface OwnerAlertInput {
  projectId?: string | null;
  /** The project's alert phone; OWNER_PHONE when empty. */
  phone?: string | null;
  kind: OwnerAlertKind;
  /** The whole alert, Egyptian Arabic, starting with "زهزه:". */
  text: string;
  /** One or two lines for the summary of waiting alerts; the first 300 characters of text when empty. */
  short?: string;
  /** weekly_reports.id of a Friday report. */
  refId?: string | null;
}

export interface OwnerAlertResult {
  id: string | null;
  phone: string;
  sent: boolean;
  /** Waiting for the owner's next message to the bot number. */
  pending: boolean;
  /** The owner wrote in the last 24 hours: free text reaches him now. */
  windowOpen: boolean;
  via?: 'direct' | 'template';
  reason?: string;
}

/** Every phone that receives owner alerts: each project's deal, escalation and Friday report phone, and OWNER_PHONE. */
export async function ownerPhones(): Promise<Set<string>> {
  const rows = await query(
    `SELECT deal_alert_phone, escalation_phone, weekly_digest_phone FROM projects WHERE status = 'active'`
  ).catch(() => []);
  const phones = new Set<string>();
  const add = (raw: unknown) => {
    const phone = normalizePhone(typeof raw === 'string' ? raw : '');
    if (phone) phones.add(phone);
  };
  add(config.ownerPhone);
  for (const r of rows) [r.deal_alert_phone, r.escalation_phone, r.weekly_digest_phone].forEach(add);
  return phones;
}

export async function isOwnerPhone(raw: string | null | undefined): Promise<boolean> {
  const phone = normalizePhone(raw);
  return Boolean(phone && (await ownerPhones()).has(phone));
}

/** When the phone last wrote to the bot number, or null. */
export async function lastOwnerInbound(phone: string): Promise<Date | null> {
  const [row] = await query(`SELECT last_inbound_at FROM owner_contacts WHERE phone = $1`, [phone]).catch(() => []);
  return row ? new Date(row.last_inbound_at) : null;
}

export function windowIsOpen(lastInbound: Date | null, now = Date.now()): boolean {
  return Boolean(lastInbound && now - lastInbound.getTime() < WINDOW_MS);
}

async function markDelivered(ids: string[], via: 'direct' | 'template' | 'owner_reply'): Promise<void> {
  if (!ids.length) return;
  const rows = await query(
    `UPDATE owner_alerts SET delivered_at = NOW(), delivered_via = $2, last_error = NULL
     WHERE id = ANY($1::uuid[]) AND delivered_at IS NULL RETURNING ref_id, phone`,
    [ids, via]
  );
  // A delivered Friday report counts as sent on the reports screen.
  for (const r of rows) {
    if (r.ref_id) await query(`UPDATE weekly_reports SET sent_at = NOW(), sent_to_phone = $2 WHERE id = $1 AND sent_at IS NULL`, [r.ref_id, r.phone]);
  }
}

/** Once a day on the dashboard: "your alerts are waiting for a message from you". */
async function nudgeOnDashboard(phone: string, projectId: string | null | undefined): Promise<void> {
  const [row] = await query(
    `INSERT INTO owner_contacts (phone, last_inbound_at, nudged_at) VALUES ($1, 'epoch', NOW())
     ON CONFLICT (phone) DO UPDATE SET nudged_at = NOW()
       WHERE owner_contacts.nudged_at IS NULL OR owner_contacts.nudged_at < NOW() - INTERVAL '20 hours'
     RETURNING phone`,
    [phone]
  );
  if (!row) return;
  const local = phone.replace(/^\+20/, '0');
  const message = `ابعت أي رسالة (زي «صباح الخير») من رقمك ${local} لرقم البوت على واتساب، وكل التنبيهات اللي فاتتك هتوصلك على طول. واتساب مش بيوصّل التنبيهات ببلاش غير لرقم كلّم البوت في آخر 24 ساعة.`;
  await query(
    `INSERT INTO notifications (project_id, type, title, title_ar, message, message_ar, target_tab)
     VALUES ($1, 'human_handoff', 'Your WhatsApp alerts are waiting', 'التنبيهات مستنية رسالة منك', $2, $2, 'whatsapp-leads')`,
    [projectId ?? null, message]
  );
}

/**
 * Saves the alert and sends it when it can arrive for free (or with the optional template). Never throws for
 * WhatsApp trouble: the result says what happened.
 */
export async function notifyOwner(input: OwnerAlertInput): Promise<OwnerAlertResult> {
  const phone = normalizePhone(input.phone || '') ?? normalizePhone(config.ownerPhone);
  const text = input.text.trim().slice(0, 4096);
  if (!phone) return { id: null, phone: '', sent: false, pending: false, windowOpen: false, reason: 'No alert phone is set for this project (deal alert phone or OWNER_PHONE).' };
  const short = (input.short?.trim() || text.split('\n').slice(0, 3).join(' · ')).slice(0, 300);
  const [saved] = await query(
    `INSERT INTO owner_alerts (project_id, phone, kind, body, short_body, ref_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [input.projectId ?? null, phone, input.kind, text, short, input.refId ?? null]
  );
  const open = windowIsOpen(await lastOwnerInbound(phone));
  const base = { id: saved.id as string, phone, windowOpen: open };
  if (config.demoMode) return { ...base, sent: false, pending: true, reason: 'Demo mode: the alert was saved, not sent.' };

  if (open) {
    const result = await sendWhatsAppText(phone, text);
    if (result.sent) {
      await markDelivered([saved.id], 'direct');
      return { ...base, sent: true, pending: false, via: 'direct' };
    }
    await query(`UPDATE owner_alerts SET last_error = $2 WHERE id = $1`, [saved.id, result.reason ?? null]);
    return { ...base, sent: false, pending: true, reason: result.reason };
  }
  if (alertTemplateSet()) {
    const result = await sendWhatsAppTemplate(phone, text);
    if (result.sent) {
      await markDelivered([saved.id], 'template');
      return { ...base, sent: true, pending: false, via: 'template' };
    }
    await query(`UPDATE owner_alerts SET last_error = $2 WHERE id = $1`, [saved.id, result.reason ?? null]);
  }
  await nudgeOnDashboard(phone, input.projectId).catch((err) => console.error('[alerts] reminder failed:', (err as Error).message));
  return {
    ...base,
    sent: false,
    pending: true,
    reason: 'Waiting: the owner has not written to the bot number in the last 24 hours. It goes out with his next message.',
  };
}

// --- The owner writes to the bot number -----------------------------------------------------------------

const cairoTime = (d: Date) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }).format(d);
const cairoDayTime = (d: Date) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(d);

const KIND_ICON: Record<OwnerAlertKind, string> = {
  store_order: '🛍️',
  needs_human: '🙋',
  deal_ready: '✅',
  weekly_digest: '📊',
  other: '🔔',
};

export interface OwnerReply {
  replyText: string;
  delivered: number;
}

/** The answer to a message from an owner phone: waiting alerts first, else a short status. Marks them delivered. */
export async function answerOwner(rawPhone: string, text: string): Promise<OwnerReply> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return { replyText: 'أهلاً 👋', delivered: 0 };
  await query(
    `INSERT INTO owner_contacts (phone, last_inbound_at, last_text) VALUES ($1, NOW(), $2)
     ON CONFLICT (phone) DO UPDATE SET last_inbound_at = NOW(), last_text = EXCLUDED.last_text`,
    [phone, text.slice(0, 500)]
  );
  const openUntil = new Date(Date.now() + 24 * 60 * 60_000);
  const pending = await query(
    `SELECT a.id, a.kind, a.body, a.short_body, a.created_at, COALESCE(NULLIF(p.name_ar, ''), p.name) AS project
     FROM owner_alerts a LEFT JOIN projects p ON p.id = a.project_id
     WHERE a.phone = $1 AND a.delivered_at IS NULL AND a.created_at > NOW() - INTERVAL '14 days'
     ORDER BY a.created_at`,
    [phone]
  );

  if (pending.length) {
    const lines: string[] = [];
    let used = 0;
    const shown: string[] = [];
    for (const a of pending.slice(0, MAX_IN_REPLY)) {
      // One alert alone is sent in full; several are shortened.
      const body = pending.length === 1 ? a.body : `${KIND_ICON[a.kind as OwnerAlertKind] ?? '🔔'} ${cairoTime(new Date(a.created_at))}: ${String(a.short_body || a.body).replace(/^زهزه:\s*/, '')}`;
      if (used + body.length > MAX_REPLY_CHARS) break;
      lines.push(body);
      used += body.length + 2;
      shown.push(a.id);
    }
    const rest = pending.length - shown.length;
    const head = pending.length === 1 ? 'أهلاً 👋 فاتك تنبيه:' : `أهلاً 👋 فاتك ${pending.length} تنبيهات:`;
    const replyText = [head, '', ...lines, ...(rest > 0 ? ['', `و${rest} كمان في الداشبورد (التنبيهات).`] : []), '', `التنبيهات الجديدة هتوصلك هنا لحد ${cairoDayTime(openUntil)}.`]
      .join('\n')
      .slice(0, 4096);
    await markDelivered(shown, 'owner_reply');
    return { replyText, delivered: shown.length };
  }

  // Nothing waiting: a short status of today (Cairo).
  const [today] = await query(
    `SELECT
       (SELECT COUNT(*) FROM whatsapp_leads WHERE (created_at AT TIME ZONE 'Africa/Cairo')::date = (NOW() AT TIME ZONE 'Africa/Cairo')::date)::int AS leads,
       (SELECT COUNT(*) FROM whatsapp_leads WHERE needs_human AND status NOT IN ('won', 'lost'))::int AS waiting,
       (SELECT COUNT(*) FROM store_orders WHERE (received_at AT TIME ZONE 'Africa/Cairo')::date = (NOW() AT TIME ZONE 'Africa/Cairo')::date)::int AS orders`
  ).catch(() => [{ leads: 0, waiting: 0, orders: 0 }]);
  const replyText = [
    'أهلاً 👋 مفيش تنبيهات جديدة.',
    `النهارده: ${today.leads} عميل جديد، ${today.orders} طلب من الموقع، و${today.waiting} مستنيين رد منك.`,
    `التنبيهات هتوصلك هنا لحد ${cairoDayTime(openUntil)}. ابعتلي أي رسالة كل يوم عشان تفضل توصل.`,
  ].join('\n');
  return { replyText, delivered: 0 };
}

/** For the dashboard and the go-live check: the owner phones, when each last wrote, and what waits. */
export async function ownerAlertStatus(): Promise<Array<{ phone: string; lastInboundAt: string | null; windowOpen: boolean; pending: number }>> {
  const phones = [...(await ownerPhones())];
  if (!phones.length) return [];
  const rows = await query(
    `SELECT p.phone, c.last_inbound_at, (SELECT COUNT(*) FROM owner_alerts a WHERE a.phone = p.phone AND a.delivered_at IS NULL)::int AS pending
     FROM unnest($1::text[]) AS p(phone) LEFT JOIN owner_contacts c ON c.phone = p.phone`,
    [phones]
  );
  return rows.map((r) => {
    const last = r.last_inbound_at && new Date(r.last_inbound_at).getTime() > 0 ? new Date(r.last_inbound_at) : null;
    return { phone: r.phone, lastInboundAt: last?.toISOString() ?? null, windowOpen: windowIsOpen(last), pending: r.pending };
  });
}
