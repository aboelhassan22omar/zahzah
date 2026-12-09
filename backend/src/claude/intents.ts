import { latinDigits } from './pricing.js';

/** Deterministic reading of customer messages (Egyptian Arabic + English). No model involved. */

/** Lower case, Latin digits, one spelling per Arabic letter, no diacritics. Keeps punctuation. */
export function normaliseMessage(text: string): string {
  return latinDigits(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ​-‏‪-‮⁦-⁩️⃣]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whole-word match; Arabic words may carry the usual one-letter prefixes and the article. */
function words(source: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:[وف]?(?:ال|لل|بال|[بل])?)(?:${source})(?![\\p{L}\\p{N}])`, 'u');
}

export function menuChoice(text: string): '1' | '2' | '3' | undefined {
  const match = normaliseMessage(text).match(/^(?:(?:رقم|اختيار|خيار|option|number|no\.?)\s*)?[#(]?\s*([123])\s*[).!،.-]*$/u);
  return match?.[1] as '1' | '2' | '3' | undefined;
}

const GREETING_WORDS = new Set(
  (
    'hi hii hello hey hola start menu good morning evening afternoon there ' +
    'سلام السلام عليكم وعليكم ورحمه الله وبركاته اهلا اهلين وسهلا مرحبا هاي هلو الو صباح مساء الخير النور الفل الورد ' +
    'ابدا القايمه منيو يا فندم باشا جماعه'
  ).split(' ')
);

/** True only when the message is nothing but a greeting: "hi, how much?" is a question. */
export function isGreeting(text: string): boolean {
  const tokens = normaliseMessage(text).match(/[\p{L}\p{N}]+/gu);
  return !tokens || tokens.every((token) => GREETING_WORDS.has(token));
}

const PRICE_QUESTION = [
  words('سعر|سعره|سعرها|سعرك|سعركم|اسعار|اسعاره|اسعاركم|تسعير|تسعيره|بكام|بكم|تكلفه|تكلفته|تكلفتها|يكلف|هيكلف|بيكلف|هيكلفني|بيكلفني'),
  words('(?:اشتراك|باقه|باقات|كيلو|بوكس|واحد|شهر|حساب)\\s+(?:\\p{L}+\\s+)?(?:كام|بكام)'),
  words('كام\\s+(?:جنيه|في الشهر|فالشهر|شهريا)'),
  /\b(?:prices?|pricing|costs?|how much|fees?|rates?|quotation|quote)\b/,
];

export function asksForPrice(text: string): boolean {
  const normalised = normaliseMessage(text);
  return PRICE_QUESTION.some((pattern) => pattern.test(normalised));
}

const PHOTO_QUESTION = [
  words('صور|صوره|صورها|صورته|صورتها|صورهم|الصور|فيديو|فيديوهات|كتالوج|كاتالوج|موديلات|الموديلات'),
  // Not a bare "اشوف": "هشوف وأرد عليك" is not a request for photos.
  words('وريني|ورينا|وريهوني|فرجني|فرجيني|فرجنا'),
  words('(?:علي|ع) الطبيعه|صور حقيقيه|شكلها ايه|شكله ايه'),
  /\b(?:photos?|pictures?|pics?|images?|catalog(?:ue)?|videos?|real (?:look|photos?))\b/,
];

/** "عايزة أشوف صور على الطبيعة", "ابعتلي الموديلات", "send pictures": the bot answers with product photos. */
export function asksForPhotos(text: string): boolean {
  const normalised = normaliseMessage(text);
  return PHOTO_QUESTION.some((pattern) => pattern.test(normalised));
}

const DETAILS_QUESTION = [
  words('تفاصيل|تفاصيله|تفاصيلكم|باقه|باقات|باقاتكم|اشتراك|اشتراكات|اشترك|نشترك|جنيه|عرض|عروض|توصيل|متاح|متوفر|فين|ازاي|اطلب|احجز|ابعتلي|معلومات'),
  /\b(?:details?|info|information|packages?|plans?|dm|pm|order|available|delivery|subscribe|interested|offers?)\b/,
  /[?؟]/,
];

/** Comments that get the public price. Wide on purpose: a missed one is the legal risk. */
export function isPriceOrInfoInquiry(text: string): boolean {
  const normalised = normaliseMessage(text);
  return asksForPrice(text) || DETAILS_QUESTION.some((pattern) => pattern.test(normalised));
}

export type EscalationKind = 'person' | 'complaint' | 'custom_offer';

export interface Escalation {
  kind: EscalationKind;
  reason: string;
}

const ESCALATIONS: Array<Escalation & { pattern: RegExp; unless?: RegExp }> = [
  {
    pattern: words('مدير|مديركم|مسوول|مسيول|صاحب المكان|صاحب المشروع'),
    kind: 'person', reason: 'العميل طلب يكلم المدير.',
    // A café manager introducing himself is a lead, not a complaint.
    unless: words('انا (?:ال)?(?:مدير|مسوول|مسيول)|بصفتي مدير|معاك مدير|مع حضرتك مدير'),
  },
  {
    pattern: words('شكوي|اشتكي|بشتكي|مشكله|مشاكل'),
    kind: 'complaint', reason: 'العميل بيشتكي من مشكلة.',
    unless: words('(?:مفيش|مافيش|مش|ولا|بدون|من غير) (?:اي )?(?:مشكله|مشاكل)'),
  },
  { pattern: words('مش شغال|مش شغاله|مبيشتغلش|مابيشتغلش|بايظ|بايظه|خربان|عطلان|عطلانه|عطل|واقف عن العمل'), kind: 'complaint', reason: 'العميل بيقول إن في حاجة مش شغالة.' },
  { pattern: words('غاضب|متضايق|زعلان|متعصب|سيء|سيي|سييه|زفت|زباله|اسوا|قرفت|زهقت منكم'), kind: 'complaint', reason: 'العميل متضايق ومحتاج حد يكلمه.' },
  { pattern: words('نصب|نصابين|نصاب|حراميه|هبلغ|جهاز حمايه المستهلك|حمايه المستهلك|محامي'), kind: 'complaint', reason: 'العميل قلقان أو بيتكلم عن شكوى رسمية.' },
  { pattern: words('استرجاع|استرداد|ارجع فلوسي|رجعولي فلوسي|فلوسي ترجع|الغي الاشتراك|الغاء|الغي اشتراكي'), kind: 'complaint', reason: 'العميل عايز يلغي أو يرجع فلوسه.' },
  { pattern: words('موظف|بني ادم|حد من الفريق|حد يكلمني|كلمني|كلموني|اتصل بيا|اتصلوا بيا|اتصل بي|مكالمه|اكلم حد|اتكلم مع حد'), kind: 'person', reason: 'العميل عايز يكلم حد بنفسه.' },
  { pattern: words('ربط (?:مع )?(?:ال)?pos مخصص|تكامل مخصص'), kind: 'custom_offer', reason: 'طلب ربط مخصوص.' },
  { pattern: /\b(?:manager|supervisor)\b/, kind: 'person', reason: 'العميل طلب يكلم المدير.', unless: /\b(?:i am|i'm|im|as) (?:the |a |an )?(?:\w+ )?(?:manager|supervisor)\b/ },
  { pattern: /\b(?:human|real person|speak to (?:someone|somebody)|talk to (?:someone|somebody)|call me|representative)\b/, kind: 'person', reason: 'العميل عايز يكلم حد بنفسه.' },
  { pattern: /\b(?:angry|frustrated|upset|terrible|awful|worst|disappointed|unacceptable)\b/, kind: 'complaint', reason: 'العميل متضايق ومحتاج حد يكلمه.' },
  { pattern: /\b(?:complaint|complain|not working|doesn't work|stopped working|broken)\b/, kind: 'complaint', reason: 'العميل بيشتكي من مشكلة.' },
  { pattern: /\b(?:refund|cancel|cancell?ation|unsubscribe|money back)\b/, kind: 'complaint', reason: 'العميل عايز يلغي أو يرجع فلوسه.', unless: /\b(?:can i|could i|possible to) cancel (?:any ?time|later)\b/ },
  { pattern: /\b(?:scam|fraud|lawyer|sue)\b/, kind: 'complaint', reason: 'العميل قلقان أو بيتكلم عن شكوى رسمية.' },
  { pattern: /\b(?:custom enterprise|custom integration|enterprise deal)\b/, kind: 'custom_offer', reason: 'طلب عرض خاص لشركة كبيرة.' },
];

const ARABIC_COUNTS: Array<[RegExp, number]> = [
  [/^(?:اربع|اربعه)$/, 4], [/^(?:خمس|خمسه)$/, 5], [/^(?:ست|سته)$/, 6], [/^(?:سبع|سبعه)$/, 7],
  [/^(?:تمن|تمان|تمانيه|ثمان|ثمانيه)$/, 8], [/^(?:تسع|تسعه)$/, 9], [/^(?:عشر|عشره)$/, 10],
];
const ENGLISH_COUNTS: Record<string, number> = {
  four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20,
};

/** More than three branches needs a custom offer from the owner. */
export function isMultiBranchDeal(text: string): boolean {
  const normalised = normaliseMessage(text);
  if (words('سلسله (?:فروع|كافيهات|مطاعم|محلات)').test(normalised)) return true;
  if (/(?:اكتر|اكثر) من (?:3|تلات|ثلاث|ثلاثه|تلاته) (?:فروع|فرع)/.test(normalised)) return true;
  if (/\b(?:more than|over) (?:3|three) (?:branches|locations|stores|outlets)\b/.test(normalised)) return true;
  const counted = normalised.matchAll(
    /([\p{L}\p{N}]+) (?:(?:\p{L}+) )?(?:فروع|فرع|branches|locations|outlets|stores)(?![\p{L}\p{N}])/gu
  );
  for (const [, word] of counted) {
    const bare = word.replace(/^[وبل](?=\d)/, '');
    const count =
      Number(bare) || ENGLISH_COUNTS[word] || ARABIC_COUNTS.find(([pattern]) => pattern.test(word))?.[1] || 0;
    if (count > 3) return true;
  }
  return false;
}

export function detectHumanEscalation(text: string): Escalation | undefined {
  const normalised = normaliseMessage(text);
  for (const rule of ESCALATIONS) {
    // Remove the harmless phrase instead of skipping the rule, so a real request next to it still counts.
    const remaining = rule.unless ? normalised.replace(new RegExp(rule.unless.source, `${rule.unless.flags}g`), ' ') : normalised;
    if (rule.pattern.test(remaining)) return { kind: rule.kind, reason: rule.reason };
  }
  if (isMultiBranchDeal(text)) {
    return { kind: 'custom_offer', reason: 'أكتر من 3 فروع: محتاج عرض خاص منك.' };
  }
  return undefined;
}

const NEGATION = [
  words('مش|مو|لا|لاء|لسه|بلاش|مقدرش|ماقدرش|معرفش|محدش|ماحدش|مكنتش|ماكنتش|بعدين|لاحقا|هفكر|افكر|نفكر|هشوف|هستني|استني شويه|لو|اذا|كنت'),
  // Verb-final negation: "متفقناش", "مشتركتش", "مابعتش".
  /(?<![\p{L}])(?:ما|م)\p{L}{3,}ش(?![\p{L}])/u,
  /\b(?:not|don't|dont|didn't|won't|can't|cannot|never|later|maybe|if|think about|no)\b/,
];

const QUESTION = [
  /[?؟]\s*$/,
  words('هل|ازاي|ليه|امتي|كام|بكام|ينفع|ممكن اعرف|عايز اعرف|بتقبلوا|في عندكم|فيه عندكم|يعني ايه'),
  /\b(?:how|what|when|why|which|can i|can you|could you|do you|does|is it|are you)\b/,
];

/** Someone saying yes to the deal. A question or a negation in the same clause cancels it. */
const COMMITMENT = [
  words('اتفقنا|متفقين|موافق علي السعر|موافقين علي السعر|موافق نبدا'),
  words('(?:يلا|يالا|تمام|خلاص|اوك|اوكي) (?:بينا )?(?:نبدا|هنبدا|نشترك|هنشترك|اشترك|هشترك|ابدا)'),
  words('(?:عايز|عاوز|عايزه|عاوزه|عايزين|عاوزين|حابب|حابه|حابين|هبدا|ناوي) (?:اشترك|نشترك|ابدا|نبدا|اطلب|نطلب|اشتري|ادفع)(?! (?:اعرف|اسال))'),
  words('هشترك|هنشترك|نشترك معاكم|سجلني|سجلنا|اشتركلي|احجزلي (?:ال)?(?:اشتراك|باقه|بوكس|اوردر)|احجز (?:ال)?(?:باقه|اشتراك|بوكس)'),
  // Only at the start or after "and": "my friend subscribed with you" uses the same words.
  /(?:^| و)اشترك معاكم/,
  words('جاهز للدفع|جاهزين للدفع|جاهز ادفع|هدفع|هحول|حولت|دفعت|تاكيد الطلب|تاكيد الاوردر|اكد الطلب|اكد الاوردر|اوردر موكد'),
  /\b(?:let'?s (?:start|do it|go ahead)|ready to (?:buy|pay|start|order)|i(?:'ll| will) take (?:it|the|one|two)|we have a deal|it'?s a deal|deal closed|close the deal)\b/,
  /\b(?:i|we)(?:'d| would)? (?:want|like) to (?:buy|order|subscribe|sign up|pay)\b/,
  /\b(?:please|pls|yes|ok|okay|great|sure)\b.*\b(?:confirm|subscribe|sign (?:me|us) up|order|book the (?:plan|package))\b/,
  /^(?:(?:i|we) )?(?:confirm(?:ed)?|subscribe|sign (?:me|us) up)\b/,
];

/** Asking for a way to pay is a commitment even when phrased as a question. */
const PAYMENT_REQUEST = [
  words('(?:ابعت|ابعتلي|ابعتلنا|ابعتولي|تبعت|تبعتلي|تبعتلنا|تبعتولي|محتاج|عايز|عاوز) (?:ال)?(?:فاتوره|لينك (?:ال)?دفع|رابط (?:ال)?دفع|رقم (?:ال)?(?:انستاباي|فودافون كاش|محفظه))'),
  words('(?:ادفع|احول|ندفع|نحول)\\s*(?:\\p{L}+ )?(?:ازاي|فين|علي فين|علي رقم)'),
  /\b(?:send|share|need|want)\b(?: \w+){0,3} (?:invoice|payment link|payment details)\b/,
  /\b(?:how|where) (?:do|can|should) (?:i|we) pay\b/,
];

export function detectDealReady(text: string): boolean {
  const normalised = normaliseMessage(text);
  // "Yes, deal. Actually no" - a clause that is only a refusal cancels everything before it.
  const clauses = (normalised.match(/[^.،,!;\n?؟]+[?؟]*/g) ?? []).map((clause) => clause.trim()).filter(Boolean);
  if (clauses.some((clause) => /^(?:لا|لاء|no|not now|مش دلوقتي|بعدين)$/.test(clause))) return false;
  return clauses.some((clause) => {
    if (NEGATION.some((pattern) => pattern.test(clause))) return false;
    if (PAYMENT_REQUEST.some((pattern) => pattern.test(clause))) return true;
    return !QUESTION.some((pattern) => pattern.test(clause)) && COMMITMENT.some((pattern) => pattern.test(clause));
  });
}
