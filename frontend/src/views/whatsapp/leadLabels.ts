import type { LeadStatus, Locale, MenuSelection, WhatsAppLead } from '../../types/domain';
import { fmtDuration, fmtRelative, minutesSince } from '../../lib/format';

type Label = { en: string; ar: string };

export const LEAD_STATUS: Record<LeadStatus, Label> = {
  new: { en: 'New', ar: 'جديد' },
  contacted: { en: 'We talked', ar: 'اتكلمنا' },
  qualified: { en: 'Interested', ar: 'مهتم' },
  demo_booked: { en: 'Booked a trial', ar: 'حجز تجربة' },
  won: { en: 'Bought', ar: 'اشترى' },
  lost: { en: 'Didn’t go on', ar: 'ما كملش' },
};
export const LEAD_STATUSES = Object.keys(LEAD_STATUS) as LeadStatus[];

export const MENU_CHOICE: Record<MenuSelection, Label> = {
  '1': { en: 'Asked for prices', ar: 'سأل عن الأسعار' },
  '2': { en: 'Wants to try it', ar: 'عايز يجرب' },
  '3': { en: 'Wants to talk to someone', ar: 'عايز يكلم حد' },
  free_text: { en: 'Wrote their own message', ar: 'كتب رسالة بنفسه' },
};

export const HANDLED_BY: Record<WhatsAppLead['handledBy'], Label> = {
  deterministic_bot: { en: 'The ready-made reply', ar: 'الرد الجاهز' },
  claude_ai: { en: 'The smart assistant', ar: 'المساعد الذكي' },
};

export const SLA_MINUTES = 15;

/** Customers often send just "1", "2" or "3" from the menu. Alone, that tells the owner nothing. */
export const sentMenuNumber = (lead: WhatsAppLead) => /^[123١٢٣]$/.test(lead.lastMessage.trim());

/** What the customer said, readable without knowing the menu. */
export const said = (lead: WhatsAppLead, l: Locale) => (sentMenuNumber(lead) ? MENU_CHOICE[lead.menuSelection][l] : lead.lastMessage);

/** The customer agreed to buy, or the owner marked it bought. */
export const dealClosed = (lead: WhatsAppLead) => lead.status === 'won' || (Boolean(lead.dealReady) && lead.status !== 'lost');

/** "من 3 أيام", the way people say it. */
export const ago = (iso: string, l: Locale) =>
  l === 'en' ? fmtRelative(iso, l) : minutesSince(iso) < 1 ? 'دلوقتي' : `من ${fmtDuration(minutesSince(iso), l)}`;
