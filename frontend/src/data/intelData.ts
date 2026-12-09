import type {
  CompetitorProfile,
  ContentPost,
  DailyAnalyticsSnapshot,
  NewCompetitorInput,
  Project,
  WeeklyReport,
  WhatsAppLead,
} from '../types/domain';
import { addDays, getTodayIsoDate, toCairoDate } from './dates';

export type { CompetitorProfile, CompetitorViralVideo } from '../types/domain';

export interface HookPatternInsight {
  id: string;
  projectId: string;
  pattern: string;
  patternAr: string;
  multiplier: number;
  avgViews: number;
  retention3sPct: number;
  sampleCount: number;
  status: 'auto_applied' | 'testing' | 'retired';
  aiActionNote: string;
  aiActionNoteAr: string;
}

export interface CommentSimulationResult {
  inboundComment: string;
  detectedIntent: string;
  detectedIntentAr: string;
  publicCommentReply: string;
  autoDmReply: string;
  whatsappLink: string;
  /** False only when the project has no public price saved. */
  includesPublicPrice: boolean;
  isPriceInquiry: boolean;
  lawComplianceLabel: string;
  lawComplianceLabelAr: string;
}

export interface WeeklyDigestReport {
  projectId: string;
  projectName: string;
  projectNameAr: string;
  targetPhone: string;
  scheduleLabel: string;
  scheduleLabelAr: string;
  views7d: number;
  spend7dEgp: number;
  leads7d: number;
  closedDeals7d: number;
  bestPostTitle: string;
  bestPostViews: number;
  winningHook: string;
  competitorSummary: string;
  competitorSummaryAr: string;
  textMessageEn: string;
  textMessageAr: string;
  voiceScriptEn: string;
  voiceScriptAr: string;
  voiceDurationSec: number;
}

export interface EgyptSeasonEvent {
  id: string;
  title: string;
  titleAr: string;
  timingLabel: string;
  timingLabelAr: string;
  daysUntil: number;
  expectedLiftLabel: string;
  expectedLiftLabelAr: string;
  aiPreGenStatus: 'pre_generated' | 'scheduled_7d' | 'monitoring';
  autoThemeAngle: string;
  autoThemeAngleAr: string;
  recommendedFormat: 'short_video' | 'image';
  targetAudience: string;
  targetAudienceAr: string;
}

export const DEFAULT_BRAND_VOICE_BY_SLUG: Record<string, string> = {
  'pocket-pager':
    'مصري كاجوال محترف لأصحاب الكافيهات والمطاعم. اذكر السعر علناً دائماً في الكومنتات التزاماً بقانون حماية المستهلك المصري. حوّل أي طلب لأكثر من 3 فروع للتدخل البشري فوراً.',
  'nile-roast':
    'نبرة راقية ودودة للباريستا وملاك الكافيهات المختصة في مصر. اذكر أسعار الكيلو علناً في الكومنتات دائماً مع إبراز تاريخ التحميص الأسبوعي الطازج في القاهرة.',
};

export const INITIAL_COMPETITORS: CompetitorProfile[] = [
  {
    id: 'comp-pp-buzzertech',
    projectId: 'proj-pocket-pager',
    name: 'BuzzerTech Egypt',
    nameAr: 'بازر تك مصر (أجهزة بيجر بلاستيك)',
    category: 'Traditional Hardware Buzzer Vendor',
    categoryAr: 'مورد أجهزة البيجر البلاستيك التقليدية',
    platform: 'facebook',
    handleOrUrl: 'facebook.com/buzzertech.egypt',
    whatTheyHave: [
      'Physical vibrating coaster discs familiar to large food-court chains',
      'Works without guest mobile data inside basement malls',
      'Established wholesale showroom in Downtown Cairo',
    ],
    whatTheyHaveAr: [
      'أقراص بيجر بلاستيك مهتزة مألوفة في الفود كورت الكبير',
      'تعمل بدون إنترنت على موبايل العميل داخل المولات المغلقة',
      'تواجد تقليدي قديم كمورد هاردوير في وسط البلد والقاهرة',
    ],
    whatWeHave: [
      'Zero hardware cost (starts 1,200 EGP/mo vs 25,000+ EGP upfront kit)',
      'No broken discs, dead batteries, or stolen buzzers draining monthly cash',
      '5-minute activation on any counter tablet with built-in WhatsApp repeat-visit tracking',
    ],
    whatWeHaveAr: [
      'صفر تكلفة أجهزة (يبدأ من 1,200 ج.م شهرياً مقابل +25,000 ج.م للأجهزة البلاستيك)',
      'لا توجد أقراص مكسورة أو بطاريات ميتة أو أجهزة ضائعة تستنزف الكاش شهرياً',
      'تشغيل كامل في 5 دقائق من أي تابلت مع تجميع بيانات العملاء للتكرار والواتساب',
    ],
    topViralVideo: {
      title: 'Unboxing 20-Disc Restaurant Buzzer Kit at Nasr City Shawarma Rush',
      titleAr: 'فتح كرتونة 20 جهاز بيجر بلاستيك وسط زحمة مطعم شاورما بمدينة نصر',
      platform: 'tiktok',
      views: 148500,
      whyItWentViral:
        'Opened in the first 2 seconds with loud counter chaos and crisp audio of buzzers lighting up during peak dinner traffic.',
      whyItWentViralAr:
        'بدأ في أول ثانيتين بلقطة حقيقية لزحمة الكاشير مع صوت وإضاءة الأجهزة وسط ذروة العشاء مما جذب أصحاب المطاعم.',
    },
    aiUpgradeRecommendations: [
      {
        area: 'product',
        title: 'Add Offline SMS Fallback Mode',
        titleAr: 'إضافة وضع التنبيه برسالة SMS عند ضعف الشبكة',
        detail:
          'Offer optional SMS backup for basement mall branches so hardware vendors lose their only technical objection.',
        detailAr:
          'توفير تنبيه SMS احتياطي لفروع المولات ذات الشبكة الضعيفة لسحب آخر ميزة تقنية يعتمد عليها بائعو الهاردوير.',
      },
      {
        area: 'product',
        title: 'Custom Tactile Chime + Haptic Pulse',
        titleAr: 'نغمة تنبيه مخصصة مع اهتزاز مميز للموبايل',
        detail:
          'Let café owners pick a signature audio chime + strong vibration pattern so phone alerts feel unmistakably instant.',
        detailAr:
          'تمكين الكافيه من اختيار نغمة واهتزاز مميز يضمن انتباه العميل فوراً مثل البيجر المادي.',
      },
      {
        area: 'content',
        title: '15-Sec "25,000 EGP Broken Buzzer" Cost Breakdown Reel',
        titleAr: 'فيديو 15 ثانية: كم تخسر سنوياً في صيانة وضياع أجهزة البيجر؟',
        detail:
          'Show a cracked plastic buzzer pile in the first 2.5 seconds then reveal Pocket Pager live on an acrylic QR stand.',
        detailAr:
          'إظهار أجهزة بيجر مكسورة في أول 2.5 ثانية ثم التحول السريع لاستاند QR شيك من Pocket Pager.',
      },
    ],
    analyzedAt: '2026-12-01T18:30:00Z',
  },
  {
    id: 'comp-pp-menutap',
    projectId: 'proj-pocket-pager',
    name: 'MenuTap QR Egypt',
    nameAr: 'منيو تاب QR (تطبيقات المنيو الرقمي)',
    category: 'Generic QR Digital Menu App',
    categoryAr: 'تطبيق منيو QR رقمي عام',
    platform: 'instagram',
    handleOrUrl: '@menutap.eg',
    whatTheyHave: [
      'Aesthetic digital photo menus with Arabic/English item modifiers',
      'Branded acrylic table stands popular in Maadi & Zamalek cafés',
      'Simple link-in-bio sharing for Instagram café pages',
    ],
    whatTheyHaveAr: [
      'منيو إلكتروني بصور جذابة باللغتين العربية والإنجليزية',
      'استاندات أكريليك بتصميم شيك منتشرة في كافيهات المعادي والزمالك',
      'سهولة مشاركة رابط المنيو في بايو إنستجرام الكافيهات',
    ],
    whatWeHave: [
      'Real-time order-ready paging (<500ms alert) — generic QR menus cannot notify guests',
      'Eliminates waiters shouting order numbers across quiet specialty cafés',
      'Direct POS-agnostic workflow (works alongside Foodics, Odoo, or paper tickets)',
    ],
    whatWeHaveAr: [
      'تنبيه لحظي لجاهزية الأوردر (<500 مللي ثانية) وهو ما تعجز عنه تطبيقات المنيو العادية',
      'ينهي تماماً النداء بصوت عالي على أرقام الأوردرات داخل الكافيهات الهادئة',
      'يعمل بجانب أي كاشير (Foodics أو Odoo أو بونات ورقية) بدون تغيير النظام',
    ],
    topViralVideo: {
      title: 'Minimalist Acrylic QR Stand + Iced Latte Pour in Zamalek',
      titleAr: 'استاند QR أكريليك أنيق بجانب تحضير آيس لاتيه في الزمالك',
      platform: 'instagram',
      views: 94200,
      whyItWentViral:
        'High-craft hospitality aesthetics (marble counter, warm lighting) made café founders save the Reel for interior inspiration.',
      whyItWentViralAr:
        'التصوير الجمالي الهادئ لرخام الكاونتر والإضاءة الدافئة جعل أصحاب الكافيهات يحفظون الفيديو كمرجع لديكور المكان.',
    },
    aiUpgradeRecommendations: [
      {
        area: 'product',
        title: 'Embed Optional Mini-Menu Tab Inside Wait Screen',
        titleAr: 'إضافة زر منيو سريع داخل شاشة انتظار الأوردر',
        detail:
          'While the guest waits for their buzz alert, let them browse desserts/upsells so cafés only need one QR stand.',
        detailAr:
          'أثناء انتظار العميل لتنبيه الأوردر، اعرض له قائمة الحلويات والإضافات لزيادة متوسط الفاتورة من نفس كود الـ QR.',
      },
      {
        area: 'content',
        title: 'Side-by-Side: "QR Menu Only vs QR Menu + Instant Pager"',
        titleAr: 'مقارنة بصرية: كود QR للمنيو فقط مقابل QR منيو + تنبيه فوري',
        detail:
          'Film in a sunlit Zamalek café matching MenuTap aesthetics while highlighting calm, silent order pickup.',
        detailAr:
          'تصوير بنفس الفخامة البصرية في كافيه بالزمالك مع إبراز هدوء المكان واستلام الطلب فور اهتزاز الموبايل.',
      },
    ],
    analyzedAt: '2026-12-01T14:15:00Z',
  },
  {
    id: 'comp-pp-qline',
    projectId: 'proj-pocket-pager',
    name: 'QLine Screen Systems',
    nameAr: 'كيو لاين (شاشات أرقام الانتظار)',
    category: 'TV Queue Display & Thermal Tickets',
    categoryAr: 'شاشات أرقام وطابعات تذاكر ورقية',
    platform: 'tiktok',
    handleOrUrl: '@qline_eg',
    whatTheyHave: [
      'High-visibility wall TV display showing Ready vs Preparing numbers',
      'Automated thermal paper ticket numbering at high-volume bakeries',
      'One-time TV box setup for indoor takeaway lobbies',
    ],
    whatTheyHaveAr: [
      'شاشة تلفزيون حائطية واضحة تعرض الأرقام الجاهزة وقيد التحضير',
      'طباعة تذاكر ورقية مرقمة آلياً للمخابز والمطاعم المزدحمة',
      'إعداد مرة واحدة داخل صالات الانتظار المغلقة',
    ],
    whatWeHave: [
      'Guests wait freely anywhere (outdoor terrace, car, or nearby shops) instead of staring at a wall TV',
      'Zero thermal paper roll recurring expenses and zero TV mounting clutter',
      'Instant post-pickup Google Maps review prompt inside the guest web alert',
    ],
    whatWeHaveAr: [
      'العميل ينتظر بحرية في التراس أو السيارة بدلاً من التكدس أمام شاشة الحائط',
      'صفر تكلفة رولات ورق حراري أو أسلاك وشاشات تشوه ديكور الكافيه',
      'تحويل تلقائي لصفحة تقييم جوجل مابس بعد استلام الطلب لرفع تقييم الفرع',
    ],
    topViralVideo: {
      title: '120 Friday Night Orders Cleared on Wall Queue Screen (Time-Lapse)',
      titleAr: 'تايم لابس: تسليم 120 أوردر ليلة الجمعة عبر شاشة الأرقام',
      platform: 'tiktok',
      views: 76800,
      whyItWentViral:
        'Satisfying speed-ramp pacing with a live order counter overlay created strong watch-through completion.',
      whyItWentViralAr:
        'إيقاع سريع مشوق مع عداد أرقام حي على الشاشة رفع نسبة مشاهدة الفيديو للنهاية.',
    },
    aiUpgradeRecommendations: [
      {
        area: 'product',
        title: 'Optional "TV Mirror URL" for Large Takeaway Counters',
        titleAr: 'رابط عرض اختياري لشاشة الحائط للفروع الكبيرة',
        detail:
          'Give multi-counter restaurants a live web display URL synced with Pocket Pager so hybrid venues get both.',
        detailAr:
          'توفير رابط مباشر متزامن مع Pocket Pager يمكن فتحه على أي شاشة للفروع التي تفضل الجمع بين الشاشة والموبايل.',
      },
      {
        area: 'content',
        title: 'POV Reel: "Wait in Your Car While We Brew Your Order"',
        titleAr: 'فيديو POV: استنى طلبك في عربيتك أو في التراس وموبايلك هينبهك',
        detail:
          'Showcase Sahel & New Cairo drive-up/terrace comfort where wall TVs are completely invisible.',
        detailAr:
          'استعراض تجربة التجمع والساحل الشمالي حيث لا يرى العميل شاشات الحائط إطلاقاً.',
      },
    ],
    analyzedAt: '2026-11-30T21:00:00Z',
  },
  {
    id: 'comp-nr-roasthouse',
    projectId: 'proj-nile-roast',
    name: 'RoastHouse Cairo',
    nameAr: 'روست هاوس القاهرة',
    category: 'Imported Commercial Espresso Distributor',
    categoryAr: 'موزع بن إسبريسو تجاري مستورد',
    platform: 'instagram',
    handleOrUrl: '@roasthouse.cairo',
    whatTheyHave: [
      'Large warehouse stock of Italian commercial blends',
      'Long-term credit terms for legacy hotel chains',
      'Brand recognition among traditional coffee shops',
    ],
    whatTheyHaveAr: [
      'مخزون كبير من الخلطات الإيطالية التجارية المستوردة',
      'تسهيلات سداد طويلة للفنادق والمطاعم التقليدية',
      'اسم معروف لدى المقاهي الكلاسيكية القديمة',
    ],
    whatWeHave: [
      'Roasted fresh every Tuesday in Cairo (3–7 days post-roast vs 6-month shipped bags)',
      'Transparent EGP wholesale tiers immune to sudden import customs delays',
      'Free 500g tasting samples + barista dial-in recipe cards for every café client',
    ],
    whatWeHaveAr: [
      'تحميص طازج كل ثلاثاء في القاهرة (عمر التحميص أيام بدلاً من شهور شحن بحري)',
      'أسعار جملة مستقرة بالجنيه المصري بعيداً عن أزمات وتأخير الاستيراد',
      'عينة تذوق مجانية 500 جم مع وصفة معايرة الإسبريسو لباريستا الكافيه',
    ],
    topViralVideo: {
      title: '20-Ton Coffee Container Arrival Unloading in 6th of October',
      titleAr: 'تفريغ شحنة 20 طن بن مستورد في مخازن 6 أكتوبر',
      platform: 'facebook',
      views: 82400,
      whyItWentViral:
        'Big visual scale of pallets and sacks signaled supply reliability to café owners worried about bean shortages.',
      whyItWentViralAr:
        'مشهد الكميات الضخمة أعطى انطباعاً بالأمان واستمرارية التوريد لأصحاب الكافيهات القلقين من نقص البن.',
    },
    aiUpgradeRecommendations: [
      {
        area: 'content',
        title: 'Film Weekly Cairo Roastery Batch-Stamp Proof',
        titleAr: 'تصوير ختم تاريخ التحميص الأسبوعي الطازج من قلب المحمصة',
        detail:
          'Contrast 6-month stale imported bags vs golden tiger-stripe crema from 4-day-old Cairo roasted beans.',
        detailAr:
          'مقارنة بصرية بين كريمة الإسبريسو الطازج المحمص من 4 أيام مقابل البن المستورد المخزن لشهور.',
      },
      {
        area: 'product',
        title: 'Guaranteed 48-Hour Emergency Restock SLA',
        titleAr: 'ضمان توريد طارئ خلال 48 ساعة داخل القاهرة الكبرى',
        detail:
          'Promote local reliability so cafés never worry about running out on peak weekends.',
        detailAr:
          'إبراز ميزة التوريد المحلي السريع لطمأنة أصحاب الكافيهات في مواسم الذروة.',
      },
    ],
    analyzedAt: '2026-12-01T16:00:00Z',
  },
];

const HOOK_INTELLIGENCE_BY_SLUG: Record<string, Array<Omit<HookPatternInsight, 'projectId'>>> = {
  'pocket-pager': [
    {
      id: 'hook-pp-1',
      pattern: 'Show counter rush & frustrated customer in first 2.5s before revealing QR Pager',
      patternAr: 'إظهار زحمة الكاشير وشكوى العميل في أول 2.5 ثانية قبل ظهور الـ QR Pager',
      multiplier: 3.1,
      avgViews: 28400,
      retention3sPct: 78,
      sampleCount: 9,
      status: 'auto_applied',
      aiActionNote:
        'Auto-selected as default opening hook for all upcoming 7-Day Studio short videos.',
      aiActionNoteAr:
        'تم اعتماده تلقائياً كـ Hook افتراضي لجميع فيديوهات الـ 7 أيام القادمة بدون أي تدخل يدوي.',
    },
    {
      id: 'hook-pp-2',
      pattern: 'Bold EGP cost shock ("Stop paying 25,000 EGP for plastic buzzers")',
      patternAr: 'صدمة التكلفة بالجنيه ("بطّل تدفع 25,000 جنيه في أجهزة بيجر بتتكسر")',
      multiplier: 2.3,
      avgViews: 20900,
      retention3sPct: 69,
      sampleCount: 6,
      status: 'testing',
      aiActionNote:
        'Kept in 25% rotation for Facebook & LinkedIn café-owner retargeting creatives.',
      aiActionNoteAr:
        'يُستخدم بنسبة 25% في حملات إعادة الاستهداف لأصحاب الكافيهات على فيسبوك.',
    },
    {
      id: 'hook-pp-3',
      pattern: 'Guest POV silent phone vibration alert on sunny Zamalek terrace',
      patternAr: 'لقطة من عين العميل لاهتزاز الموبايل الهادئ في تراس كافيه بالزمالك',
      multiplier: 1.9,
      avgViews: 17300,
      retention3sPct: 64,
      sampleCount: 5,
      status: 'testing',
      aiActionNote: 'High save rate on Instagram Reels; paired automatically with Zamalek/Maadi audiences.',
      aiActionNoteAr: 'معدل حفظ مرتفع على إنستجرام ريلز؛ يتم توجيهه تلقائياً لجمهور الزمالك والمعادي.',
    },
    {
      id: 'hook-pp-4',
      pattern: 'Static feature checklist ("3 reasons your café needs QR notifications")',
      patternAr: 'قائمة مميزات ثابتة ("3 أسباب تخلي كافيهك يحتاج نظام تنبيهات")',
      multiplier: 0.9,
      avgViews: 8400,
      retention3sPct: 38,
      sampleCount: 4,
      status: 'retired',
      aiActionNote: 'Auto-retired by AI after 4 below-median runs; replaced by Counter Rush hook.',
      aiActionNoteAr: 'تم إيقافه تلقائياً بواسطة الذكاء الاصطناعي بعد 4 تجارب ضعيفة واستبداله بـ Hook زحمة الكاشير.',
    },
  ],
  'nile-roast': [
    {
      id: 'hook-nr-1',
      pattern: 'Macro espresso crema pour + Tuesday roast-date stamp in first 2s',
      patternAr: 'لقطة ماكرو لكريمة الإسبريسو مع ختم تاريخ تحميص التلات في أول ثانيتين',
      multiplier: 2.7,
      avgViews: 21400,
      retention3sPct: 75,
      sampleCount: 7,
      status: 'auto_applied',
      aiActionNote:
        'Auto-applied across all upcoming Nile Roast short videos in the 7-Day Studio.',
      aiActionNoteAr:
        'مُفعّل تلقائياً في كل الفيديوهات القصيرة القادمة لمحمصة النيل خلال الـ 7 أيام القادمة.',
    },
    {
      id: 'hook-nr-2',
      pattern: 'Barista speed recipe ("40 Cold Brews in 5 mins") with live timer overlay',
      patternAr: 'وصفة باريستا سريعة ("40 كوب كولد برو في 5 دقائق") مع عداد وقت حي',
      multiplier: 2.1,
      avgViews: 16200,
      retention3sPct: 68,
      sampleCount: 5,
      status: 'testing',
      aiActionNote: 'Driving highest Instagram Saves among head baristas and café managers.',
      aiActionNoteAr: 'يحقق أعلى معدل حفظ على إنستجرام بين الباريستا ومديري الكافيهات.',
    },
    {
      id: 'hook-nr-3',
      pattern: 'Wholesale sack photo with text-only price list',
      patternAr: 'صورة شوال بن ثابتة مع قائمة أسعار نصية فقط',
      multiplier: 0.85,
      avgViews: 7100,
      retention3sPct: 34,
      sampleCount: 4,
      status: 'retired',
      aiActionNote: 'Auto-retired; AI shifted static price drops to high-contrast roast visuals.',
      aiActionNoteAr: 'تم إيقافه تلقائياً واستبداله بفيديوهات التحميص والكريمة الحية.',
    },
  ],
};

/** Sample hook tests for the two seeded brands, best first. Empty for any other project. */
export function getHookInsights(project: Project): HookPatternInsight[] {
  return (HOOK_INTELLIGENCE_BY_SLUG[project.slug] ?? []).map((hook) => ({ ...hook, projectId: project.id }));
}

export const EGYPT_SEASON_CALENDAR: EgyptSeasonEvent[] = [
  {
    id: 'eg-matches',
    title: 'Al-Ahly / Zamalek & Champions League Match Nights',
    titleAr: 'ليالي مباريات الأهلي والزمالك وأبطال أفريقيا',
    timingLabel: 'Next Match Night · Thu 21:00 Cairo',
    timingLabelAr: 'المباراة القادمة · الخميس 9 مساءً بتوقيت القاهرة',
    daysUntil: 3,
    expectedLiftLabel: '+68% Café Peak Occupancy',
    expectedLiftLabelAr: '+68% إشغال وذروة طلبات الكافيهات',
    aiPreGenStatus: 'pre_generated',
    autoThemeAngle:
      'Zero-chaos half-time drink delivery: guests stay glued to the match screen while Pocket Pager buzzes silently.',
    autoThemeAngleAr:
      'توصيل مشروبات الاستراحة بدون فوضى: العميل متابع الماتش وموبايله ينبهه فور تجهيز الأوردر.',
    recommendedFormat: 'short_video',
    targetAudience: 'Sports cafés & lounges in Nasr City, Mohandessin, Maadi',
    targetAudienceAr: 'كافيهات المباريات في مدينة نصر والمهندسين والمعادي',
  },
  {
    id: 'eg-weekend-rush',
    title: 'Cairo Weekend Rush (Thu–Fri Nights)',
    titleAr: 'زحمة الويك إند في القاهرة (الخميس والجمعة)',
    timingLabel: 'Weekly Recurring · Auto-Prepped Every Fri',
    timingLabelAr: 'متكرر أسبوعياً · تجهيز تلقائي قبلها بـ 7 أيام',
    daysUntil: 4,
    expectedLiftLabel: '+45% Counter Queue Volume',
    expectedLiftLabelAr: '+45% ضغط طوابير الكاونتر',
    aiPreGenStatus: 'pre_generated',
    autoThemeAngle:
      'Before & After weekend queue Reel highlighting 40% faster table turnover in New Cairo & Sheikh Zayed.',
    autoThemeAngleAr:
      'فيديو قبل وبعد لطوابير الويك إند يوضح زيادة سرعة دوران الترابيزات 40% في التجمع وزايد.',
    recommendedFormat: 'short_video',
    targetAudience: 'High-footfall specialty cafés & dessert bars',
    targetAudienceAr: 'الكافيهات المختصة ومحلات الحلويات ذات الإقبال العالي',
  },
  {
    id: 'eg-ramadan',
    title: 'Ramadan Iftar & Suhoor Peak Season',
    titleAr: 'موسم إفطار وسحور رمضان',
    timingLabel: 'AI Auto-Builds Full Campaign 7 Days Prior',
    timingLabelAr: 'الذكاء الاصطناعي يجهّز الحملة كاملة قبلها بـ 7 أيام',
    daysUntil: 18,
    expectedLiftLabel: '+135% Simultaneous Order Spike',
    expectedLiftLabelAr: '+135% ذروة طلبات متزامنة وقت الإفطار والسحور',
    aiPreGenStatus: 'scheduled_7d',
    autoThemeAngle:
      'Eliminate the 15-minute post-Iftar dessert & coffee bottleneck with zero-hardware QR alerts & bulk coffee drops.',
    autoThemeAngleAr:
      'القضاء على تكدس طلبات القهوة والحلويات بعد الإفطار والسحور بتنظيم فوري عبر QR بدون أجهزة.',
    recommendedFormat: 'short_video',
    targetAudience: 'All Cairo, Alexandria & Delta cafés and Ramadan tents',
    targetAudienceAr: 'جميع كافيهات القاهرة والإسكندرية والدلتا والخيم الرمضانية',
  },
  {
    id: 'eg-eid',
    title: 'Eid Gatherings & Mall Food-Court Surge',
    titleAr: 'موسم العيد وتجمعات الكافيهات والمولات',
    timingLabel: 'AI Auto-Preps Creative Pack 7 Days Prior',
    timingLabelAr: 'تجهيز تلقائي لباقة بوستات وفيديوهات قبلها بـ 7 أيام',
    daysUntil: 46,
    expectedLiftLabel: '+90% Family & Youth Footfall',
    expectedLiftLabelAr: '+90% إقبال عائلي وشبابي طوال الأسبوع',
    aiPreGenStatus: 'scheduled_7d',
    autoThemeAngle:
      'Keep indoor lobbies calm during Eid family rushes—let guests shop nearby and return when their phone buzzes.',
    autoThemeAngleAr:
      'حافظ على هدوء فرعك في زحمة العيد — العميل يتسوق براحته ويرجع يستلم فور تنبيه موبايله.',
    recommendedFormat: 'image',
    targetAudience: 'Mall kiosks, specialty chains, and coastal cafés',
    targetAudienceAr: 'فروع المولات وسلاسل الكافيهات والكافيهات الساحلية',
  },
  {
    id: 'eg-sahel',
    title: 'Sahel & North Coast Summer Season',
    titleAr: 'موسم الساحل الشمالي والصيف',
    timingLabel: 'Summer Pre-Booking · Auto-Prepped 7 Days Prior',
    timingLabelAr: 'حجوزات الصيف · تجهيز تلقائي قبل الموسم بـ 7 أيام',
    daysUntil: 74,
    expectedLiftLabel: '+160% Outdoor & Beach-Bar Takeout',
    expectedLiftLabelAr: '+160% طلبات خارجية وكافيهات الشاطئ',
    aiPreGenStatus: 'monitoring',
    autoThemeAngle:
      'Wait by the pool or beach—zero hardware buzzers lost in the sand, instant mobile pickup notification.',
    autoThemeAngleAr:
      'استنى طلبك على البحر أو البول — وداعاً لضياع أجهزة البيجر في الرمل مع تنبيه فوري على الموبايل.',
    recommendedFormat: 'short_video',
    targetAudience: 'Pop-up beach bars, Marassi, Hacienda & New Alamein venues',
    targetAudienceAr: 'كافيهات مراسي وهاسيندا والعلمين الجديدة',
  },
];

const PLATFORM_NAMES: Record<CompetitorProfile['platform'], string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
};

/** Local-mode stand-in for the AI competitor audit. */
export function buildCustomCompetitor(input: NewCompetitorInput, project?: Project): CompetitorProfile {
  const cleanName = input.name.trim();
  const focus = input.notes?.trim();
  const brand = project?.name ?? 'our brand';
  const brandAr = project?.nameAr ?? 'علامتنا';
  const price = project?.publicPriceSummary?.trim();
  return {
    id: `comp-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    projectId: input.projectId,
    name: cleanName,
    nameAr: cleanName,
    category: focus || 'Local competitor',
    categoryAr: focus || 'منافس محلي',
    platform: input.platform,
    handleOrUrl: input.handleOrUrl.trim() || `@${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
    whatTheyHave: [
      `Active on ${PLATFORM_NAMES[input.platform]}, aimed at the same buyers`,
      ...(focus ? [`Main angle: ${focus}`] : []),
      'Regular Arabic captions with a direct inquiry call to action',
    ],
    whatTheyHaveAr: [
      `نشاط على ${PLATFORM_NAMES[input.platform]} لنفس الجمهور`,
      ...(focus ? [`الزاوية الأساسية: ${focus}`] : []),
      'محتوى عربي منتظم مع دعوة للتواصل المباشر',
    ],
    whatWeHave: [
      price ? `${brand} states its price publicly: ${price}` : `${brand} can publish a clear EGP price to stand out`,
      'WhatsApp questions answered at any hour, with a fast hand-off to a person',
    ],
    whatWeHaveAr: [
      price ? `${brandAr} بتعلن سعرها بوضوح: ${price}` : `${brandAr} تقدر تتميز بإعلان سعر واضح بالجنيه`,
      'رد على واتساب في أي وقت مع تحويل سريع لموظف',
    ],
    topViralVideo: {
      title: `${cleanName}: peak-hour demo and customer reaction`,
      titleAr: `${cleanName}: استعراض تجربة التشغيل وقت الذروة ورد فعل العملاء`,
      platform: input.platform,
      views: 64200,
      whyItWentViral:
        'Fast real-venue footage in the first 3 seconds showing tangible speed improvement during rush hour.',
      whyItWentViralAr:
        'تصوير حقيقي سريع من داخل المكان في أول 3 ثواني يظهر فرق السرعة بوضوح وقت الذروة.',
    },
    aiUpgradeRecommendations: [
      {
        area: 'content',
        title: `Counter-Comparison Reel vs ${cleanName}`,
        titleAr: `فيديو مقارنة عملية تتفوق على زاوية ${cleanName}`,
        detail:
          'Publish a 20-second split-screen Reel that puts the public EGP price next to what the customer gets.',
        detailAr:
          'نشر ريل 20 ثانية بشاشة مقسومة يوضح السعر المعلن بالجنيه وإيه اللي العميل بياخده.',
      },
      {
        area: 'product',
        title: 'Highlight Instant Onboarding & Egypt Consumer-Law Transparency',
        titleAr: 'إبراز التشغيل الفوري والشفافية الكاملة في الأسعار بالجنيه',
        detail:
          'Lead every ad and comment reply with the exact EGP price and one WhatsApp link to capture high-intent buyers faster.',
        detailAr:
          'عرض السعر الواضح بالجنيه في كل كومنت مع رابط واتساب مباشر لاقتناص العملاء الجادين أسرع.',
      },
    ],
    analyzedAt: new Date().toISOString(),
  };
}

const PRICE_INQUIRY =
  /سعر|أسعار|اسعار|بكام|بكم|كام|تكلفة|باقة|باقات|اشتراك|تفاصيل|price|pricing|cost|how much|package|plan|details|egp/i;
const BRANCH_INQUIRY = /branch|فروع|فرع|سلسلة/i;
const TRIAL_INQUIRY = /demo|trial|sample|تجربة|نجرب|أجرب|اجرب|عينة/i;

export function simulateEgyptCommentResponder(
  rawComment: string,
  project: Project,
): CommentSimulationResult {
  const comment = rawComment.trim() || 'السعر كام يا فندم؟';
  const isArabic = /[\u0600-\u06FF]/.test(comment);
  const { name, nameAr } = project;
  // The project's own public price is the only price source. Never borrow another brand's.
  const price = project.publicPriceSummary?.trim() ?? '';
  const asksBranches = BRANCH_INQUIRY.test(comment);
  const asksTrial = TRIAL_INQUIRY.test(comment);
  const isPriceInquiry = PRICE_INQUIRY.test(comment) || asksBranches || asksTrial;
  const includesPublicPrice = isPriceInquiry && price.length > 0;

  const whatsappLink = `https://wa.me/${project.whatsappNumber.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
    isArabic
      ? `أهلاً ${nameAr}، شفت ردكم على تعليقي ومحتاج تفاصيل أكتر`
      : `Hi ${name}, I saw your reply to my comment and would like more details`,
  )}`;

  const [detectedIntent, detectedIntentAr] = asksBranches
    ? ['Multi-branch pricing', 'استفسار أسعار لأكتر من فرع']
    : asksTrial
      ? ['Trial request and price', 'طلب تجربة وسعر']
      : isPriceInquiry
        ? ['Price question', 'استفسار عن السعر']
        : ['General comment', 'تعليق عام'];

  let publicCommentReply: string;
  let autoDmReply: string;
  if (!isPriceInquiry) {
    publicCommentReply = isArabic
      ? `شكراً لتعليقك! فريق ${nameAr} تحت أمرك لو محتاج أي تفاصيل.`
      : `Thank you for your comment! The ${name} team is here if you need any details.`;
    autoDmReply = isArabic
      ? `أهلاً بيك في ${nameAr}! لو حابب تسأل عن أي حاجة كلمنا على واتساب:\n${whatsappLink}`
      : `Thanks for commenting on ${name}! If you have a question, message us on WhatsApp:\n${whatsappLink}`;
  } else if (isArabic) {
    const branches = asksBranches ? ' ولأكتر من فرع فريقنا بيجهزلك عرض مخصوص.' : '';
    publicCommentReply = price
      ? `أهلاً بحضرتك! ${price.replace(/[.،\s]+$/, '')}.${branches} وبعتنالك رابط واتساب على الخاص.`
      : `أهلاً بحضرتك!${branches} بعتنالك رابط واتساب على الخاص وهنرد عليك بالسعر فوراً.`;
    autoDmReply = `أهلاً بيك في ${nameAr}!${price ? ` زي ما وضحنا في التعليق: ${price}` : ''}\nكلمنا مباشرة على واتساب:\n${whatsappLink}`;
  } else {
    const branches = asksBranches ? ' For several branches our team will prepare a dedicated quote.' : '';
    publicCommentReply = price
      ? `Hello! ${name} pricing: ${price.replace(/[.،\s]+$/, '')}.${branches} We also sent you our WhatsApp link by DM.`
      : `Hello!${branches} We sent you our WhatsApp link by DM and will reply with the price right away.`;
    autoDmReply = `Thanks for commenting on ${name}!${price ? ` As shared in the comments: ${price}` : ''}\nMessage us directly on WhatsApp:\n${whatsappLink}`;
  }

  return {
    inboundComment: comment,
    detectedIntent,
    detectedIntentAr,
    publicCommentReply,
    autoDmReply,
    whatsappLink,
    includesPublicPrice,
    isPriceInquiry,
    lawComplianceLabel: includesPublicPrice
      ? 'Public EGP price disclosed (Law 181/2018)'
      : isPriceInquiry
        ? 'Add a public price in the project settings'
        : 'No price requested',
    lawComplianceLabelAr: includesPublicPrice
      ? 'السعر مُعلن بالجنيه (قانون 181/2018)'
      : isPriceInquiry
        ? 'أضف السعر المعلن في إعدادات المشروع'
        : 'التعليق مفيهوش سؤال عن السعر',
  };
}

export interface WeeklyDigestInput {
  project: Project;
  snapshots: DailyAnalyticsSnapshot[];
  posts: ContentPost[];
  leads: WhatsAppLead[];
  competitors: CompetitorProfile[];
  /** Last day of the 7-day window. Defaults to today in Cairo. */
  weekEnd?: string;
}

/** Seven-day digest counted from real rows only. */
export function buildWeeklyDigestReport(params: WeeklyDigestInput): WeeklyDigestReport {
  const { project, snapshots, posts, leads, competitors } = params;
  const weekEnd = params.weekEnd ?? getTodayIsoDate();
  const weekStart = addDays(weekEnd, -6);
  const inWeek = (date: string) => date >= weekStart && date <= weekEnd;

  const weekSnapshots = snapshots.filter((s) => s.projectId === project.id && inWeek(s.snapshotDate));
  const views7d = weekSnapshots.reduce((sum, s) => sum + s.views, 0);
  const spend7dEgp = Math.round(weekSnapshots.reduce((sum, s) => sum + s.spendEgp, 0));

  const weekLeads = leads.filter((l) => l.projectId === project.id && inWeek(toCairoDate(l.createdAt)));
  const leads7d = weekLeads.length;
  const closedDeals7d = weekLeads.filter((l) => l.status === 'won' || l.dealReady).length;

  const bestPost = posts
    .filter((p) => p.projectId === project.id && p.status === 'published' && inWeek(toCairoDate(p.publishedAt ?? p.scheduledFor)))
    .sort((a, b) => b.views - a.views)[0];
  const bestPostTitle = bestPost?.title ?? '';
  const bestPostViews = bestPost?.views ?? 0;

  const topHook = getHookInsights(project)[0];
  const winningHook = project.autoLearnedBestHook?.trim() || topHook?.pattern || '';

  const topComp = competitors
    .filter((c) => c.projectId === project.id)
    .sort((a, b) => b.topViralVideo.views - a.topViralVideo.views)[0];
  const competitorSummary = topComp
    ? `${topComp.name} reached ${topComp.topViralVideo.views.toLocaleString('en-US')} views with "${topComp.topViralVideo.title}".`
    : 'No competitors are being tracked yet.';
  const competitorSummaryAr = topComp
    ? `${topComp.nameAr} وصل لـ ${topComp.topViralVideo.views.toLocaleString('ar-EG-u-nu-latn')} مشاهدة بفيديو "${topComp.topViralVideo.titleAr}".`
    : 'مفيش منافسين متابَعين لسه.';

  const targetPhone = project.weeklyDigestPhone || project.dealAlertPhone || project.whatsappNumber;

  const en = (n: number) => n.toLocaleString('en-US');
  const ar = (n: number) => n.toLocaleString('ar-EG-u-nu-latn');

  const textMessageEn = [
    `${project.name}: weekly report (${weekStart} to ${weekEnd})`,
    `Views: ${en(views7d)}`,
    `Ad spend: ${en(spend7dEgp)} EGP`,
    `WhatsApp leads: ${en(leads7d)} (deals: ${en(closedDeals7d)})`,
    bestPost ? `Best post: "${bestPostTitle}" (${en(bestPostViews)} views)` : 'No posts were published this week.',
    ...(winningHook ? [`Best opening so far: ${winningHook}`] : []),
    `Competitors: ${competitorSummary}`,
  ].join('\n');

  const textMessageAr = [
    `${project.nameAr}: التقرير الأسبوعي (${weekStart} إلى ${weekEnd})`,
    `المشاهدات: ${ar(views7d)}`,
    `إنفاق الإعلانات: ${ar(spend7dEgp)} ج.م`,
    `عملاء واتساب: ${ar(leads7d)} (صفقات: ${ar(closedDeals7d)})`,
    bestPost ? `أفضل منشور: "${bestPostTitle}" (${ar(bestPostViews)} مشاهدة)` : 'مفيش منشورات اتنشرت الأسبوع ده.',
    ...(winningHook ? [`أقوى افتتاحية لحد دلوقتي: ${winningHook}`] : []),
    `المنافسين: ${competitorSummaryAr}`,
  ].join('\n');

  const voiceScriptEn = `Good evening. This is the weekly report for ${project.name}. In the last seven days you reached ${en(views7d)} views, spent ${en(spend7dEgp)} Egyptian pounds on ads, and received ${leads7d} WhatsApp leads with ${closedDeals7d} deals. ${
    bestPost ? `Your best post was ${bestPostTitle}, with ${en(bestPostViews)} views. ` : ''
  }${competitorSummary}`;

  const voiceScriptAr = `مساء الخير. ده التقرير الأسبوعي لـ ${project.nameAr}. في آخر سبع أيام وصلنا لـ ${views7d} مشاهدة، وصرفنا ${spend7dEgp} جنيه على الإعلانات، وجالنا ${leads7d} عميل على واتساب منهم ${closedDeals7d} صفقة. ${
    bestPost ? `أفضل منشور كان ${bestPostTitle} بعدد ${bestPostViews} مشاهدة. ` : ''
  }${competitorSummaryAr}`;

  return {
    projectId: project.id,
    projectName: project.name,
    projectNameAr: project.nameAr,
    targetPhone,
    scheduleLabel: 'Fridays at 21:00 Cairo',
    scheduleLabelAr: 'الجمعة 21:00 بتوقيت القاهرة',
    views7d,
    spend7dEgp,
    leads7d,
    closedDeals7d,
    bestPostTitle,
    bestPostViews,
    winningHook,
    competitorSummary,
    competitorSummaryAr,
    textMessageEn,
    textMessageAr,
    voiceScriptEn,
    voiceScriptAr,
    // About 2.3 spoken words per second.
    voiceDurationSec: Math.round(voiceScriptAr.split(/\s+/).length / 2.3),
  };
}

export type WeeklyReportContent = Omit<WeeklyReport, 'id' | 'sentToPhone' | 'sentAt' | 'createdAt'>;

/** The digest in the shape stored in `weekly_reports`. */
export function buildWeeklyReport(params: WeeklyDigestInput): WeeklyReportContent {
  const weekEnd = params.weekEnd ?? getTodayIsoDate();
  const digest = buildWeeklyDigestReport({ ...params, weekEnd });
  return {
    projectId: params.project.id,
    weekStart: addDays(weekEnd, -6),
    weekEnd,
    summaryEn: digest.textMessageEn,
    summaryAr: digest.textMessageAr,
    voiceScriptAr: digest.voiceScriptAr,
    topVideoTitle: digest.bestPostTitle,
    autoLearnedHook: digest.winningHook,
    competitorSummary: digest.competitorSummary,
    totalViews: digest.views7d,
    totalLeads: digest.leads7d,
    totalSpendEgp: digest.spend7dEgp,
  };
}
