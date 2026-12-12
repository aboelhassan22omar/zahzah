import type { CopyGenerationRequest, CopyRegenerationRequest, VideoScriptScene } from '../types/index.js';
import { usablePriceSummary } from './pricing.js';
import { isModestFashion } from '../media/brandKit.js';
import { colourCountLabel, priceLabel, type ProductCopyFacts } from '../media/productSource.js';

/**
 * Copy used without an AI provider. No prices, discounts or statistics in here: the price is
 * added from `publicPriceSummary`, and everything else has to be true for any customer.
 */

type Line = readonly [arabic: string, english: string];

interface Angle {
  title: string;
  headlineAr: string;
  captionAr: string;
  captionEn: string;
  hashtags: string[];
  imagePrompt: string;
  /** Hook, middle and detail lines; the closing call to action is shared. */
  beats: readonly [Line, Line, Line];
  shots: readonly [string, string, string];
}

export interface CopyDraft {
  title: string;
  headlineAr: string;
  captionAr: string;
  captionEn: string;
  hashtags: string[];
  imagePrompt: string;
  videoScriptScenes: VideoScriptScene[];
  ctaText: string;
}

interface Names {
  en: string;
  ar: string;
  industry: string;
}

function pagerAngles({ en, ar }: Names): Angle[] {
  return [
    {
      title: 'وداعاً لأجهزة البيدجر اللي بتضيع',
      headlineAr: 'وداعاً لأجهزة البيدجر اللي بتضيع',
      captionAr: `جهاز ضاع، وجهاز بطاريته فاضية، وعميل واقف مستني. مع ${ar} العميل يعمل سكان للـ QR ويوصله تنبيه على موبايله أول ما طلبه يجهز. من غير أجهزة، ومن غير ما ينزل تطبيق.`,
      captionEn: `One pager is missing, another has a dead battery, and a customer is still waiting. With ${en} guests scan a QR code and their own phone tells them when the order is ready. No hardware, no app to install.`,
      hashtags: ['#بوكيت_بيجر', '#كافيهات_مصر', '#مطاعم_القاهرة', '#تنظيم_الطلبات'],
      imagePrompt:
        'Counter of a busy modern Cairo café, a small clean acrylic stand beside the till, a guest glancing at a glowing phone, warm evening light, shallow depth of field',
      beats: [
        ['جهاز بيدجر تاني ضاع؟', 'Lost another pager?'],
        ['سكان واحد والتنبيه على موبايل العميل', 'One scan, and their own phone calls them'],
        ['من غير أجهزة ومن غير تطبيق', 'No hardware. No app.'],
      ],
      shots: ['Drawer full of broken plastic pagers.', 'Guest scans the QR stand at the counter.', 'Phone on the table lights up: order ready.'],
    },
    {
      title: 'خلي الزحمة تقعد مكانها',
      headlineAr: 'خلي الزحمة تقعد مكانها',
      captionAr: `وقت الذروة والناس واقفة قدام الكاشير بتسأل: "طلبي جهز؟". ${ar} بيخلي كل عميل يقعد براحته ويوصله تنبيه لما طلبه يخلص، والباريستا يشتغل من غير ما ينادي على حد.`,
      captionEn: `Rush hour, and everyone is standing at the till asking "is mine ready?". ${en} lets guests sit down and get an alert when their order is done, so the barista can stop shouting names.`,
      hashtags: ['#بوكيت_بيجر', '#تنظيم_الكافيهات', '#كافيهات_المعادي', '#أصحاب_الكافيهات'],
      imagePrompt:
        'Calm upscale Cairo café at rush hour, guests seated and relaxed, one checking a phone, free space around the pickup counter, natural light',
      beats: [
        ['"طلبي جهز؟" كام مرة في اليوم؟', '"Is mine ready?" All day long.'],
        ['خلي العميل يقعد ويستنى براحته', 'Let guests sit while they wait'],
        ['أول ما يجهز، موبايله ينبهه', 'Their phone tells them when it is done'],
      ],
      shots: ['Crowd leaning over a café counter.', 'Guests seated, relaxed, phones on the table.', 'Barista taps Ready on a tablet.'],
    },
    {
      title: 'ضغطة من الباريستا وتنبيه للعميل',
      headlineAr: 'ضغطة من الباريستا وتنبيه للعميل',
      captionAr: `الطلب جهز؟ الباريستا بيضغط مرة واحدة والعميل يوصله التنبيه على طول. ${ar} مش محتاج أجهزة جديدة على الكاونتر.`,
      captionEn: `Order ready? The barista taps once and the guest gets the alert. ${en} needs no new devices on your counter.`,
      hashtags: ['#بوكيت_بيجر', '#باريستا', '#ادارة_مطاعم', '#مشاريع_صغيرة'],
      imagePrompt:
        'Barista hand tapping a tablet beside a freshly made latte, espresso machine blurred behind, crisp commercial light, Cairo specialty café',
      beats: [
        ['الباريستا بينادي والعميل مش سامع؟', 'Calling names over the music?'],
        ['ضغطة واحدة لما الطلب يجهز', 'One tap when the order is ready'],
        ['والعميل يوصله التنبيه في إيده', 'The alert lands in the guest’s hand'],
      ],
      shots: ['Barista calling into a loud room.', 'Finger taps Ready on a tablet.', 'Guest smiles at the phone and stands up.'],
    },
    {
      title: 'العميل معاه البيدجر في جيبه',
      headlineAr: 'البيدجر موجود في جيب عميلك',
      captionAr: `ليه تشتري أجهزة وتشحنها وتدور عليها؟ موبايل العميل هو البيدجر. ${ar} بيشتغل بـ QR على الترابيزة أو على الريسيت، وتقدر تشوفه عندك في ديمو قصير.`,
      captionEn: `Why buy, charge and chase devices when every guest carries one? ${en} runs from a QR code on the table or the receipt. See it working in your place with a short demo.`,
      hashtags: ['#بوكيت_بيجر', '#كيو_آر', '#مطاعم_مصر', '#كافيه'],
      imagePrompt:
        'Smartphone resting on a marble café table next to a receipt and an espresso, screen softly glowing, top-down editorial composition',
      beats: [
        ['عميلك معاه البيدجر بالفعل', 'Your guest already has the pager'],
        ['QR على الترابيزة أو الريسيت', 'A QR code on the table or receipt'],
        ['وشوفه في مكانك بديمو قصير', 'See it in your place with a short demo'],
      ],
      shots: ['Guest puts a phone on the table.', 'QR code on a receipt being scanned.', 'Owner watching a quick demo at the counter.'],
    },
  ];
}

function coffeeAngles({ en, ar }: Names): Angle[] {
  return [
    {
      title: 'تحميص الأسبوع ده جاهز',
      headlineAr: 'تحميصة الأسبوع وصلت طازة',
      captionAr: `ريحة البن لسه طالع من المحمصة حاجة تانية خالص. تحميصة الأسبوع من ${ar} جاهزة، للإسبريسو أو الـ V60. قولنا بتعمل قهوتك إزاي ونرشحلك المناسب.`,
      captionEn: `Nothing smells like coffee straight from the roaster. This week’s batch from ${en} is ready, for espresso or V60. Tell us how you brew and we will suggest a match.`,
      hashtags: ['#قهوة_مختصة', '#قهوة_القاهرة', '#تحميص_طازة', '#قهوة'],
      imagePrompt:
        'Freshly roasted glossy coffee beans pouring from a roaster drum, warm window light, fine steam, dark background, macro editorial photography',
      beats: [
        ['تحميصة الأسبوع وصلت', 'This week’s roast is here'],
        ['بن طازة للإسبريسو والـ V60', 'Fresh beans for espresso and V60'],
        ['قولنا بتعملها إزاي ونرشحلك', 'Tell us how you brew, we match it'],
      ],
      shots: ['Beans pour out of the roaster.', 'Slow espresso extraction with thick crema.', 'Bag being sealed by hand.'],
    },
    {
      title: 'قهوة المكتب تستاهل أحسن',
      headlineAr: 'قهوة المكتب مش لازم تكون بايتة',
      captionAr: `الاجتماع الطويل بيستاهل كوباية مظبوطة. ${ar} بيوصل للمكاتب والكافيهات بن محمص طازة باشتراك منتظم، من غير ما حد يفتكر يطلب.`,
      captionEn: `Long meetings deserve a proper cup. ${en} supplies offices and cafés with freshly roasted coffee on a regular subscription, so nobody has to remember to reorder.`,
      hashtags: ['#قهوة_المكتب', '#القاهرة_الجديدة', '#شركات_القاهرة', '#قهوة_طازة'],
      imagePrompt:
        'Bright modern Cairo office kitchen, hands pouring filter coffee for colleagues, kraft coffee bag on the counter, morning light',
      beats: [
        ['قهوة مكتبك محمصة إمتى؟', 'When was your office coffee roasted?'],
        ['بن طازة باشتراك منتظم', 'Fresh coffee on a regular subscription'],
        ['للمكاتب والكافيهات', 'For offices and cafés'],
      ],
      shots: ['Tired colleague looks at a bland cup.', 'Fresh bag opened in an office kitchen.', 'Team sharing filter coffee.'],
    },
    {
      title: 'بص على تاريخ التحميص الأول',
      headlineAr: 'بص على تاريخ التحميص الأول',
      captionAr: `قبل ما تشتري بن، دور على تاريخ التحميص. هو اللي بيفرق في الريحة والطعم أكتر من أي كلام مكتوب على الكيس. اسأل ${ar} عن أحدث تحميصة قبل ما تطلب.`,
      captionEn: `Before you buy coffee, look for the roast date. It tells you more about smell and taste than anything else on the bag. Ask ${en} about the latest batch before you order.`,
      hashtags: ['#قهوة_مختصة', '#نصايح_قهوة', '#باريستا_البيت', '#قهوة_مصر'],
      imagePrompt:
        'Close-up of a kraft coffee bag and scattered beans on dark wood, hand holding a scoop, moody side light',
      beats: [
        ['قبل ما تشتري بن، بص هنا', 'Before you buy coffee, look here'],
        ['تاريخ التحميص هو اللي بيفرق', 'The roast date makes the difference'],
        ['اسألنا عن أحدث تحميصة', 'Ask us about the latest batch'],
      ],
      shots: ['Hand turns a coffee bag around.', 'Finger points at the roast date.', 'Fresh grounds blooming under hot water.'],
    },
    {
      title: 'محتار تختار أنهي بن؟ دوق الأول',
      headlineAr: 'مش عارف تختار؟ دوق الأول',
      captionAr: `مش لازم تختار نوع واحد وانت مش متأكد. بوكس التذوق من ${ar} بيخليك تجرب أكتر من نوع وتعرف ذوقك، وبعدها تطلب اللي عجبك.`,
      captionEn: `You do not have to commit to one coffee. The tasting box from ${en} lets you try several, find your taste, then order the one you liked.`,
      hashtags: ['#بوكس_قهوة', '#تذوق_قهوة', '#قهوة_مختصة', '#قهوة_القاهرة'],
      imagePrompt:
        'Three small cups of coffee in a row with three little piles of beans, linen cloth, soft daylight, top-down composition',
      beats: [
        ['محتار تختار أنهي بن؟', 'Not sure which coffee?'],
        ['دوق أكتر من نوع في بوكس واحد', 'Try several in one box'],
        ['واطلب اللي عجبك', 'Then order your favourite'],
      ],
      shots: ['Shelf full of different coffee bags.', 'Three cups lined up for tasting.', 'A smile after the first sip.'],
    },
  ];
}

function generalAngles({ en, ar, industry }: Names): Angle[] {
  const tag = `#${ar.trim().replace(/[^\p{L}\p{N}]+/gu, '_')}`;
  return [
    {
      title: `اتعرف على ${ar}`,
      headlineAr: `اتعرف على ${ar}`,
      captionAr: `لو بتدور على حد تثق فيه، ابدأ بسؤال. فريق ${ar} بيرد عليك على واتساب ويقولك بوضوح إيه المناسب ليك.`,
      captionEn: `Looking for someone you can trust? Start with a question. The ${en} team answers on WhatsApp and tells you plainly what fits.`,
      hashtags: [tag, '#مصر', '#القاهرة', '#مشاريع_مصرية'],
      imagePrompt: `Welcoming scene from a ${industry} business in Cairo, real people at work, natural light, honest documentary style`,
      beats: [
        [`اتعرف على ${ar}`, `Meet ${en}`],
        ['اسأل قبل ما تقرر', 'Ask before you decide'],
        ['ورد واضح من الفريق', 'Get a clear answer from the team'],
      ],
      shots: ['Team greeting a customer.', 'Close-up of careful work.', 'Phone with a friendly chat.'],
    },
    {
      title: `اسأل ${ar} في أي حاجة`,
      headlineAr: 'عندك سؤال؟ ابعته دلوقتي',
      captionAr: `السؤال اللي في بالك غالباً حد سأله قبلك. ابعته لـ ${ar} على واتساب وهنرد عليك بالتفاصيل.`,
      captionEn: `Whatever you are wondering, someone has probably asked it before. Send it to ${en} on WhatsApp and we will answer with the details.`,
      hashtags: [tag, '#اسأل', '#خدمة_عملاء', '#مشاريع_مصرية'],
      imagePrompt: `Person in Cairo typing a message on a phone, ${industry} setting softly blurred behind, warm light`,
      beats: [
        ['عندك سؤال؟', 'Got a question?'],
        ['ابعته على واتساب', 'Send it on WhatsApp'],
        ['ونرد عليك بالتفاصيل', 'We answer with the details'],
      ],
      shots: ['Person hesitating over a phone.', 'Message being typed.', 'Reply arriving.'],
    },
    {
      title: `${ar} بيشتغل إزاي`,
      headlineAr: 'تلات خطوات وخلاص',
      captionAr: `تبعتلنا على واتساب، نفهم محتاج إيه، ونقولك الخطوة الجاية. كده بنشتغل في ${ar}: من غير لف ولا دوران.`,
      captionEn: `You message us, we learn what you need, and we tell you the next step. That is how ${en} works.`,
      hashtags: [tag, '#خطوات', '#مصر', '#مشاريع_صغيرة'],
      imagePrompt: `Hands at work in a ${industry} business, tidy workspace, crisp daylight, editorial photography`,
      beats: [
        ['ابعتلنا على واتساب', 'You message us'],
        ['نفهم محتاج إيه', 'We learn what you need'],
        ['ونقولك الخطوة الجاية', 'We tell you the next step'],
      ],
      shots: ['Opening a chat.', 'Conversation with a customer.', 'Work being handed over.'],
    },
  ];
}

/** The piece a fashion post is about; templates only state what is in it. */
function pieceName(product: ProductCopyFacts | undefined): string {
  return product?.nameAr.replace(/[()]/g, '').replace(/\s+/g, ' ').trim() || 'القطعة';
}

/**
 * Hijab, niqab and modest wear (owner, 2026-12-11): women addressed in the feminine, WhatsApp the
 * only way to order, and only real facts of the piece (name, colours, material, price).
 */
function fashionAngles({ en, ar }: Names, product: ProductCopyFacts | undefined): Angle[] {
  const piece = pieceName(product);
  const material = product?.material ?? product?.fabric;
  const colours = product && product.colourCount > 1 ? `متوفر بـ${colourCountLabel(product.colourCount)}` : '';
  const someColours = product?.colours.slice(0, 4).join(' و') ?? '';
  const tag = `#${ar.trim().replace(/[^\p{L}\p{N}]+/gu, '_')}`;
  const materialLine = material ? `${material}.` : '';
  return [
    {
      title: `${piece} من ${ar}`,
      headlineAr: piece,
      captionAr: [`${piece} من ${ar}. ${materialLine}`.trim(), colours && `${colours}${someColours ? `، منهم ${someColours}` : ''}.`, 'اطلبي دلوقتي من الموقع أو على واتساب وإحنا نساعدك تختاري اللون اللي يليق عليكي.'].filter(Boolean).join('\n'),
      captionEn: `${en}: ${product?.nameAr ?? 'our new piece'}. Order from our store or on WhatsApp.`,
      hashtags: [tag, '#حجاب', '#خمار', '#محجبات_مصر'],
      imagePrompt: 'Real studio photo of the product from the catalogue (no generated garment).',
      beats: [
        [piece, piece],
        [material || 'خامة مريحة طول اليوم', material || 'Comfortable all day'],
        [colours || 'اختاري لونك', colours || 'Choose your colour'],
      ],
      shots: ['The piece, front view.', 'A second colour.', 'Close look at the fabric.'],
    },
    {
      title: `ألوان ${piece}`,
      headlineAr: colours || `ألوان ${piece}`,
      captionAr: [`محتارة في اللون؟ ${piece} ${colours || 'بألوان هادية'}.`, someColours && `من ألوانه: ${someColours}.`, 'ابعتيلنا لون لبسك على واتساب ونرشحلك اللي يمشي معاه.'].filter(Boolean).join('\n'),
      captionEn: `Not sure which colour? ${product?.nameAr ?? 'This piece'} comes in ${product?.colourCount ?? 'several'} colours. Send us your outfit colour on WhatsApp.`,
      hashtags: [tag, '#ألوان', '#طرح', '#ستايل_محجبات'],
      imagePrompt: 'Grid of the real catalogue photos of the piece in its colours.',
      beats: [
        ['محتارة في اللون؟', 'Which colour?'],
        [colours || `ألوان ${piece}`, colours || 'Many colours'],
        ['ابعتيلنا لون لبسك ونرشحلك', 'Send us your outfit colour'],
      ],
      shots: ['First colour.', 'Second colour.', 'Third colour.'],
    },
    {
      title: `${piece} لكل يوم`,
      headlineAr: 'أناقة هادية لكل مشوار',
      captionAr: [`للشغل والجامعة والخروج: ${piece} بيتلبس بسهولة ويفضل مظبوط طول اليوم.`, material && `الخامة: ${material}.`, 'اطلبي من الموقع أو على واتساب، وإحنا معاكي لحد ما يوصلك.'].filter(Boolean).join('\n'),
      captionEn: `For work, university and going out: ${product?.nameAr ?? 'this piece'}. Order from the store or on WhatsApp.`,
      hashtags: [tag, '#لبس_محتشم', '#حجاب_عملي', '#محجبات'],
      imagePrompt: 'Real catalogue photo of the piece, front and back.',
      beats: [
        ['أناقة هادية لكل مشوار', 'Quiet elegance for every day'],
        [piece, piece],
        [material || 'سهل في اللبس', material || 'Easy to wear'],
      ],
      shots: ['The piece, front.', 'The back view.', 'A detail.'],
    },
  ];
}

/**
 * Openings for Egyptian modest-fashion reels and posts (owner, 2026-12-12): the first two seconds stop
 * the thumb with a question she recognises, a "wait", a daily dilemma or a short list; the second line
 * names the desire. No claims about the piece in here: the facts come from the product only.
 */
export interface FashionHook {
  /** Small pill above the headline. */
  tag: string;
  /** The first line on screen (and the first spoken words). */
  hook: string;
  /** What she wants, the second scene. */
  desire: string;
  /** Floating badges of the second scene, 1 or 2 words each. */
  chips: readonly string[];
  /** The pattern, for the AI writer and the reports. */
  format: string;
  /** Only for these categories (catalogue category words); empty = any piece. */
  for?: RegExp;
}

export const FASHION_HOOKS: readonly FashionHook[] = [
  { tag: 'لكل بنت بتحب الستر الشيك', hook: 'دوّرتي كتير على طلّة هادية؟', desire: 'ستر كامل.. وشياكة من غير مبالغة', chips: ['ستر', 'أناقة', 'ألوان هادية'], format: 'a question about a search she knows' },
  { tag: 'قبل ما تختاري خمارك الجاي', hook: 'استني.. شوفي ده الأول', desire: 'ألوان هادية تمشي مع كل لبسك', chips: ['ألوان هادية', 'ستر', 'شياكة'], format: 'pattern interrupt: wait, look at this first' },
  { tag: 'سؤال كل صبح', hook: 'ألبس إيه النهارده وأبقى مستورة وشيك؟', desire: 'طقم واحد يحلّ الحيرة دي', chips: ['ستر', 'شياكة', 'احتشام'], format: 'the daily dilemma, answered by the piece' },
  { tag: 'من دار الأميرة', hook: 'طلّة ملكية.. بهدوء', desire: 'اختاري لونك وإحنا نوصّلهولك', chips: ['ملكية', 'هادية', 'محتشمة'], format: 'bold promise of a look, then an easy next step' },
  { tag: 'لونك الهادي', hook: 'لو بتحبي الألوان الهادية.. ده ليكي', desire: 'ألوان هادية مختارة بعناية', chips: ['بيج', 'بني', 'أسود'], format: 'calls out who it is for' },
  { tag: '3 حاجات', hook: '3 حاجات بتفرق في أي خمار', desire: 'الستر.. الخامة.. واللون', chips: ['الستر', 'الخامة', 'اللون'], format: 'a short numbered list', for: /خمار|طقم/ },
  { tag: 'للمنتقبة', hook: 'نقابك يستاهل يبقى شيك', desire: 'ستر كامل وطلّة مرتبة', chips: ['ستر', 'شياكة', 'احتشام'], format: 'speaks to one kind of customer', for: /نقاب|نينجا/ },
  { tag: 'للمشاوير والشغل', hook: 'طلّتك الهادية في كل مشوار', desire: 'من الصبح لآخر اليوم وإنتي مرتاحة في لبسك', chips: ['الشغل', 'الجامعة', 'الخروج'], format: 'one piece for every place she goes' },
];

/** The hook of a post: seeded (same post, same hook), skipping hooks made for other kinds of piece. */
export function fashionHook(seed: number, pieceText = ''): FashionHook {
  const usable = FASHION_HOOKS.filter((h) => !h.for || h.for.test(pieceText));
  return usable[Math.abs(seed) % usable.length];
}

/** The hook patterns described for the AI writer (it writes fresh words in the same shape). */
export const HOOK_FORMULAS = FASHION_HOOKS.map((h) => `${h.format}: «${h.hook}» then «${h.desire}»`);

const rotation = new Map<string, number>();

/** Next template for the project, never the one whose title is being replaced. */
export function draftFromTemplate(
  req: (CopyGenerationRequest | CopyRegenerationRequest) & { product?: ProductCopyFacts },
  replacedTitle?: string
): CopyDraft {
  const slug = (req.projectSlug || 'pocket-pager').toLowerCase();
  const business = `${slug} ${req.projectName ?? ''} ${req.industry ?? ''}`.toLowerCase();
  const isPager = /pager/.test(business);
  const isCoffee = !isPager && /coffee|roast/.test(business);
  const isFashion = !isPager && !isCoffee && isModestFashion(`${business} ${req.projectNameAr ?? ''}`);
  const en = req.projectName?.trim() || (isPager ? 'Pocket Pager' : isCoffee ? 'Nile Roast Coffee' : 'our team');
  const ar = req.projectNameAr?.trim() || (en === 'Pocket Pager' ? 'بوكيت بيجر' : en);
  const names: Names = { en, ar, industry: req.industry?.trim() || 'local service' };
  const angles = isPager ? pagerAngles(names) : isCoffee ? coffeeAngles(names) : isFashion ? fashionAngles(names, req.product) : generalAngles(names);
  // A piece's own catalogue price may be quoted next to (never instead of) the project price.
  const piecePrice = isFashion ? priceLabel(req.product?.priceEgp) : undefined;

  // Rotating instead of hashing: several posts generated in a row must not repeat.
  let position = rotation.get(slug) ?? Math.floor(Math.random() * angles.length);
  let angle = angles[position % angles.length];
  if (replacedTitle && angle.title.toLowerCase() === replacedTitle.trim().toLowerCase()) {
    position += 1;
    angle = angles[position % angles.length];
  }
  rotation.set(slug, (position + 1) % angles.length);

  const price = usablePriceSummary(req.publicPriceSummary);
  const close: Line = isPager
    ? ['احجز ديمو على واتساب', 'Book a demo on WhatsApp']
    : isCoffee
      ? ['اطلب على واتساب', 'Order on WhatsApp']
      : isFashion
        ? ['اطلبي من الموقع أو على واتساب', 'Order from the store or on WhatsApp']
        : ['راسلنا على واتساب', 'Message us on WhatsApp'];
  // Fashion: the reel opens on a hook from the library, then her desire, then the piece's facts.
  const opener = isFashion ? fashionHook(position, `${req.product?.nameAr ?? ''} ${req.product?.category ?? ''}`) : undefined;
  const lines: Line[] = opener
    ? [[opener.hook, opener.hook], [opener.desire, opener.desire], angle.beats[1], angle.beats[2], close]
    : [...angle.beats, close];
  const season = req.upcomingSeason;
  // Directions for whoever films it; never shown on screen.
  const hook = req.autoLearnedBestHook?.trim();
  const opening = hook ? `${angle.shots[0]} Opening that worked before: ${hook}` : angle.shots[0];
  const shots = opener
    ? [`Hook: ${opener.format}.`, 'Her desire, the piece close up.', angle.shots[1], angle.shots[2], 'Closing card with the WhatsApp call to action.']
    : [opening, angle.shots[1], angle.shots[2], 'Closing card with the WhatsApp call to action.'];

  return {
    title: angle.title,
    headlineAr: opener && !/متوفر/.test(angle.headlineAr) ? opener.hook : angle.headlineAr,
    captionAr: [
      angle.captionAr,
      season && (isFashion ? `جاهزين معاكي في ${season.nameAr}.` : `جاهزين معاك في ${season.nameAr}.`),
      piecePrice && `سعر ${pieceName(req.product)}: ${piecePrice.replace('بـ', '')}`,
      price && `السعر: ${price}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    captionEn: season ? `${angle.captionEn} Ready for ${season.nameEn} with you.` : angle.captionEn,
    hashtags: season
      ? [...angle.hashtags, `#${season.nameAr.trim().replace(/[^\p{L}\p{N}]+/gu, '_')}`]
      : [...angle.hashtags],
    imagePrompt: angle.imagePrompt,
    videoScriptScenes: lines.map(([arabic, english], index) => ({
      sceneNumber: index + 1,
      durationSeconds: opener ? 3 : index === 1 ? 4 : 3,
      visualDescription: shots[index],
      overlayTextAr: arabic,
      overlayTextEn: english,
      voiceoverAr: arabic,
    })),
    ctaText: close[0],
  };
}
