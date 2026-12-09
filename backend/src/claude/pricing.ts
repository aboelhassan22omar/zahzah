/**
 * Egypt, Law 181/2018: a price shown to the public must be the real one. The only source is
 * `publicPriceSummary`; these helpers check that generated text says that price and no other.
 */

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function latinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (digit) =>
    String(Math.max(ARABIC_DIGITS.indexOf(digit), PERSIAN_DIGITS.indexOf(digit)))
  );
}

/** Latin digits without thousands separators. */
export function normaliseNumbers(text: string): string {
  return latinDigits(text)
    .replace(/٫/g, '.')
    .replace(/(\d)[,٬،](?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d)\.0+(?!\d)/g, '$1');
}

const NUMBER = String.raw`\d+(?:\.\d+)?`;
// The dot in ج.م is required: without it جم means grams.
const CURRENCY = String.raw`(?:ج\s?\.\s?م|جنيه|جنية|egp|l\.?e\.?(?![a-z])|pounds?)`;

/** Amounts written next to a currency, normalised ("1,200 ج.م" and "١٢٠٠ جنيه" are both 1200). */
export function priceAmounts(text: string): string[] {
  const normalised = normaliseNumbers(text).toLowerCase();
  const amounts = new Set<string>();
  // Also covers "890 - 1200 EGP" and "1200 to 2400 EGP".
  const before = new RegExp(`(?:(${NUMBER})\\s*(?:-|–|—|to|الى|إلى|لـ?|و)\\s*)?(${NUMBER})\\s*\\+?\\s*${CURRENCY}`, 'g');
  for (const match of normalised.matchAll(before)) {
    if (match[1]) amounts.add(match[1]);
    amounts.add(match[2]);
  }
  for (const match of normalised.matchAll(new RegExp(`(?<![a-z])(?:egp|l\\.?e\\.?)\\s*(${NUMBER})`, 'g'))) {
    amounts.add(match[1]);
  }
  return [...amounts];
}

/** The trimmed summary, or undefined when it names no actual amount. */
export function usablePriceSummary(summary: string | undefined): string | undefined {
  const trimmed = summary?.trim().replace(/\s+/g, ' ');
  return trimmed && /\d/.test(latinDigits(trimmed)) ? trimmed : undefined;
}

function requiredAmounts(summary: string): string[] {
  const priced = priceAmounts(summary);
  return priced.length > 0 ? priced : (normaliseNumbers(summary).match(/\d+(?:\.\d+)?/g) ?? []);
}

/** Every amount of the summary appears in the text. */
export function statesPrice(text: string, summary: string): boolean {
  const present = new Set(normaliseNumbers(text).match(/\d+(?:\.\d+)?/g) ?? []);
  return requiredAmounts(summary).every((amount) => present.has(amount));
}

/** The text quotes an amount of money, or a discount, that the summary does not contain. */
export function inventsPrice(text: string, summary: string | undefined): boolean {
  const allowed = new Set(normaliseNumbers(summary ?? '').match(/\d+(?:\.\d+)?/g) ?? []);
  if (priceAmounts(text).some((amount) => !allowed.has(amount))) return true;
  const discounts = normaliseNumbers(text).matchAll(
    /(?:خصم|discount|save|off)[^.\n%٪]{0,20}?(\d+(?:\.\d+)?)\s*[%٪]|(\d+(?:\.\d+)?)\s*[%٪]\s*(?:خصم|discount|off)/gi
  );
  return [...discounts].some((match) => !allowed.has(match[1] ?? match[2]));
}

/** Adds the price only when the text does not state it yet. */
export function withPrice(text: string, summary: string): string {
  return statesPrice(text, summary) ? text : `${text.trim()}\n${summary}`;
}
