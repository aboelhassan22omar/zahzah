/** Same rule as countAr in frontend/src/lib/format.ts: 1 and 2 have their own words, 3 to 10 the plural. */
export function countAr(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n.toLocaleString('en-US')} ${n >= 3 && n <= 10 ? few : many}`;
}
