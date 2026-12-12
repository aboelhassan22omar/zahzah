import type { Locale } from '../types/domain';

const TZ = 'Africa/Cairo';
/** Latin digits in both languages so figures line up and can be copied. */
const tag = (l: Locale) => (l === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

export const fmtNumber = (n: number, l: Locale) => Math.round(n).toLocaleString(tag(l));

export const fmtCompact = (n: number, l: Locale) =>
  new Intl.NumberFormat(l === 'ar' ? tag(l) : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export function fmtEgp(n: number, l: Locale, digits = 0): string {
  const value = n.toLocaleString(tag(l), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return l === 'ar' ? `${value} ج.م` : `EGP ${value}`;
}

export const fmtPercent = (n: number, digits = 1) => `${n.toFixed(digits).replace(/\.0+$/, '')}%`;

/** Accepts YYYY-MM-DD or an ISO timestamp. */
function toDate(value: string): Date {
  return new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
}

export const fmtDay = (value: string, l: Locale) =>
  toDate(value).toLocaleDateString(tag(l), { day: 'numeric', month: 'short', timeZone: TZ });

const DAYS_AR = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
export const fmtWeekday = (value: string, l: Locale, style: 'short' | 'long' = 'short') =>
  l === 'ar' ? DAYS_AR[new Date(cairoDay(toDate(value))).getUTCDay()] :
  toDate(value).toLocaleDateString(tag(l), { weekday: style, timeZone: TZ });

export const fmtTime = (value: string, l: Locale) =>
  toDate(value).toLocaleTimeString(l === 'ar' ? tag(l) : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });

export const fmtDateTime = (value: string, l: Locale) => `${fmtDay(value, l)}, ${fmtTime(value, l)}`.replace(',', l === 'ar' ? '،' : ',');

export function fmtRelative(value: string, l: Locale, now = Date.now()): string {
  const minutes = Math.round((toDate(value).getTime() - now) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(tag(l), { numeric: 'auto', style: 'short' });
  const abs = Math.abs(minutes);
  if (l === 'ar') {
    if (abs < 1) return 'دلوقتي';
    if (abs < 1440) return `${minutes < 0 ? 'من' : 'بعد'} ${fmtDuration(abs, l)}`;
    const days = Math.round((Date.parse(cairoDay(value)) - Date.parse(cairoDay(new Date(now)))) / 86_400_000);
    if (days === -1) return 'امبارح';
    if (days === 1) return 'بكرة';
    return `${days < 0 ? 'من' : 'بعد'} ${countAr(Math.abs(days), 'يوم', 'يومين', 'أيام', 'يوم')}`;
  }
  if (abs < 60) return rtf.format(minutes, 'minute');
  if (abs < 60 * 24) return rtf.format(Math.round(minutes / 60), 'hour');
  return rtf.format(Math.round(minutes / 1440), 'day');
}

/** "18 min", "3 h 20 min", "2 d" */
export function fmtDuration(totalMinutes: number, l: Locale): string {
  const m = Math.max(0, Math.floor(totalMinutes));
  if (l === 'ar') {
    if (m < 60) return countAr(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
    if (m < 1440) return countAr(Math.floor(m / 60), 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return countAr(Math.floor(m / 1440), 'يوم', 'يومين', 'أيام', 'يوم');
  }
  const u = { m: 'min', h: 'h', d: 'd' };
  if (m < 60) return `${m} ${u.m}`;
  if (m < 1440) return m % 60 ? `${Math.floor(m / 60)} ${u.h} ${m % 60} ${u.m}` : `${m / 60} ${u.h}`;
  return `${Math.floor(m / 1440)} ${u.d}`;
}

/** Cairo calendar day (YYYY-MM-DD) of a timestamp. Use this instead of slicing ISO strings. */
export const cairoDay = (value: string | Date = new Date()) =>
  (typeof value === 'string' ? toDate(value) : value).toLocaleDateString('en-CA', { timeZone: TZ });

/** Minutes a customer has been waiting. SLA breach is > 15. */
export const minutesSince = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 60_000;

/** wa.me wants the full international number: 01012345678, 0020…, +20… and Arabic digits all work. */
export const waLink = (phone: string) => {
  const digits = phone
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '')
    .replace(/^00/, '')
    .replace(/^0(?=1\d{9}$)/, '20');
  return `https://wa.me/${digits}`;
};
export const cx = (...parts: unknown[]) => parts.filter((p): p is string => typeof p === 'string' && p !== '').join(' ');

/** Egyptian counting: countAr(n, 'بوست واحد', 'بوستين', 'بوستات', 'بوست') gives "بوستين", "3 بوستات", "13 بوست". */
export function countAr(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n.toLocaleString('en-US')} ${n >= 3 && n <= 10 ? few : many}`;
}
