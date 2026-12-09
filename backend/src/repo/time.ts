/** The owner lives in Cairo: every "day" in the product is an Africa/Cairo day. */
const CAIRO = 'Africa/Cairo';
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO, hour: '2-digit', hourCycle: 'h23' });

/** YYYY-MM-DD */
export function cairoDay(at: Date = new Date()): string {
  return dayFormat.format(at);
}

export function cairoHour(at: Date = new Date()): number {
  return Number(hourFormat.format(at));
}

export function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
