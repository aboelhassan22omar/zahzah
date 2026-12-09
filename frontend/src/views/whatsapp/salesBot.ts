/**
 * The WhatsApp seller without AI (and the rules the AI follows too): answer the question from the
 * owner's product facts, learn who the customer is, offer, close. One step per message, never the
 * menu again once the conversation has started (owner, 2026-12-08: "يكمل معاه الكلام لحد ما يشترك").
 * Shared: the backend runs this same file (copied to backend/src/claude/salesBot.engine.ts by sql/sync.mjs).
 * No imports, on purpose.
 */

export interface Turn {
  from: 'customer' | 'business';
  text: string;
}

export type SalesStage = 'answer' | 'qualify' | 'offer' | 'close' | 'won';

export interface SalesAnswer {
  reply: string;
  stage: SalesStage;
  dealReady: boolean;
  status: 'new' | 'contacted' | 'qualified' | 'demo_booked';
  /** One Arabic sentence for the owner. */
  summary: string;
}

/** Markers our own messages carry, so the next step knows where the conversation is. */
export const ASK_PROFILE = 'عندك كام فرع';
export const ASK_START = 'تحب نبدأ معاك';
export const ASK_PLACE = 'ابعتلي اسم المكان والمنطقة';

const STOP = new Set([
  'هو', 'هي', 'انا', 'إنا', 'احنا', 'انت', 'ده', 'دي', 'دا', 'دى', 'ولا', 'لا', 'على', 'علي', 'في', 'فى', 'من', 'مع', 'عن', 'ب', 'و',
  'لو', 'بس', 'كده', 'كدا', 'يعني', 'ممكن', 'هل', 'ايه', 'إيه', 'ازاي', 'إزاي', 'عندي', 'عندنا', 'معايا', 'معانا', 'ينفع', 'اللي', 'الي',
  'يا', 'لسه', 'عايز', 'عاوز', 'محتاج', 'كام', 'مش', 'برضه', 'طيب', 'تمام', 'فيه', 'في', 'ليه', 'امتى', 'مين', 'حاجة', 'حاجه',
]);

/** Spelling-insensitive Arabic: hamzas, taa marbuta, alef maqsura, diacritics, tatweel, the article. */
export function normalizeAr(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function keywords(text: string): string[] {
  return normalizeAr(text)
    .split(' ')
    .map((w) => (w.startsWith('ال') && w.length > 4 ? w.slice(2) : w))
    .map((w) => (w.length > 4 && /^[وبفل]/.test(w) ? w.slice(1) : w))
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** Words that mean the same thing to a customer, mapped to one form. */
const SAME: Array<[RegExp, string]> = [
  [/^(تطبيق|ابلكيشن|ابليكيشن|برنامج|app)$/, 'تطبيق'],
  [/^(صغير|صغيره|صغيرين|واحد)$/, 'صغير'],
  [/^(فرع|فروع|برانش|محل|محلات)$/, 'فرع'],
  [/^(كاشير|pos|سيستم|نظام)$/, 'كاشير'],
  [/^(تشغيل|تركيب|اشغل|اركب|تفعيل|يشتغل)$/, 'تشغيل'],
  [/^(نت|انترنت|واي|wifi|واتساب)$/, 'نت'],
  [/^(عينه|عينات|تذوق|ادوق)$/, 'عينه'],
  [/^(توصيل|توصلوا|بتوصلوا|شحن)$/, 'توصيل'],
];
const canon = (word: string) => SAME.find(([re]) => re.test(word))?.[1] ?? word;

/** The owner's fact that answers the question best, or null when none really does. */
export function bestFact(question: string, facts: string[]): string | null {
  const asked = new Set(keywords(question).map(canon));
  let best: { fact: string; score: number } | null = null;
  for (const fact of facts) {
    const words = new Set(keywords(fact).map(canon));
    let score = 0;
    for (const w of asked) if (words.has(w) || [...words].some((f) => f.length > 3 && w.length > 3 && (f.startsWith(w) || w.startsWith(f)))) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { fact, score };
  }
  return best?.fact ?? null;
}

export function factsOf(text?: string | null): string[] {
  return String(text ?? '')
    .split(/\n+/)
    .map((line) => line.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter((line) => line.length > 3);
}

const YES = /^(اه|ايوه|أيوه|ايوا|تمام|ماشي|موافق|اوك|اوكي|ok|okay|يلا|ياريت|اكيد|أكيد|حلو|جميل|عايز|عاوز|نبدأ|نبدا|اتفقنا|خلاص|طبعا|طبعاً)/i;
const NO = /^(لا|لأ|مش دلوقتي|بعدين|هفكر|لسه)/;
const QUESTION_WORD = /(^|\s)(هو|هي|هل|ازاي|إزاي|ايه|إيه|كام|فين|امتى|ينفع|ممكن|بكام|يشتغل|بيشتغل|محتاج|محتاجين)(\s|$)/;
const isQuestion = (text: string) => /[?؟]|ولا لا|ولا لأ/.test(text) || QUESTION_WORD.test(text.trim());
/** Questions answered with yes or no get "أيوه" before the fact. */
const isYesNo = (text: string) => /(ينفع|ممكن|هل|ولا لا|ولا لأ|يشتغل|بيشتغل)/.test(text);
const describesPlace = (text: string) => /\d|فرع|فروع|كافيه|مطعم|محل|كشك|مخبز|بيكري|سلسله|سلسلة|ترك|عربيه|عربية/.test(text);

/**
 * One step of the sale. The caller has already handled the 1/2/3 menu, greetings on a first
 * message, complaints and requests for a person.
 */
export function salesReply(input: { brand: string; price?: string; facts: string[]; history: Turn[]; message: string }): SalesAnswer {
  const { brand, price, facts, history } = input;
  const message = input.message.trim();
  const lastOurs = [...history].reverse().find((t) => t.from === 'business')?.text ?? '';
  const knowsProfile = history.some((t) => t.from === 'customer' && describesPlace(t.text)) || describesPlace(message);
  const quote = message.replace(/\s+/g, ' ').slice(0, 70);
  const offer = `${price ? `الأسعار: ${price}\n` : ''}${ASK_START} النهارده؟`;

  // They answered our "what is the place called" question: the sale is made.
  if (lastOurs.includes(ASK_PLACE) && !isQuestion(message) && !NO.test(message)) {
    return {
      reply: `مبروك البداية مع ${brand}! سجلنا "${quote}"، وحد من الفريق هيكلمك على نفس الرقم النهارده عشان يفعّل معاك ويتفق على الدفع.`,
      stage: 'won', dealReady: true, status: 'qualified', summary: `وافق يشترك وبعت المكان: "${quote}".`,
    };
  }
  // They said yes to starting.
  if (lastOurs.includes(ASK_START) && YES.test(message)) {
    return {
      reply: `تمام، يلا نبدأ! ${ASK_PLACE}، وحد من الفريق هيكلمك يفعّل معاك النهارده.`,
      stage: 'close', dealReady: false, status: 'qualified', summary: 'وافق يبدأ، وسألناه على اسم المكان.',
    };
  }
  if (lastOurs.includes(ASK_START) && NO.test(message)) {
    return {
      reply: `ولا يهمك، خد وقتك. لو عندك أي سؤال قبل ما تقرر ابعته هنا، ولو تحب تشوفه بعينك ابعت 2 ونرتبلك تجربة.`,
      stage: 'answer', dealReady: false, status: 'contacted', summary: 'لسه بيفكر.',
    };
  }

  const priceSent = Boolean(price) && history.some((t) => t.from === 'business' && t.text.includes(price!));
  // The price is public (Law 181/2018): asked for, it is given at once, then the next step.
  if (price && /(سعر|اسعار|أسعار|بكام|تمن|price|cost|how much)/i.test(message)) {
    return {
      reply: `أسعار ${brand}:
${price}

${knowsProfile ? `${ASK_START} النهارده؟` : `${ASK_PROFILE}، والمكان كافيه ولا مطعم؟ عشان أقولك الأنسب ليك.`}`,
      stage: knowsProfile ? 'offer' : 'qualify', dealReady: false, status: 'qualified', summary: `سأل على السعر، وبعتناله الأسعار.`,
    };
  }

  // A question: answer it from the owner's facts first, then one step forward.
  if (isQuestion(message) || !knowsProfile) {
    const fact = isQuestion(message) ? bestFact(message, facts) : null;
    const opening = fact
      ? `${isYesNo(message) ? 'أيوه، ' : ''}${fact}`
      : isQuestion(message)
        ? 'سؤال حلو. هخلي حد من الفريق يرد عليك بالتفاصيل الدقيقة.'
        : `أهلاً بيك في ${brand}!${price && !priceSent ? `
الأسعار: ${price}` : ''}`;
    const next = knowsProfile ? offer : `${ASK_PROFILE}، والمكان كافيه ولا مطعم؟ عشان أقولك الأنسب ليك.`;
    return {
      reply: `${opening}\n\n${next}`,
      stage: knowsProfile ? 'offer' : 'qualify', dealReady: false, status: knowsProfile ? 'qualified' : 'contacted',
      summary: fact ? `سأل: "${quote}"، وجاوبناه.` : `سأل: "${quote}"، ومحتاج رد من الفريق.`,
    };
  }

  // They told us about their place: recommend and ask to start.
  return {
    reply: `ده مناسب ليك جداً.${facts[0] ? ` ${facts[0]}` : ''}\n\n${offer}`,
    stage: 'offer', dealReady: false, status: 'qualified', summary: `قال عن مكانه: "${quote}"، وعرضنا عليه يبدأ.`,
  };
}
