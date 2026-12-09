import type { MediaType, Project } from '../types/domain';
import { arabizePost } from './arabicDemo';

/** Copy bank for local mode. `{{price}}` becomes the project's public price, the only price source. */
export interface AiVariantTemplate {
  title: string;
  caption: string;
  hashtags: string[];
  ctaText: string;
  visualHeadline: string;
  visualStyle: string;
  videoScenes?: string[];
}

const POCKET_PAGER_IMAGE_VARIANTS: AiVariantTemplate[] = [
  {
    title: 'Zero Lost Buzzers: Save 18,000+ EGP Every Year on Your Counter',
    caption:
      'كل شهر كافيهك بيخسر 2 لـ 3 أجهزة بيجر بلاستيك بين كسر وبطارية ضعيفة. Pocket Pager بيشتغل مباشرة على موبايل العميل. {{price}}\n\nEliminate hardware replacement bills forever with instant QR order-ready alerts.',
    hashtags: ['#PocketPagerEG', '#كافيهات_مصر', '#SaveEGP', '#ZeroHardware', '#CairoCafes'],
    ctaText: 'ابعت "1" على واتساب لاستلام مقارنة التكلفة الكاملة',
    visualHeadline: 'SAVE 18,000+ EGP/YR • ZERO PLASTIC',
    visualStyle: 'ROI Split Card • Cobalt Glow',
  },
  {
    title: 'Keep Your Terrace Calm: Silent Mobile Pickup Alerts',
    caption:
      'ضيوفك جايين يستمتعوا بالقهوة والهدوء مش صوت النداء العالي على الأرقام. مع Pocket Pager التنبيه بيوصل بهدوء على موبايل العميل أول ما طلبه يجهز.\n\nElevate your café ambiance and boost Google Maps ratings effortlessly.',
    hashtags: ['#Zamalek', '#MaadiCafes', '#PocketPager', '#CafeAmbiance', '#HospitalityEG'],
    ctaText: 'Reply "2" on WhatsApp for a 3-min live café demo',
    visualHeadline: 'CALM TERRACE • INSTANT PHONE BUZZ',
    visualStyle: 'Liquid Glass • Minimalist Counter',
  },
  {
    title: 'Handle 250+ Rush-Hour Orders Without Extra Counter Staff',
    caption:
      'في زحمة الويك إند الكاونتر بيتزحم والعملاء بيسألوا كل دقيقة "الأوردر فين؟". شاشة Pocket Pager بتطمن العميل وتخلي فريقك يركز في التحضير.\n\nServe faster during Thursday & Friday peaks with zero counter chaos.',
    hashtags: ['#WeekendRush', '#PocketPagerEG', '#مطاعم_القاهرة', '#QSRTech', '#Operations'],
    ctaText: 'DM "1" on WhatsApp for 5-min branch onboarding',
    visualHeadline: '250+ RUSH ORDERS • ZERO COUNTER CHAOS',
    visualStyle: 'Telemetry Bar Card • Obsidian Dark',
  },
];

const POCKET_PAGER_VIDEO_VARIANTS: AiVariantTemplate[] = [
  {
    title: 'Why Smart Cairo Cafés Are Ditching Plastic Coasters in 2026',
    caption:
      'أصحاب الكافيهات في المعادي والتجمع سابوا البيجر البلاستيك ونقلوا على QR Pager! شوف في 20 ثانية إزاي الأوردر بيوصل للعميل من غير صوت ولا زحمة.\n\nZero app download. Instant vibration & WhatsApp backup alert.',
    hashtags: ['#CairoCafes', '#PocketPagerEG', '#ReelsEgypt', '#SmartCafe', '#ZeroHardware'],
    ctaText: 'ابعت "2" على واتساب للتجربة الحية النهارده',
    visualHeadline: 'SMART CAIRO CAFÉS DITCH PLASTIC BUZZERS',
    visualStyle: '9:16 Hook-First Contrast Reel',
    videoScenes: [
      '0-3s Hook: Broken plastic coaster tossed into drawer during busy evening shift',
      '3-9s Demo: Guest scans sleek counter QR stand in 1.5 seconds (no app needed)',
      '9-15s Payoff: Barista taps Ready -> guest phone chimes & lights up emerald green',
      '15-20s CTA: "Zero hardware. Tap the WhatsApp link for a 5-minute setup"',
    ],
  },
  {
    title: 'From Order Paid to Cup in Hand — 38% Faster Pickup Flow',
    caption:
      'العميل اللي بيستلم قهوته سخنة وفي ثواني بيرجعلك تاني كل أسبوع! شوف تجربة العميل كاملة مع Pocket Pager في أقل من نص دقيقة ☕⚡\n\nFaster table turns + branded wait screen upsells.',
    hashtags: ['#SpecialtyCoffeeEG', '#PocketPager', '#TikTokEgypt', '#CafeGrowth', '#QRPager'],
    ctaText: 'Tap WhatsApp link & send "1" for EGP packages',
    visualHeadline: '38% FASTER PICKUP • HOTTER COFFEE',
    visualStyle: '9:16 POV Bar-to-Table Reel',
    videoScenes: [
      '0-3s Hook: Timer starts the second barista finishes pouring latte art',
      '3-8s Trigger: Single tap on counter tablet sends instant browser + WhatsApp ping',
      '8-15s Pickup: Guest walks straight up smiling — zero shouted names or confusion',
      '15-21s CTA: "Upgrade your counter in 5 minutes — WhatsApp 1"',
    ],
  },
];

const NILE_ROAST_IMAGE_VARIANTS: AiVariantTemplate[] = [
  {
    title: 'Fresh Cairo Roast: Zero Middlemen, Maximum Crema',
    caption:
      'بنوصّلك البن من المحمصة مباشرة لباب الكافيه خلال 48 ساعة من التحميص عشان كل كوب إسبريسو يطلع بكريما غنية وثابتة.\n\n{{price}}',
    hashtags: ['#NileRoast', '#قهوة_مختصة', '#CairoRoastery', '#WholesaleCoffee', '#EspressoEG'],
    ctaText: 'ابعت "1" لطلب قائمة أسعار الجملة بالجنيه',
    visualHeadline: 'DIRECT FROM ROASTERY • 48H FRESH',
    visualStyle: 'Roastery Dark Glass • Gold Crema Accent',
  },
  {
    title: 'Free 500g Cupping & Sample Box for Registered Cafés',
    caption:
      'جرّب بنفسك قبل أي التزام! بنبعتلك عينة 500 جم مجانية من توليفة النيل للإسبريسو أو الإثيوبي المختص عشان تقيّم الطعم على ماكينتك.\n\nBook a complimentary Greater Cairo sample drop via WhatsApp.',
    hashtags: ['#CafeOwnersEG', '#NileRoastCoffee', '#FreeSample', '#MaadiCafes', '#Barista'],
    ctaText: 'Reply "2" on WhatsApp with your café location',
    visualHeadline: 'FREE 500G CAFÉ TASTING PACK',
    visualStyle: 'Sample Box Showcase • Obsidian Card',
  },
];

const NILE_ROAST_VIDEO_VARIANTS: AiVariantTemplate[] = [
  {
    title: 'Inside Our Cairo Roastery: How We Lock Flavor Consistency',
    caption:
      'ليه كافيهات كتير بتعاني من تغيّر طعم القهوة كل أسبوع؟ شوف ازاي بنثبت منحنى التحميص بالثانية في محمصة النيل عشان عميلك ياخد نفس الطعم كل يوم.\n\nConsistent wholesale beans engineered for high-volume cafés.',
    hashtags: ['#NileRoastEG', '#CoffeeRoasting', '#BaristaEgypt', '#SpecialtyCoffee', '#Reels'],
    ctaText: 'ابعت "1" على واتساب لباقات التوريد الأسبوعي',
    visualHeadline: 'LOCKED ROAST CURVE • EVERY SINGLE BATCH',
    visualStyle: '9:16 Roastery Behind-the-Scenes Reel',
    videoScenes: [
      '0-3s Hook: Golden roasted beans pouring out of drum into cooling tray',
      '3-9s Precision: Digital probe tracking exact temperature & first-crack curve',
      '9-15s Cup Test: Barista pulls balanced double espresso with thick hazelnut crema',
      '15-20s CTA: "Request your free 500g café sample pack on WhatsApp"',
    ],
  },
];

/** For any brand the demo has no written copy for: built only from what the owner entered. */
function genericVariants(project: Project, mediaType: MediaType): AiVariantTemplate[] {
  const { name, nameAr } = project;
  const tag = `#${name.replace(/[^\p{L}\p{N}]+/gu, '')}`;
  const base = { hashtags: [tag, '#مصر', '#Egypt'], ctaText: 'ابعتلنا على واتساب لمعرفة التفاصيل' };
  if (mediaType === 'short_video') {
    return [
      {
        ...base,
        title: `${name}: a look behind the scenes`,
        caption: `شوف بنشتغل إزاي في ${nameAr} من أول خطوة لحد ما الطلب يوصلك. {{price}}\n\nA quick look at how ${name} works.`,
        visualHeadline: `BEHIND THE SCENES AT ${name.toUpperCase()}`,
        visualStyle: '9:16 Behind-the-scenes Reel',
        videoScenes: ['0-3s Hook: close-up of the work in progress', '3-12s Process: three quick steps', `12-18s CTA: message ${name} on WhatsApp`],
      },
      {
        ...base,
        title: `${name}: the question customers ask most`,
        caption: `أكتر سؤال بيوصلنا في ${nameAr}، وإجابته في 20 ثانية. {{price}}\n\nThe question we hear most, answered in 20 seconds.`,
        visualHeadline: 'YOUR QUESTION, ANSWERED',
        visualStyle: '9:16 Question-and-answer Reel',
        videoScenes: ['0-3s Hook: the question on screen', '3-14s Answer: shown, not told', `14-20s CTA: message ${name} on WhatsApp`],
      },
    ];
  }
  return [
    {
      ...base,
      title: `Meet ${name}`,
      caption: `أهلاً بيك في ${nameAr}! {{price}}\n\nEverything you need to know about ${name}, one message away.`,
      visualHeadline: name.toUpperCase(),
      visualStyle: 'Brand introduction card',
    },
    {
      ...base,
      title: `Why customers come back to ${name}`,
      caption: `ليه عملاء ${nameAr} بيرجعوا تاني؟ خدمة واضحة وسعر معلن. {{price}}\n\nClear service and a public price.`,
      visualHeadline: 'CLEAR SERVICE • PUBLIC PRICE',
      visualStyle: 'Reasons list card',
    },
    {
      ...base,
      title: `Ask ${name} anything on WhatsApp`,
      caption: `عندك سؤال؟ فريق ${nameAr} بيرد عليك على واتساب. {{price}}\n\nMessage us any time.`,
      visualHeadline: 'WE ANSWER ON WHATSAPP',
      visualStyle: 'Chat bubble card',
    },
  ];
}

/** Ready-to-post variants for a project, with its public price filled in. */
export function getVariants(project: Project, mediaType: MediaType): AiVariantTemplate[] {
  const isVideo = mediaType === 'short_video';
  const bank =
    project.slug === 'pocket-pager'
      ? isVideo ? POCKET_PAGER_VIDEO_VARIANTS : POCKET_PAGER_IMAGE_VARIANTS
      : project.slug === 'nile-roast'
        ? isVideo ? NILE_ROAST_VIDEO_VARIANTS : NILE_ROAST_IMAGE_VARIANTS
        : genericVariants(project, mediaType);
  const price = project.publicPriceSummary?.trim() ?? '';
  return bank.map((variant) => {
    const filled = { ...variant, caption: variant.caption.replace(/ ?\{\{price\}\}/g, (token) => (price ? token.replace('{{price}}', price) : '')).trim() };
    // Every word on screen is Arabic (owner, 2026-12-08).
    return arabizePost({ ...filled, mediaType, videoScenes: filled.videoScenes }, project);
  });
}
