/**
 * New orders from the project's online store (owner, 2026-12-11).
 *
 *   POST /api/integrations/store/orders
 *   Authorization: Bearer ${STORE_WEBHOOK_SECRET}
 *   {"event":"order.created","project":"dar-al-amira","orderNumber":"...","createdAt":"ISO",
 *    "customer":{"name","phone","governorate","city","address"},
 *    "items":[{"name","slug","color","size","quantity","unitPriceEgp","lineTotalEgp"}],
 *    "subtotalEgp","shippingEgp","discountEgp","totalEgp","paymentMethod","notes","adminUrl"}
 *
 * Saved once per order number (a repeated delivery answers 200 and changes nothing), shown on the
 * customers screen, and sent to the owner on WhatsApp (the project's deal alert phone, else OWNER_PHONE) for free:
 * at once when the owner wrote to the bot number in the last 24 hours, else with his next message (alerts/ownerAlerts.ts).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { config } from '../config/env.js';
import { query, type Row } from '../db/pool.js';
import { notifyOwner } from '../alerts/ownerAlerts.js';
import { normalizePhone, waNumber } from '../lib/phone.js';
import { HttpError, type JsonBody } from '../routes/http.js';
import type { StoreOrder, StoreOrderItem } from '../repo/domain.js';
import { money } from './storeCatalog.js';

export const STORE_ORDERS_PATH = '/api/integrations/store/orders';

const PAYMENT_AR: Record<string, string> = {
  cod: 'كاش عند الاستلام',
  cash_on_delivery: 'كاش عند الاستلام',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستاباي',
};

/** Timing-safe: both sides are hashed first, so their lengths never differ. */
export function storeTokenMatches(header: string | undefined): boolean {
  const secret = config.storeWebhookSecret;
  const given = /^Bearer\s+(.+)$/i.exec(String(header ?? '').trim())?.[1]?.trim() ?? '';
  if (!secret || !given) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

const bad = (what: string) =>
  new HttpError(400, `Order rejected: ${what}.`, { ar: `الطلب ناقص أو مش مظبوط: ${what}.` });
const str = (value: unknown, max = 500): string => (typeof value === 'string' ? value.replaceAll('\u0000', '').trim().slice(0, max) : '');
const num = (value: unknown, field: string): number => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 100_000_000) throw bad(field);
  return Math.round(n * 100) / 100;
};
const optional = (value: unknown, max = 500): string | null => str(value, max) || null;

export interface IncomingOrder {
  project: string;
  orderNumber: string;
  placedAt: string;
  customer: { name: string; phone: string; governorate: string | null; city: string | null; address: string | null };
  items: StoreOrderItem[];
  subtotalEgp: number;
  shippingEgp: number;
  discountEgp: number;
  totalEgp: number;
  paymentMethod: string;
  notes: string | null;
  adminUrl: string | null;
}

/** Checks the store's message against the contract. Throws HttpError 400 with the missing part. */
export function readOrder(body: JsonBody): IncomingOrder {
  if (body.event !== 'order.created') throw bad('event must be "order.created"');
  const project = str(body.project, 80).toLowerCase();
  const orderNumber = str(body.orderNumber, 80);
  if (!project) throw bad('project');
  if (!orderNumber) throw bad('orderNumber');
  const c = (body.customer ?? {}) as Record<string, unknown>;
  const name = str(c.name, 120);
  const phone = str(c.phone, 40);
  if (!name) throw bad('customer.name');
  if (!phone) throw bad('customer.phone');
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) throw bad('items');
  const items = body.items.map((raw, i) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const itemName = str(item.name, 200);
    if (!itemName) throw bad(`items[${i}].name`);
    const quantity = num(item.quantity, `items[${i}].quantity`);
    if (!Number.isInteger(quantity) || quantity < 1) throw bad(`items[${i}].quantity`);
    return {
      name: itemName,
      slug: str(item.slug, 200) || undefined,
      color: optional(item.color, 80),
      size: optional(item.size, 80),
      quantity,
      unitPriceEgp: num(item.unitPriceEgp, `items[${i}].unitPriceEgp`),
      lineTotalEgp: num(item.lineTotalEgp, `items[${i}].lineTotalEgp`),
    };
  });
  const placed = Date.parse(str(body.createdAt, 40));
  const adminUrl = str(body.adminUrl, 500);
  return {
    project,
    orderNumber,
    placedAt: Number.isFinite(placed) ? new Date(placed).toISOString() : new Date().toISOString(),
    customer: { name, phone, governorate: optional(c.governorate, 80), city: optional(c.city, 120), address: optional(c.address, 500) },
    items,
    subtotalEgp: num(body.subtotalEgp ?? 0, 'subtotalEgp'),
    shippingEgp: num(body.shippingEgp ?? 0, 'shippingEgp'),
    discountEgp: num(body.discountEgp ?? 0, 'discountEgp'),
    totalEgp: num(body.totalEgp, 'totalEgp'),
    paymentMethod: str(body.paymentMethod, 60),
    notes: optional(body.notes, 1000),
    adminUrl: /^https?:\/\//i.test(adminUrl) ? adminUrl : null,
  };
}

/** The owner's WhatsApp alert, Egyptian Arabic. */
export function orderAlertText(order: IncomingOrder, projectName: string): string {
  const c = order.customer;
  const wa = waNumber(c.phone);
  const where = [c.governorate, c.city].filter(Boolean).join('، ');
  const lines = order.items.map((i) => {
    const details = [i.color, i.size].filter(Boolean).join('، ');
    return `- ${i.quantity} × ${i.name}${details ? ` (${details})` : ''}: ${money(i.lineTotalEgp)} جنيه`;
  });
  const extras = [
    order.shippingEgp ? `شحن ${money(order.shippingEgp)}` : 'شحن مجاني',
    order.discountEgp ? `خصم ${money(order.discountEgp)}` : '',
  ].filter(Boolean).join('، ');
  return [
    `زهزه: طلب جديد من موقع ${projectName} 🛍️ رقم ${order.orderNumber}`,
    `الاسم: ${c.name}`,
    `الموبايل: ${wa ? `https://wa.me/${wa}` : c.phone}`,
    where ? `المحافظة: ${where}` : '',
    c.address ? `العنوان: ${c.address}` : '',
    'الطلب:',
    ...lines,
    `الإجمالي: ${money(order.totalEgp)} جنيه (${extras})`,
    order.paymentMethod ? `الدفع: ${PAYMENT_AR[order.paymentMethod] ?? order.paymentMethod}` : '',
    order.notes ? `ملاحظات: ${order.notes}` : '',
    order.adminUrl ?? '',
  ].filter(Boolean).join('\n');
}

export async function receiveStoreOrder(req: IncomingMessage, body: JsonBody): Promise<Record<string, unknown>> {
  if (!storeTokenMatches(req.headers.authorization)) {
    throw new HttpError(401, 'Wrong or missing store token.', { ar: 'مفتاح المتجر غلط أو مش موجود.' });
  }
  const order = readOrder(body);
  const [project] = await query(`SELECT id, slug, name, name_ar, deal_alert_phone FROM projects WHERE slug = $1`, [order.project]);
  if (!project) throw new HttpError(404, `No project "${order.project}".`, { ar: 'المشروع ده مش موجود في زهزه.' });

  const [saved] = await query(
    `INSERT INTO store_orders (project_id, order_number, placed_at, customer_name, customer_phone, governorate, city, address, items,
       subtotal_egp, shipping_egp, discount_egp, total_egp, payment_method, notes, admin_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15, $16)
     ON CONFLICT (project_id, order_number) DO NOTHING RETURNING id`,
    [
      project.id, order.orderNumber, order.placedAt, order.customer.name, normalizePhone(order.customer.phone) ?? order.customer.phone,
      order.customer.governorate, order.customer.city, order.customer.address, JSON.stringify(order.items),
      order.subtotalEgp, order.shippingEgp, order.discountEgp, order.totalEgp, order.paymentMethod || null, order.notes, order.adminUrl,
    ]
  );
  if (!saved) return { ok: true, duplicate: true };

  const name = project.name_ar || project.name;
  const pieces = order.items.reduce((sum, i) => sum + i.quantity, 0);
  const summary = `${order.customer.name}${order.customer.governorate ? ` من ${order.customer.governorate}` : ''}: ${pieces} ${pieces === 1 ? 'قطعة' : 'قطع'} بـ${money(order.totalEgp)} جنيه.`;
  await query(
    `INSERT INTO notifications (project_id, type, title, title_ar, message, message_ar, target_tab)
     VALUES ($1, 'deal_closed', $2, $3, $4, $4, 'whatsapp-leads')`,
    [project.id, `New store order ${order.orderNumber}`, `طلب جديد من الموقع رقم ${order.orderNumber}`, summary]
  );

  // The store does not wait for WhatsApp.
  void notifyOwner({ projectId: project.id, phone: project.deal_alert_phone || config.ownerPhone, kind: 'store_order', text: orderAlertText(order, name), short: `طلب من الموقع رقم ${order.orderNumber}: ${summary}` })
    .then((result) =>
      query(`UPDATE store_orders SET alert_sent_to = $2, alert_error = $3 WHERE id = $1`, [saved.id, result.sent ? result.phone : null, result.reason ?? null])
    )
    .catch((err) => console.error('[store] order alert failed:', (err as Error).message));
  return { ok: true, duplicate: false, orderId: saved.id };
}

export function mapStoreOrder(r: Row): StoreOrder {
  const optional = (v: string | null) => v ?? undefined;
  return {
    id: r.id,
    projectId: r.project_id,
    orderNumber: r.order_number,
    placedAt: new Date(r.placed_at).toISOString(),
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    governorate: optional(r.governorate),
    city: optional(r.city),
    address: optional(r.address),
    items: Array.isArray(r.items) ? r.items : [],
    subtotalEgp: r.subtotal_egp,
    shippingEgp: r.shipping_egp,
    discountEgp: r.discount_egp,
    totalEgp: r.total_egp,
    paymentMethod: optional(r.payment_method) && (PAYMENT_AR[r.payment_method] ?? r.payment_method),
    notes: optional(r.notes),
    adminUrl: optional(r.admin_url),
    alertSentTo: optional(r.alert_sent_to),
  };
}
