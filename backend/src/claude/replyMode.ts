/**
 * The bot's reply switch (owner, 2026-12-18): per project and channel, off / draft / live.
 *
 *   off   = nothing is prepared; the owner gets the conversation.
 *   draft = the seller prepares the reply as usual, it is kept in bot_drafts for the owner, and nothing reaches the
 *           customer (the default: the owner turns a channel to live himself once he trusts the drafts);
 *   live  = the seller answers by itself. Complaints, order / payment / refund changes and private details still go
 *           to the owner (classifyInbound), whatever the bot wrote.
 *
 * Workflows 03 and 06 read the same switch straight from the database (Find Project), so even when the backend is
 * down nothing is sent to a customer unless the channel is live.
 */
import { createHash } from 'node:crypto';
import { query } from '../db/pool.js';

export const REPLY_MODES = ['off', 'draft', 'live'] as const;
export type ReplyMode = (typeof REPLY_MODES)[number];
export const BOT_CHANNELS = ['whatsapp', 'messenger', 'instagram', 'tiktok'] as const;
export type BotChannel = (typeof BOT_CHANNELS)[number];
export const DEFAULT_REPLY_MODE: ReplyMode = 'draft';

/** TikTok has no message API this system may use (no approved TikTok Business Messaging access): never live. */
export const UNSUPPORTED_CHANNELS: ReadonlySet<BotChannel> = new Set(['tiktok']);

export type InboundCategory =
  | 'greeting'
  | 'availability'
  | 'price'
  | 'shipping'
  | 'returns'
  | 'colours'
  | 'photos'
  | 'new_order'
  | 'complaint'
  | 'transaction'
  | 'sensitive'
  | 'other';

/** Questions the seller answers from the catalog, the shipping table and the published policy. */
export const ROUTINE: ReadonlySet<InboundCategory> = new Set(['greeting', 'availability', 'price', 'shipping', 'returns', 'colours', 'photos', 'new_order']);
/** Always a person, even when the channel is live. */
export const ALWAYS_HUMAN: ReadonlySet<InboundCategory> = new Set(['complaint', 'transaction', 'sensitive']);

const HUMAN_REASON: Record<string, string> = {
  complaint: 'عندها شكوى أو زعلانة: محتاجة رد منك إنت.',
  transaction: 'بتسأل على طلب قديم أو فلوس أو استرجاع أو إلغاء: ده قرارك إنت، البوت مبيغيرش طلبات ولا فلوس.',
  sensitive: 'بعتت بيانات خاصة (رقم كارت أو رقم قومي أو باسورد): رد إنت ومتطلبش بيانات زي دي.',
};

/** أإآ -> ا, ة -> ه, ى -> ي, Arabic digits -> 0-9, no tatweel or diacritics. */
export function normaliseArabic(text: string): string {
  return String(text ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

const has = (t: string, words: RegExp) => words.test(t);

/**
 * What a customer message is about, from its words only (no model). The first match wins, in this order:
 * private details, complaint, order / money changes, then the routine questions.
 */
export function classifyInbound(text: string): InboundCategory {
  const raw = String(text ?? '');
  const t = normaliseArabic(raw);
  const digits = t.replace(/[\s-]/g, '');
  // A card number (13-19 digits), an Egyptian national id (14 digits starting 2 or 3), a password or a code.
  if (/\d{13,19}/.test(digits) || has(t, /(باسورد|كلمه السر|password|رمز التحقق|كود التحقق|otp|cvv|الرقم القومي|رقم البطاقه)/)) return 'sensitive';
  if (has(t, /(شكوي|اشتكي|زعلانه|زعلان|مستاءه|نصب|نصابين|حراميه|اسوا|وحش|مش راضيه|بايظ|مقطوع|غلط في الطلب|جالي غلط|متاخر|اتاخر|لسه موصلش|ماوصلش|موصلش|مدير|المسؤول)/)) return 'complaint';
  if (has(t, /(استرداد|فلوسي|رجعولي|الغي|الغاء|كنسل|cancel|refund|غيري الطلب|عدلي الطلب|تعديل الطلب|طلبي|اوردري|الاوردر بتاعي|رقم الطلب|حولت|تحويل|فودافون كاش|انستاباي|instapay|دفعت)/)) return 'transaction';
  // Returns and exchanges: a question about the published policy is routine, a return of her own piece is not.
  if (has(t, /(استرجاع|ارجاع|ارجع|ترجيع|استبدال|ابدل|بدل)/) || has(t, /سياسه/)) {
    return has(t, /(ينفع|ممكن|لو |سياسه|ازاي|ايه|كام يوم|مده)/) ? 'returns' : 'transaction';
  }
  if (has(t, /(شحن|توصيل|بتوصلو|محافظه|المحافظات|يوصل امتي|مده التوصيل)/)) return 'shipping';
  if (has(t, /(على الطبيعه|علي الطبيعه|صور حقيقيه|صوره حقيقيه|فيديو|صوره|صور)/)) return 'photos';
  if (has(t, /(لون|الوان|الالوان|اسود|ابيض|كحلي|بيج|color|colour)/)) return 'colours';
  if (has(t, /(سعر|بكام|كام|السعر|price|تمن|ثمن)/)) return 'price';
  if (has(t, /(متاح|موجود|متوفر|فيه منه|خلص|available|مقاس|مقاسات)/)) return 'availability';
  if (has(t, /(عايزه اطلب|عاوزه اطلب|اطلب|احجز|هاخد|عايزه اشتري|اشتري)/)) return 'new_order';
  if (has(t, /^(\s*)(سلام|السلام|اهلا|هاي|hi|hello|مساء|صباح)/)) return 'greeting';
  return 'other';
}

/** The owner's reason when a category always needs him; undefined for the rest. */
export function humanReasonFor(category: InboundCategory): string | undefined {
  return ALWAYS_HUMAN.has(category) ? HUMAN_REASON[category] : undefined;
}

export const DRAFT_REASON = 'البوت لسه في وضع المسودة: حضّر رد ومبعتهوش. الرد المقترح مستنيك في زهزه.';
export const OFF_REASON = 'البوت مقفول على القناة دي: رد إنت على العميلة.';

export function isReplyMode(value: unknown): value is ReplyMode {
  return typeof value === 'string' && (REPLY_MODES as readonly string[]).includes(value);
}
export function isBotChannel(value: unknown): value is BotChannel {
  return typeof value === 'string' && (BOT_CHANNELS as readonly string[]).includes(value);
}

/** The switch for one project and channel. Any doubt (no row, no table, no database) is draft, never live. */
export async function replyModeFor(projectId: string | null | undefined, channel: BotChannel): Promise<ReplyMode> {
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId) || UNSUPPORTED_CHANNELS.has(channel)) return DEFAULT_REPLY_MODE;
  try {
    const [row] = await query(`SELECT mode FROM bot_reply_modes WHERE project_id = $1 AND channel = $2`, [projectId, channel]);
    return isReplyMode(row?.mode) ? row.mode : DEFAULT_REPLY_MODE;
  } catch {
    return DEFAULT_REPLY_MODE;
  }
}

export interface ChannelSwitch {
  channel: BotChannel;
  mode: ReplyMode;
  supported: boolean;
  updatedAt: string | null;
}

export async function replyModes(projectId: string): Promise<ChannelSwitch[]> {
  const rows = await query(`SELECT channel, mode, updated_at FROM bot_reply_modes WHERE project_id = $1`, [projectId]).catch(() => []);
  return BOT_CHANNELS.map((channel) => {
    const row = rows.find((r) => r.channel === channel);
    const supported = !UNSUPPORTED_CHANNELS.has(channel);
    return {
      channel,
      mode: supported && isReplyMode(row?.mode) ? row.mode : supported ? DEFAULT_REPLY_MODE : 'off',
      supported,
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  });
}

export async function setReplyMode(projectId: string, channel: BotChannel, mode: ReplyMode, actor: string): Promise<void> {
  await query(
    `INSERT INTO bot_reply_modes (project_id, channel, mode, updated_at) VALUES ($1, $2, $3, NOW())
     ON CONFLICT (project_id, channel) DO UPDATE SET mode = EXCLUDED.mode, updated_at = NOW()`,
    [projectId, channel, mode]
  );
  await query(`INSERT INTO autopilot_audit (workspace, actor, action, detail) VALUES ($1, $2, 'bot_reply_mode', $3::jsonb)`, [
    projectId,
    actor,
    JSON.stringify({ channel, mode }),
  ]).catch(() => undefined);
}

/** A stable id for a message when the webhook gave none (same phone, text and minute = same message). */
export function fallbackMessageId(phone: string | undefined, text: string, at = new Date()): string {
  const minute = Math.floor(at.getTime() / 60_000);
  return `h-${createHash('sha256').update(`${phone ?? ''}|${text}|${minute}`).digest('hex').slice(0, 24)}`;
}

/** Keeps the prepared reply once per delivered message (a repeated webhook delivery is the same draft). */
export async function saveDraft(d: {
  projectId: string;
  channel: BotChannel;
  messageId: string;
  phone?: string;
  incoming: string;
  replyText: string;
  category: InboundCategory;
  needsHuman: boolean;
  humanReason?: string;
}): Promise<{ id: string | null; duplicate: boolean }> {
  try {
    const rows = await query(
      `INSERT INTO bot_drafts (project_id, channel, message_id, phone, incoming, reply_text, category, needs_human, human_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (project_id, channel, message_id) DO NOTHING RETURNING id`,
      [d.projectId, d.channel, d.messageId.slice(0, 200), d.phone ?? null, d.incoming.slice(0, 4000), d.replyText.slice(0, 4000), d.category, d.needsHuman, d.humanReason ?? null]
    );
    if (rows[0]) return { id: rows[0].id, duplicate: false };
    const [old] = await query(`SELECT id FROM bot_drafts WHERE project_id = $1 AND channel = $2 AND message_id = $3`, [d.projectId, d.channel, d.messageId.slice(0, 200)]);
    return { id: old?.id ?? null, duplicate: true };
  } catch (err) {
    console.error('[bot] could not keep the draft:', (err as Error).message);
    return { id: null, duplicate: false };
  }
}

export interface BotDraft {
  id: string;
  channel: string;
  phone: string | null;
  incoming: string;
  replyText: string;
  category: InboundCategory;
  needsHuman: boolean;
  humanReason: string | null;
  status: 'waiting' | 'used' | 'dismissed';
  createdAt: string;
}

export async function listDrafts(projectId: string, limit = 50): Promise<BotDraft[]> {
  const rows = await query(
    `SELECT * FROM bot_drafts WHERE project_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [projectId, Math.min(200, Math.max(1, limit))]
  ).catch(() => []);
  return rows.map((r) => ({
    id: r.id,
    channel: r.channel,
    phone: r.phone,
    incoming: r.incoming,
    replyText: r.reply_text,
    category: r.category,
    needsHuman: r.needs_human,
    humanReason: r.human_reason,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function markDraft(projectId: string, draftId: string, status: 'used' | 'dismissed'): Promise<boolean> {
  const rows = await query(`UPDATE bot_drafts SET status = $3 WHERE id = $2 AND project_id = $1 RETURNING id`, [projectId, draftId, status]);
  return rows.length > 0;
}

/** For the daily report: drafts and the conversations that need the owner, last 24 hours. */
export async function draftCounts(projectId: string): Promise<{ drafts: number; handoffs: number }> {
  const [row] = await query(
    `SELECT COUNT(*)::int AS drafts, COUNT(*) FILTER (WHERE needs_human)::int AS handoffs
     FROM bot_drafts WHERE project_id = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
    [projectId]
  ).catch(() => []);
  return { drafts: row?.drafts ?? 0, handoffs: row?.handoffs ?? 0 };
}
