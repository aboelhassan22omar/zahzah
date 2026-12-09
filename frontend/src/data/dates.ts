/** Calendar helpers. "Today" and every day bucket follow Africa/Cairo, whatever the browser timezone is. */
export const CAIRO_TIME_ZONE = 'Africa/Cairo';

const cairoParts = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function partsOf(date: Date): Record<string, string> {
  return Object.fromEntries(cairoParts.formatToParts(date).map((p) => [p.type, p.value]));
}

/** YYYY-MM-DD of an instant, as a person in Cairo would date it. Returns '' for an invalid timestamp. */
export function toCairoDate(instant: string | Date): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(date.getTime())) return '';
  const p = partsOf(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function formatIsoDate(date: Date): string {
  return toCairoDate(date);
}

export function getTodayIsoDate(): string {
  return toCairoDate(new Date());
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/** The UTC timestamp of a Cairo wall-clock time, summer time included. */
export function cairoTimeToIso(isoDate: string, hour: number, minute = 0): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const wallClock = Date.UTC(y, m - 1, d, hour, minute);
  const p = partsOf(new Date(wallClock));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(wallClock - (shown - wallClock)).toISOString();
}
