/**
 * Phone numbers as the owner types them (owner, 2026-12-11: "01027106957", no +20 needed).
 * Accepts 01xxxxxxxxx, +20 / 0020 / 20 forms, spaces, dashes, brackets and Arabic-Indic digits.
 * Stored as +<country><number> (+201027106957); WhatsApp Cloud API and wa.me take the digits
 * without the plus (201027106957): use `waNumber`.
 * The n8n workflows repeat the same rule in their Code nodes (search "waNumber").
 */

/** ٠١٢٣ and ۰۱۲۳ become 0123. */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}

/** Digits in international form, without the plus; '' when there are none. */
export function phoneDigits(raw: string | null | undefined): string {
  const text = latinDigits(String(raw ?? '')).trim();
  let d = text.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  // Egyptian national form: 01xxxxxxxxx (mobile) or 0x landlines.
  else if (!text.startsWith('+') && /^0[1-9]\d{7,9}$/.test(d)) d = `20${d.slice(1)}`;
  // A mobile written without its 0: 1027106957.
  else if (/^1[0125]\d{8}$/.test(d)) d = `20${d}`;
  // "+20 010 ..." keeps the national 0 after the country code.
  if (/^200(1[0125]\d{8})$/.test(d)) d = `20${d.slice(3)}`;
  return d;
}

/** +201027106957, or null when the text is not a usable phone number. */
export function normalizePhone(raw: string | null | undefined): string | null {
  const d = phoneDigits(raw);
  if (d.length < 8 || d.length > 15) return null;
  // Egypt: mobiles are 20 + 1[0125] + 8 digits; landlines 20 + 8 or 9 digits.
  if (d.startsWith('20') && !/^20(1[0125]\d{8}|[2-9]\d{7,8})$/.test(d)) return null;
  return `+${d}`;
}

/** Digits for the WhatsApp Cloud API and wa.me links (201027106957); '' when not a phone. */
export function waNumber(raw: string | null | undefined): string {
  return normalizePhone(raw)?.slice(1) ?? '';
}
