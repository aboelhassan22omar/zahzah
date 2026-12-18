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

// --- Retail: a shop selling pieces to women (owner, 2026-12-11, دار الأميرة) ------------------------
// Understand the need, recommend, take the order one detail per message, confirm. Everything stays on
// WhatsApp: no calls are ever promised ("هنأكد معاكي هنا على واتساب").

export type SalesFlow = 'b2b' | 'retail';

/** A project with an online store, or one that sells clothes, sells retail; the rest uses the B2B ladder. */
export function salesFlowOf(project: { industry?: string | null; storeUrl?: string | null }): SalesFlow {
  if (project.storeUrl?.trim()) return 'retail';
  return /(حجاب|نقاب|خمار|طرح|ملابس|لبس|أزياء|ازياء|فساتين|عبايات|fashion|cloth|apparel|boutique|بوتيك)/i.test(project.industry ?? '') ? 'retail' : 'b2b';
}

export interface ShopProduct {
  name: string;
  url?: string;
  /** As the customer should read it: "350 جنيه" or "430 جنيه بدون نقاب، 550 جنيه بالنقاب". */
  price?: string;
  colors?: string;
}

export interface ShopShipping {
  governorates: string[];
  fee: string;
  days?: string;
}

export interface ShopInfo {
  products?: ShopProduct[];
  shipping?: ShopShipping[];
  /**
   * The brand's own shipping table (store/shipping.ts), when it has one: the line for the place the text names
   * (with the offer), or null. With it the bot never lists shipping prices before she names her governorate.
   */
  shippingQuote?: (text: string) => string | null;
  payment?: string[];
  storeUrl?: string;
}

/** The order details, asked one per message in this order. Each question is also its marker. */
export const ORDER_STEPS = [
  { key: 'piece', ask: 'تحبي أنهي قطعة بالظبط؟' },
  { key: 'color', ask: 'تحبيها بأنهي لون؟' },
  { key: 'qty', ask: 'محتاجة كام قطعة؟' },
  { key: 'name', ask: 'اسم حضرتك إيه؟' },
  { key: 'phone', ask: 'رقم موبايلك إيه؟' },
  { key: 'governorate', ask: 'ساكنة في أنهي محافظة؟' },
  { key: 'address', ask: 'ابعتيلي العنوان بالتفصيل (المنطقة والشارع ورقم العمارة).' },
] as const;
export type OrderKey = (typeof ORDER_STEPS)[number]['key'];
export const ASK_NEED = 'بتدوري على خمار ولا نقاب ولا طرحة؟';
export const ASK_ORDER = 'تحبي أسجلك الطلب هنا على واتساب؟';
export const ASK_CONFIRM = 'أأكدلك الطلب كده؟';
export const ON_WHATSAPP = 'هنأكد معاكي هنا على واتساب';
/** The governorate question, asked as a hook (some governorates have a shipping offer). */
export const GOV_HOOK = 'حضرتك من أنهي محافظة؟ عشان في محافظات عليها عرض في الشحن دلوقتي 🌸';

const WANTS = /(عايزه|عاوزه|عايزة|عاوزة|اطلب|أطلب|احجز|أحجز|هاخد|هشتري|اشتري|أشتري|عايز|عاوز)/;
const SHIPPING_Q = /(شحن|توصيل|يوصل|توصل|هيوصل|بتوصلوا|بتشحنوا|مصاريف)/;
const PAYMENT_Q = /(دفع|ادفع|أدفع|كاش|فودافون|انستاباي|إنستاباي|فيزا|تحويل)/;
const SITE_Q = /(الموقع|ويبسايت|اللينك|لينك|اونلاين|أونلاين|من النت)/;
const PRICE_Q = /(سعر|اسعار|أسعار|بكام|تمن|كام جنيه|price|how much)/i;
const EXCHANGE_Q = /(استبدال|ابدل|أبدل|تبديل|ترجيع|ارجع|أرجع|مرتجع)/;
const TRACK_Q = /(طلبي|اوردر|أوردر|الطلب فين|وصل امتى|وصل إمتى|رقم الطلب|تتبع)/;

/** The product the text names best, by shared words. */
export function matchProduct(text: string, products: ShopProduct[] = []): ShopProduct | null {
  const asked = new Set(keywords(text));
  let best: { p: ShopProduct; score: number } | null = null;
  for (const p of products) {
    const words = keywords(p.name).filter((w) => w.length > 2);
    const score = words.filter((w) => asked.has(w) || [...asked].some((a) => a.length > 3 && (a.startsWith(w) || w.startsWith(a)))).length;
    if (score > 0 && (!best || score > best.score)) best = { p, score };
  }
  return best?.p ?? null;
}

function shippingFor(text: string, shipping: ShopShipping[] = []): { gov: string; zone: ShopShipping } | null {
  const said = normalizeAr(text);
  for (const zone of shipping) {
    for (const gov of zone.governorates) if (said.includes(normalizeAr(gov))) return { gov, zone };
  }
  return null;
}

/** What she already told us, read from the questions we asked and her answers right after them. */
export function orderSoFar(history: Turn[], message: string, shop: ShopInfo = {}): Partial<Record<OrderKey, string>> {
  const order: Partial<Record<OrderKey, string>> = {};
  const turns: Turn[] = [...history, { from: 'customer', text: message }];
  for (let i = 0; i < turns.length - 1; i += 1) {
    const step = turns[i].from === 'business'
      ? ORDER_STEPS.find((s) => turns[i].text.includes(s.ask) || (s.key === 'governorate' && turns[i].text.includes(GOV_HOOK)))
      : undefined;
    const answer = turns[i + 1];
    if (!step || answer.from !== 'customer') continue;
    const value = answer.text.trim();
    if (!value || /[?؟]/.test(value)) continue;
    if (step.key === 'phone' && (value.replace(/[^\d٠-٩]/g, '').length < 10)) continue;
    order[step.key] = value.slice(0, 200);
  }
  if (!order.piece) {
    const named = [...turns].reverse().find((t) => t.from === 'customer' && matchProduct(t.text, shop.products));
    if (named) order.piece = matchProduct(named.text, shop.products)!.name;
  }
  return order;
}

function orderLines(order: Partial<Record<OrderKey, string>>, shop: ShopInfo): string {
  const ship = order.governorate && !shop.shippingQuote ? shippingFor(order.governorate, shop.shipping) : null;
  const quoted = order.governorate && shop.shippingQuote ? shop.shippingQuote(order.governorate) : null;
  return [
    `- ${order.qty ?? '1'} × ${order.piece}${order.color ? ` (${order.color})` : ''}`,
    `الاسم: ${order.name}`,
    `الموبايل: ${order.phone}`,
    `العنوان: ${order.governorate}، ${order.address}`,
    ship ? `الشحن لـ${ship.gov}: ${ship.zone.fee}${ship.zone.days ? ` (بيوصل في ${ship.zone.days})` : ''}` : '',
    quoted ? `الشحن: ${quoted}` : '',
    shop.payment?.length ? `الدفع: ${shop.payment.join(' أو ')}` : '',
  ].filter(Boolean).join('\n');
}

/** An answer to her question from the shop data and the owner's facts, or null. */
function shopAnswer(message: string, facts: string[], shop: ShopInfo, price?: string): string | null {
  const product = matchProduct(message, shop.products);
  if (product && (PRICE_Q.test(message) || isQuestion(message))) {
    return [
      `${product.name}${product.price ? ` سعرها ${product.price}` : ''}.`,
      product.colors ? `متاحة بالألوان دي: ${product.colors}.` : '',
      product.url ? `تفاصيلها وصورها هنا: ${product.url}` : '',
    ].filter(Boolean).join('\n');
  }
  if (SHIPPING_Q.test(message) && shop.shippingQuote) {
    // Never a shipping price before she names her place: the question is the hook.
    return shop.shippingQuote(message) ?? `الشحن بيفرق حسب المحافظة 🌸 ${GOV_HOOK}`;
  }
  if (SHIPPING_Q.test(message)) {
    const ship = shippingFor(message, shop.shipping);
    if (ship) return `الشحن لـ${ship.gov} ${ship.zone.fee}${ship.zone.days ? `، وبيوصل في ${ship.zone.days}` : ''}.`;
    if (shop.shipping?.length) return `بنشحن لكل المحافظات، والسعر حسب المحافظة: ${shop.shipping.map((z) => `${z.governorates.slice(0, 2).join(' و')}${z.governorates.length > 2 ? ' وغيرها' : ''} ${z.fee}`).join('، ')}.`;
  }
  if (PAYMENT_Q.test(message) && shop.payment?.length) return `الدفع ${shop.payment.join(' أو ')}.`;
  if (SITE_Q.test(message) && shop.storeUrl) return `تقدري تطلبي من الموقع: تختاري القطعة واللون وتضيفيها للسلة وتكملي الطلب: ${shop.storeUrl}\nأو أسجلهولك أنا هنا على طول.`;
  if (PRICE_Q.test(message) && price) return price;
  const fact = bestFact(message, facts);
  return fact;
}

/** One step of the retail sale. The caller already handled complaints and requests for a person. */
export function retailReply(input: { brand: string; price?: string; facts: string[]; history: Turn[]; message: string; shop?: ShopInfo }): SalesAnswer {
  const { brand, price, facts, history } = input;
  const shop = input.shop ?? {};
  const message = input.message.trim();
  const lastOurs = [...history].reverse().find((t) => t.from === 'business')?.text ?? '';
  const order = orderSoFar(history, message, shop);
  const inOrder = ORDER_STEPS.some((s) => lastOurs.includes(s.ask)) || lastOurs.includes(ASK_CONFIRM);
  const next = ORDER_STEPS.find((s) => !order[s.key]);
  const quote = message.replace(/\s+/g, ' ').slice(0, 70);

  if (lastOurs.includes(ASK_CONFIRM) && YES.test(message)) {
    return {
      reply: `تمام، طلبك اتسجل ✅ ${ON_WHATSAPP} على التفاصيل وميعاد التوصيل. شكراً إنك اخترتي ${brand} 🌸`,
      stage: 'won', dealReady: true, status: 'qualified',
      summary: `أكدت طلب: ${order.qty ?? '1'} × ${order.piece ?? '؟'}${order.color ? ` (${order.color})` : ''}، ${order.name ?? ''}، ${order.phone ?? ''}، ${order.governorate ?? ''}، ${order.address ?? ''}.`,
    };
  }
  if (lastOurs.includes(ASK_CONFIRM) && NO.test(message)) {
    return { reply: 'ولا يهمك 🌸 قوليلي تحبي تغيّري إيه في الطلب؟', stage: 'close', dealReady: false, status: 'qualified', summary: 'عايزة تغيّر حاجة في الطلب.' };
  }
  if (lastOurs.includes(ASK_ORDER) && NO.test(message)) {
    return {
      reply: `ولا يهمك، خدي وقتك.${shop.storeUrl ? ` ولو حابة تطلبي بنفسك من الموقع: ${shop.storeUrl}` : ''}`,
      stage: 'answer', dealReady: false, status: 'contacted', summary: 'لسه بتفكر.',
    };
  }

  const nextStep = next ? next.ask : `ده طلبك:\n${orderLines(order, shop)}\n\n${ASK_CONFIRM}`;
  if (EXCHANGE_Q.test(message) || TRACK_Q.test(message)) {
    // Policy questions are answered by the owner's facts; the case itself is handled by a person on WhatsApp.
    const fact = bestFact(message, facts);
    return {
      reply: `${fact ? `${fact}\n` : ''}ابعتيلي رقم الطلب أو اسمك ورقمك، والفريق هيراجعه و${ON_WHATSAPP}.`,
      stage: 'answer', dealReady: false, status: 'contacted', summary: `سألت: "${quote}".`,
    };
  }
  if (isQuestion(message) || PRICE_Q.test(message) || SHIPPING_Q.test(message)) {
    const answer = shopAnswer(message, facts, shop, price);
    const then = inOrder ? nextStep : matchProduct(message, shop.products) ? ASK_ORDER : ASK_NEED;
    return {
      reply: answer?.includes(GOV_HOOK) ? answer : `${answer ?? `سؤال حلو، هتأكدلك منه و${ON_WHATSAPP}.`}\n\n${then}`,
      stage: inOrder ? 'close' : 'offer', dealReady: false, status: inOrder ? 'qualified' : 'contacted',
      summary: answer ? `سألت: "${quote}"، وجاوبناها.` : `سألت: "${quote}"، ومحتاجة رد من الفريق.`,
    };
  }
  const startsOrder = (lastOurs.includes(ASK_ORDER) && YES.test(message)) || WANTS.test(message) || Boolean(matchProduct(message, shop.products));
  if (inOrder || startsOrder) {
    const opening = !inOrder && order.piece ? `تمام، ${order.piece} 🌸 ` : inOrder ? '' : 'تمام 🌸 ';
    return {
      reply: `${opening}${nextStep}`.trim(),
      stage: 'close', dealReady: false, status: 'qualified',
      summary: next ? `بتطلب، وسألناها: ${next.ask}` : 'بعتنالها ملخص الطلب تأكده.',
    };
  }
  return {
    reply: `أهلاً بيكي في ${brand} 🌸${price ? `\n${price}` : ''}\n${ASK_NEED}`,
    stage: 'qualify', dealReady: false, status: 'new', summary: `كتبت: "${quote}".`,
  };
}
