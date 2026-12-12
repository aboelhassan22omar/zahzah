/**
 * WhatsApp messages the backend sends itself (owner alerts), from WHATSAPP_PHONE_NUMBER_ID with the
 * WhatsApp Cloud API. Free text only: WhatsApp delivers it to a phone that wrote to the bot number in the
 * last 24 hours, which costs nothing. `alerts/ownerAlerts.ts` decides when that is the case and keeps the
 * rest pending. An approved template (WHATSAPP_ALERT_TEMPLATE, optional, paid per message) is only used
 * when it is set. Nothing is sent in demo mode.
 */
import { config } from '../config/env.js';
import { waNumber } from '../lib/phone.js';

export interface AlertResult {
  sent: boolean;
  to: string;
  /** Why nothing went out, in English for the run log. */
  reason?: string;
}

async function post(to: string, message: Record<string, unknown>): Promise<AlertResult> {
  const { phoneNumberId, accessToken, graphVersion } = config.whatsapp;
  if (config.demoMode) return { sent: false, to, reason: 'Demo mode: the alert was prepared, not sent.' };
  if (!phoneNumberId || !accessToken) return { sent: false, to, reason: 'WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN is empty.' };
  try {
    const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return { sent: true, to };
    const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    return { sent: false, to, reason: `WhatsApp refused the message (HTTP ${response.status}): ${body.error?.message ?? 'no details'}`.slice(0, 300) };
  } catch (err) {
    return { sent: false, to, reason: `WhatsApp did not answer: ${(err as Error).message}`.slice(0, 300) };
  }
}

/** Free text (inside the 24-hour window it is free and always arrives). */
export async function sendWhatsAppText(phone: string | null | undefined, text: string): Promise<AlertResult> {
  const to = waNumber(phone);
  if (!to) return { sent: false, to: '', reason: 'No alert phone is set for this project (deal alert phone or OWNER_PHONE).' };
  return post(to, { type: 'text', text: { preview_url: false, body: text.slice(0, 4096) } });
}

/** The optional paid template with one body variable; false when WHATSAPP_ALERT_TEMPLATE is empty. */
export function alertTemplateSet(): boolean {
  return Boolean(config.whatsapp.alertTemplate);
}

export async function sendWhatsAppTemplate(phone: string | null | undefined, text: string): Promise<AlertResult> {
  const to = waNumber(phone);
  if (!to) return { sent: false, to: '', reason: 'No alert phone is set.' };
  const { alertTemplate, alertTemplateLang } = config.whatsapp;
  if (!alertTemplate) return { sent: false, to, reason: 'WHATSAPP_ALERT_TEMPLATE is empty.' };
  return post(to, {
    type: 'template',
    template: {
      name: alertTemplate,
      language: { code: alertTemplateLang },
      components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s+/g, ' ').slice(0, 1000) }] }],
    },
  });
}
