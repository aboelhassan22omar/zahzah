/**
 * What every ad of a fashion brand says, and what it never says (owner, 2026-12-12).
 *
 * - Every reel, poster and caption ends on one call to action: the website or WhatsApp.
 * - Payment is never mentioned: the shop takes cash on delivery and online payment, so an ad that
 *   names one of them is wrong half the time. The WhatsApp bot may still ask how she pays at checkout;
 *   that is the sale itself, not an ad, and does not go through here.
 */

/** The call to action, on screen and spoken. */
export const ORDER_CTA = 'اطلبي من الموقع أو تواصلي معانا على واتساب';

const LETTER = '\\p{L}';
/** Any payment wording: cash on delivery, "الدفع", "كاش", cash, COD. */
const PAYMENT = new RegExp(
  [`الدفع`, `الاستلام`, `(?<!${LETTER})كاش(?!${LETTER})`, `(?<![A-Za-z])cash(?![A-Za-z])`, `(?<![A-Za-z])cod(?![A-Za-z])`, `on delivery`].join('|'),
  'iu'
);

export function mentionsPayment(text: string | undefined | null): boolean {
  return PAYMENT.test(String(text ?? ''));
}

/**
 * The text with every payment mention taken out: a clause joined with «و» loses only the payment
 * part («الشحن لكل المحافظات والدفع عند الاستلام» -> «الشحن لكل المحافظات»), a sentence or line that is
 * only about payment goes entirely.
 */
export function withoutPayment(text: string): string {
  if (!mentionsPayment(text)) return text;
  const pay = '(?:(?:مع |و)?(?:الدفع|ادفعي|تدفعي) (?:عند|لما|بعد) (?:الاستلام|الاستلم|ما يوصلك|يوصلك)|(?:و)?(?:كاش|الدفع كاش) عند الاستلام)';
  let out = text
    // «الشحن ... والدفع عند الاستلام» and «الدفع عند الاستلام والشحن ...»
    .replace(new RegExp(`[ \\t]*${pay}(?=[\\s.،!؟]|$)`, 'gu'), '')
    .replace(/(^\s*|[\n.،!؟]\s*)و?الشحن/gu, '$1الشحن');
  // Whatever is left about payment: drop the line (or the sentence) that holds it.
  out = out
    .split('\n')
    .map((line) =>
      mentionsPayment(line)
        ? line
            .split(/(?<=[.!؟])\s+/u)
            .filter((sentence) => !mentionsPayment(sentence))
            .join(' ')
        : line
    )
    .join('\n');
  return out
    .replace(/[ \t]+([.،!؟])/gu, '$1')
    .replace(/([.،])\1+/gu, '$1')
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/^[ \t]+/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

const UNITS = ['', 'واحد', 'اتنين', 'تلاتة', 'اربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة'];
const TEENS = ['عشرة', 'حداشر', 'اتناشر', 'تلاتاشر', 'اربعتاشر', 'خمستاشر', 'ستاشر', 'سبعتاشر', 'تمنتاشر', 'تسعتاشر'];
const TENS = ['', '', 'عشرين', 'تلاتين', 'اربعين', 'خمسين', 'ستين', 'سبعين', 'تمانين', 'تسعين'];
const HUNDREDS = ['', 'مية', 'ميتين', 'تلتمية', 'ربعمية', 'خمسمية', 'ستمية', 'سبعمية', 'تمنمية', 'تسعمية'];

function belowHundred(n: number): string {
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  const unit = n % 10;
  return unit ? `${UNITS[unit]} و${TENS[Math.floor(n / 10)]}` : TENS[Math.floor(n / 10)];
}

function belowThousand(n: number): string {
  const parts = [HUNDREDS[Math.floor(n / 100)], belowHundred(n % 100)].filter(Boolean);
  return parts.join(' و');
}

/**
 * A whole number of pounds the way an Egyptian says it (350 -> «تلتمية وخمسين»), so the voice-over
 * reads the price in the dialect instead of formal Arabic. Digits stay digits beyond 99,999.
 */
export function egyptianNumber(value: number): string {
  const n = Math.round(value);
  if (!Number.isFinite(n) || n <= 0 || n > 99_999) return String(n);
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const head =
    thousands === 0 ? '' : thousands === 1 ? 'ألف' : thousands === 2 ? 'ألفين' : thousands <= 10 ? `${belowHundred(thousands)} آلاف` : `${belowHundred(thousands)} ألف`;
  return [head, rest ? belowThousand(rest) : ''].filter(Boolean).join(' و');
}

/** The price as she hears it: «بتلتمية وخمسين جنيه». */
export function spokenPrice(egp: number): string {
  return `ب${egyptianNumber(egp)} جنيه`;
}

/**
 * A price in a spoken line: «وسعره ...», «السعر», «بـ350 جنيه», «بتلتمية وخمسين جنيه». A plain count
 * («متوفر بـ29 لون») is not a price.
 */
const SPOKEN_PRICE = /(?:^|[^\p{L}])(?:و?(?:ب|بـ)?سعر(?:ه|ها|هم)?|السعر|بكام|جنيه|جنيهات|ج\.م|EGP)(?![\p{L}])/iu;

export function mentionsPrice(text: string | undefined | null): boolean {
  return SPOKEN_PRICE.test(String(text ?? ''));
}

/**
 * A voice-over line without its price (owner, 2026-12-12): the price is shown on screen, never said.
 * Every sentence that names a price or a number goes; the rest of the line stays.
 */
export function withoutSpokenPrice(text: string): string {
  if (!mentionsPrice(text)) return text;
  return text
    .split(/(?<=[.!؟?])\s+/u)
    .map((sentence) => {
      if (!mentionsPrice(sentence)) return sentence;
      // «متوفر بألوان هادية، وسعره 350 جنيه.» keeps «متوفر بألوان هادية.»
      const clauses = sentence.split(/\s*[،,]\s*/u).filter((clause) => !mentionsPrice(clause));
      if (!clauses.length) return '';
      const joined = clauses.join('، ').replace(/[.!؟?]*$/u, '');
      return `${joined}${/[؟?]\s*$/u.test(sentence) ? '؟' : '.'}`;
    })
    .filter(Boolean)
    .join(' ')
    .trim();
}
