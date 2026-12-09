import { describe, expect, it } from 'vitest';
import { countAr, fmtDuration, fmtRelative, fmtWeekday } from './format';

describe('Egyptian wording', () => {
  const now = Date.parse('2026-12-04T19:00:00Z'); // Friday 9 PM in Cairo
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  it('says how long ago', () => {
    expect(fmtRelative(ago(0), 'ar', now)).toBe('دلوقتي');
    expect(fmtRelative(ago(2), 'ar', now)).toBe('من دقيقتين');
    expect(fmtRelative(ago(37), 'ar', now)).toBe('من 37 دقيقة');
    expect(fmtRelative(ago(240), 'ar', now)).toBe('من 4 ساعات');
    expect(fmtRelative(ago(1500), 'ar', now)).toBe('امبارح');
    expect(fmtRelative(ago(1440 * 5), 'ar', now)).toBe('من 5 أيام');
    expect(fmtRelative(ago(-1440), 'ar', now)).toBe('بكرة');
  });
  it('counts and names days', () => {
    expect(fmtDuration(125, 'ar')).toBe('ساعتين');
    expect([1, 2, 3, 11].map((n) => countAr(n, 'بوست واحد', 'بوستين', 'بوستات', 'بوست'))).toEqual(['بوست واحد', 'بوستين', '3 بوستات', '11 بوست']);
    expect(fmtWeekday('2026-12-04T19:00:00Z', 'ar')).toBe('الجمعة');
    expect(fmtWeekday('2026-12-06', 'ar')).toBe('الحد');
  });
});
