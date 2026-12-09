import type { ContentPost, Locale, MediaType } from '../../types/domain';
import { addDays } from '../../data/dates';
import { cairoDay, countAr, fmtDay, fmtTime, fmtWeekday } from '../../lib/format';

export type Tr = (en: string, ar: string) => string;

export const isQueued = (p: ContentPost) => p.status !== 'published';
export const needsReview = (p: ContentPost) => isQueued(p) && p.approvalStatus !== 'approved' && p.approvalStatus !== 'regenerating';
export const publishedOn = (p: ContentPost) => p.publishedAt ?? p.scheduledFor;
/** The day of a queued post has passed without it going out. */
export const isLate = (p: ContentPost) => isQueued(p) && cairoDay(p.scheduledFor) < cairoDay();

/** Accounts that saw it; plays when the platform does not report accounts. */
export const seenBy = (p: ContentPost) => p.reach || p.views;

/** Engagement as a share of the people reached, in percent. */
export const engagementRate = (p: ContentPost) => (p.reach > 0 ? (p.engagement / p.reach) * 100 : 0);

export const formatName = (m: MediaType, tr: Tr) => (m === 'short_video' ? tr('Video', 'فيديو') : tr('Picture', 'صورة'));

export const countPosts = (n: number, tr: Tr) => tr(n === 1 ? '1 post' : `${n} posts`, countAr(n, 'بوست واحد', 'بوستين', 'بوستات', 'بوست'));

/** "8 بالليل", the way the time is said out loud. */
export function sayTime(iso: string, locale: Locale): string {
  if (locale === 'en') return fmtTime(iso, locale).replace(':00', '');
  const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' }).split(':');
  const hour = Number(h);
  const part = hour < 4 ? 'بالليل' : hour < 6 ? 'الفجر' : hour < 12 ? 'الصبح' : hour < 15 ? 'الضهر' : hour < 18 ? 'العصر' : 'بالليل';
  return `${hour % 12 || 12}${m === '00' ? '' : `:${m}`} ${part}`;
}

/** Today, tomorrow, yesterday, a weekday inside the coming week, otherwise the date. */
export function sayDay(day: string, locale: Locale): string {
  const today = cairoDay();
  const ar = locale === 'ar';
  if (day === today) return ar ? 'النهارده' : 'today';
  if (day === addDays(today, 1)) return ar ? 'بكرة' : 'tomorrow';
  if (day === addDays(today, -1)) return ar ? 'امبارح' : 'yesterday';
  const name = day > today && day < addDays(today, 7) ? fmtWeekday(day, locale, 'long') : fmtDay(day, locale);
  return ar ? `يوم ${name}` : `on ${name}`;
}

export function sayWhen(p: ContentPost, locale: Locale): string {
  const day = sayDay(cairoDay(p.scheduledFor), locale);
  const time = sayTime(p.scheduledFor, locale);
  return locale === 'ar' ? `${day} الساعة ${time}` : `${day} at ${time}`;
}

export interface Scene {
  time: string | null;
  label: string | null;
  text: string;
}

/** "0-3s Hook: Packed terrace" becomes time, label and text. Anything else is kept as written. */
export function parseScene(raw: string): Scene {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*(?:s\b|ث(?:انية|واني)?)?[\s:]*(.*)$/is.exec(raw);
  const rest = (m ? m[3] : raw).trim();
  const l = /^([^:"“]{2,28}):\s+(.+)$/s.exec(rest);
  return { time: m ? `${m[1]}–${m[2]}` : null, label: l ? l[1] : null, text: l ? l[2] : rest };
}

export const parseHashtags = (text: string) =>
  [...new Set(text.split(/[\s,،]+/).map((t) => t.replace(/^#+/, '')).filter(Boolean).map((t) => `#${t}`))];
