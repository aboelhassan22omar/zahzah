import type {
  AppNotification,
  AutomationWorkflow,
  ContentPost,
  DailyAnalyticsSnapshot,
  DemoStoreState,
  OwnerProfile,
  PaidAdCampaign,
  Platform,
  Project,
  WeeklyReport,
  WhatsAppLead,
  WorkflowRun,
} from '../types/domain';
import { addDays, cairoTimeToIso, getTodayIsoDate, toCairoDate } from './dates';
import { mergePlan, planMediaBuys, spentThisMonth } from '../views/ads/mediaBuyer';
import { arabizeCampaign, arabizeLead, arabizePost, arInline, arText } from './arabicDemo';
import { buildWeeklyReport, INITIAL_COMPETITORS } from './intelData';

export { addDays, formatIsoDate, getTodayIsoDate } from './dates';

/** Counts distinct upcoming scheduled/draft dates starting from todayIso for a project */
export function computeRollingBufferDays(
  posts: ContentPost[],
  projectId: string,
  todayIso: string = getTodayIsoDate(),
): number {
  const dates = new Set<string>();
  for (const post of posts) {
    if (post.projectId !== projectId) continue;
    if (post.status === 'published') continue;
    const datePart = toCairoDate(post.scheduledFor);
    if (datePart >= todayIso) {
      dates.add(datePart);
    }
  }
  return dates.size;
}

/** Deterministic pseudo-random generator [0, 1) from string seed */
function seededRandom(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const PLATFORMS: Platform[] = ['facebook', 'instagram', 'tiktok'];

const PLATFORM_WEIGHTS: Record<Platform, { views: number; reach: number; followers: number; spend: number }> = {
  facebook: { views: 0.9, reach: 0.95, followers: 1.15, spend: 1.25 },
  instagram: { views: 1.05, reach: 1.0, followers: 1.0, spend: 1.0 },
  tiktok: { views: 1.55, reach: 1.35, followers: 0.85, spend: 0.55 },
};

export function generateBaselineSnapshotsForProject(
  projectId: string,
  cadence: 2 | 3,
  endDateIso: string,
  scaleMultiplier = 1,
): DailyAnalyticsSnapshot[] {
  const snapshots: DailyAnalyticsSnapshot[] = [];
  const cadenceFactor = cadence === 3 ? 1.18 : 0.92;

  for (const platform of PLATFORMS) {
    const pw = PLATFORM_WEIGHTS[platform];
    let runningFollowers = Math.round(
      (2400 + seededRandom(`${projectId}-${platform}-base`) * 1800) * scaleMultiplier * pw.followers,
    );

    // 45 days: dayOffset 0 is 44 days ago, dayOffset 44 is endDateIso
    for (let dayOffset = 0; dayOffset < 45; dayOffset += 1) {
      const snapshotDate = addDays(endDateIso, dayOffset - 44);
      const noise = 0.84 + seededRandom(`${projectId}-${platform}-${dayOffset}`) * 0.34;
      // Upward growth curve across the 45-day window so Period A beats Period B cleanly
      const growthTrend = 0.78 + (dayOffset / 44) * 0.52;
      const weekendBoost = dayOffset % 7 === 4 || dayOffset % 7 === 5 ? 1.14 : 1.0;

      const views = Math.round(
        2800 * scaleMultiplier * pw.views * cadenceFactor * growthTrend * weekendBoost * noise,
      );
      const reach = Math.round(views * (0.64 + seededRandom(`${projectId}-r-${dayOffset}`) * 0.12));
      const followersDelta = Math.max(
        4,
        Math.round((views / 210) * (0.85 + seededRandom(`${projectId}-f-${dayOffset}`) * 0.35)),
      );
      runningFollowers += followersDelta;
      const engagement = Math.round(views * (0.048 + seededRandom(`${projectId}-e-${dayOffset}`) * 0.025));
      const clicks = Math.round(reach * (0.029 + seededRandom(`${projectId}-c-${dayOffset}`) * 0.015));
      const whatsappClicks = Math.max(
        1,
        Math.round(clicks * (0.28 + seededRandom(`${projectId}-w-${dayOffset}`) * 0.14)),
      );
      const spendEgp = Number(
        (145 * scaleMultiplier * pw.spend * (0.9 + (dayOffset / 44) * 0.25) * noise).toFixed(2),
      );

      snapshots.push({
        id: `snap-${projectId}-${platform}-${dayOffset}`,
        projectId,
        platform,
        snapshotDate,
        views,
        reach,
        followers: runningFollowers,
        followersDelta,
        engagement,
        clicks,
        whatsappClicks,
        spendEgp,
      });
    }
  }

  return snapshots;
}

interface ScheduledTemplate {
  dayOffset: number;
  hour: number;
  platform: Platform;
  mediaType: 'image' | 'short_video';
  title: string;
  caption: string;
  hashtags: string[];
  ctaText: string;
  approvalStatus: 'approved' | 'pending_review';
  visualHeadline: string;
  visualStyle: string;
  videoDurationSec?: number;
  videoScenes?: string[];
  revisionNote?: string;
}

function buildPocketPagerRollingTemplates(): ScheduledTemplate[] {
  return [
    // Day 0 (Today) — 2 images + 1 short video
    {
      dayOffset: 0,
      hour: 11,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Stop Paying 25,000 EGP for Plastic Buzzers',
      caption:
        'أجهزة البيجر البلاستيك بتتكسر وبطاريتها بتفصل في عز الزحمة. مع Pocket Pager العميل بيعمل Scan للـ QR من موبايله ويجيله تنبيه أول ما الأوردر يجهز — بدون أي أجهزة!\n\nPlastic coasters break and vanish every month. Turn every guest phone into an instant pager from 1,200 EGP/mo.',
      hashtags: ['#PocketPagerEG', '#كافيهات_مصر', '#إدارة_المطاعم', '#QRPager', '#CairoCafes'],
      ctaText: 'ابعت "1" على واتساب لمعرفة الباقات بالجنيه',
      approvalStatus: 'approved',
      visualHeadline: '0 EGP HARDWARE • 100% ON GUEST PHONE',
      visualStyle: 'Obsidian Glass • Metric Split Card',
    },
    {
      dayOffset: 0,
      hour: 15,
      platform: 'instagram',
      mediaType: 'image',
      title: '5-Minute Café Setup — Zero POS Replacement',
      caption:
        'مش محتاج تغيّر الكاشير ولا تنزل تطبيقات! تقدر تشغّل Pocket Pager في كافيهك في 5 دقايق من أي تابلت أو موبايل على الكاونتر.\n\nKeep your existing POS. Print one counter QR stand and eliminate shouting order numbers forever.',
      hashtags: ['#مشاريع_الكافيهات', '#PocketPager', '#MaadiCafes', '#Zamalek', '#CafeTechEG'],
      ctaText: 'Reply "2" on WhatsApp for a 3-min live demo',
      approvalStatus: 'approved',
      visualHeadline: 'LIVE IN 5 MINS • ZERO POS CHANGES',
      visualStyle: 'Cobalt Glow • 3-Step Counter Flow',
    },
    {
      dayOffset: 0,
      hour: 20,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'POV: Friday Night Rush in Zamalek (With vs Without Pocket Pager)',
      caption:
        'الفرق بين كاونتر زحمة والويتر بيزعّق على رقم الأوردر، وبين كافيه هادي العميل بيستلم قهوته أول ما موبايله يرن! شوف الفرق في 22 ثانية 👇\n\nSilent rush-hour pickup = faster table turns and happier guests.',
      hashtags: ['#ZamalekCafes', '#PocketPagerEG', '#مطاعم_القاهرة', '#CafeOwnerLife', '#FYP_Egypt'],
      ctaText: 'اضغط رابط واتساب في البايو للتجربة المجانية',
      approvalStatus: 'approved',
      visualHeadline: 'FRIDAY RUSH: CHAOS VS CALM',
      visualStyle: '9:16 Vertical Split-Screen Reel',
      videoDurationSec: 22,
      videoScenes: [
        '0-3s Hook: Packed Zamalek terrace, barista yelling "Order 47!" over espresso steam',
        '3-9s Friction: Cold latte sitting on pickup counter while guest checks phone unaware',
        '9-17s Reveal: Guest scans Pocket Pager QR -> counter taps Ready -> phone buzzes & chimes',
        '17-22s CTA: "1,200 EGP/mo, zero hardware. Tap WhatsApp link for 5-min demo"',
      ],
    },

    // Day +1 — 2 images + 1 short video
    {
      dayOffset: 1,
      hour: 10,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Why 40% of Waiter Steps Are Wasted Checking Cold Orders',
      caption:
        'الويتر بيمشي أكتر من 6 كم في الشيفت بس عشان يسأل الأوردر جهز ولا لسه. Pocket Pager بينبّه العميل والويتر في لحظتها.\n\nCut runner walk-time by up to 40% during peak dinner & weekend terraces.',
      hashtags: ['#تشغيل_المطاعم', '#PocketPager', '#HospitalityEG', '#NewCairoCafes', '#QSR'],
      ctaText: 'DM "1" on WhatsApp for EGP pricing',
      approvalStatus: 'approved',
      visualHeadline: '-40% WAITER WALK-TIME',
      visualStyle: 'Dark Telemetry Card • Neon Bar',
    },
    {
      dayOffset: 1,
      hour: 14,
      platform: 'facebook',
      mediaType: 'image',
      title: 'No App Download Needed — Works on iPhone & Android Instantly',
      caption:
        'أكبر سؤال من أصحاب الكافيهات: "هل العميل لازم ينزل أبلكيشن؟" الإجابة: لأ! مجرد Scan بكاميرا الموبايل وتنبيه فوري بالصوت والاهتزاز أو واتساب.\n\nZero app friction. Guests scan once and stay relaxed at their table.',
      hashtags: ['#كافيهات_المعادي', '#PocketPagerEG', '#QRCodeEgypt', '#CustomerExperience'],
      ctaText: 'ابعت "2" على واتساب وجرّبها بنفسك دلوقتي',
      approvalStatus: 'approved',
      visualHeadline: 'NO APP DOWNLOAD • JUST SCAN',
      visualStyle: 'Liquid Glass • Phone Hand Mockup',
    },
    {
      dayOffset: 1,
      hour: 19,
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'How Brew & Co Maadi Replaced 30 Broken Coasters in One Afternoon',
      caption:
        'كافيه في المعادي كان بيخسر 3 أجهزة بيجر كل شهر. بعد ما نقلوا على Pocket Pager وفروا أكتر من 18,000 جنيه في أول 6 شهور.\n\nReal Cairo café math: zero battery charging docks, zero broken plastic.',
      hashtags: ['#Maadi', '#PocketPager', '#قصة_نجاح', '#CafeManagement', '#ReelsEgypt'],
      ctaText: 'Message us on WhatsApp for multi-branch offers',
      approvalStatus: 'pending_review',
      visualHeadline: '18,000 EGP SAVED IN 6 MONTHS',
      visualStyle: '9:16 Case Study Kinetic Reel',
      videoDurationSec: 25,
      videoScenes: [
        '0-4s Hook: Stack of cracked, dead plastic buzzers dropped into a cardboard box',
        '4-10s Stat Card: "30 coasters = 25,000+ EGP upfront + 3 lost every month"',
        '10-19s Demo: Barista taps Order #12 on counter tablet -> customer phone lights up green',
        '19-25s CTA: "Switch your café in 5 minutes — WhatsApp 1 for EGP plans"',
      ],
    },

    // Day +2 — 2 images + 1 short video
    {
      dayOffset: 2,
      hour: 10,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Turn Pickup Wait Time Into Repeat WhatsApp Customers',
      caption:
        'بدل ما العميل يبص في جهاز بلاستيك فاضي، شاشة الانتظار في Pocket Pager بتعرض عرض اليوم ورابط المنيو وكوبون الزيارة الجاية!\n\nEvery waiting screen is branded real estate for upsells and loyalty.',
      hashtags: ['#تسويق_مطاعم', '#PocketPagerEG', '#CafeMarketing', '#LoyaltyEG', '#CairoFood'],
      ctaText: 'ابعت "2" وشوف شكل شاشة الانتظار لعلامتك التجارية',
      approvalStatus: 'pending_review',
      visualHeadline: 'BRANDED WAIT SCREEN = +18% UPSELLS',
      visualStyle: 'Cobalt Glass • Branded Mobile UI',
    },
    {
      dayOffset: 2,
      hour: 15,
      platform: 'instagram',
      mediaType: 'image',
      title: '3 Signs Your Takeaway Counter Is Losing Repeat Orders',
      caption:
        '1) زحمة قدام الكاشير بتمنع عملاء جدد يطلبوا\n2) الأوردرات بتبرد قبل ما العميل يسمع رقمه\n3) الكاشير متوتر طول الشيفت\nالحل بسيط ومن غير أي أجهزة.',
      hashtags: ['#مطاعم_مصر', '#TakeawayEG', '#PocketPager', '#HeliopolisCafes', '#QSRTech'],
      ctaText: 'Reply "1" for pricing from 1,200 EGP/mo',
      approvalStatus: 'approved',
      visualHeadline: '3 SIGNS YOUR COUNTER NEEDS QUEUE AI',
      visualStyle: 'Editorial Checklist • Obsidian Dark',
    },
    {
      dayOffset: 2,
      hour: 20,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: '300 Burgers in 3 Hours — Zero Shouted Ticket Numbers',
      caption:
        'ازاي مطاعم البرجر والكشري السريعة بتسلّم 300 أوردر في 3 ساعات بدون ولا غلطة في تسليم الطلبات؟ السر في QR Pager.\n\nWatch how fast-casual spots in Heliopolis keep pickup counters spotless.',
      hashtags: ['#BurgerEgypt', '#Heliopolis', '#PocketPagerEG', '#RestaurantOps', '#TikTokEgypt'],
      ctaText: 'ابعت "3" على واتساب لباقات السلاسل والفروع',
      approvalStatus: 'pending_review',
      visualHeadline: '300 TICKETS / 3 HRS • ZERO CHAOS',
      visualStyle: '9:16 Fast-Cut Kitchen-to-Counter Reel',
      videoDurationSec: 19,
      videoScenes: [
        '0-3s Hook: Fast-casual burger counter during Thursday dinner rush',
        '3-8s Kitchen Handoff: Chef slides tray #88, cashier taps one button on tablet',
        '8-14s Guest Alert: Teen group outside gets instant vibration + "Order #88 Ready!"',
        '14-19s CTA: "Zero plastic buzzers. Book a 5-min demo on WhatsApp"',
      ],
      revisionNote: 'Regenerated hook to highlight Heliopolis burger & QSR speed',
    },

    // Day +3 — 2 images + 1 short video
    {
      dayOffset: 3,
      hour: 11,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Multi-Branch Control: Monitor Wait Times Across All Branches',
      caption:
        'لو عندك أكتر من فرع في القاهرة أو الإسكندرية، تقدر تتابع متوسط وقت تحضير الأوردر في كل فرع لحظة بلحظة من تليفونك.\n\nTrack prep speed per branch and spot bottlenecks before reviews drop.',
      hashtags: ['#سلاسل_المطاعم', '#PocketPager', '#AlexandriaCafes', '#MultiBranch', '#OpsAnalytics'],
      ctaText: 'Reply "3" on WhatsApp for Enterprise multi-branch pricing',
      approvalStatus: 'pending_review',
      visualHeadline: 'LIVE PREP-TIME ANALYTICS PER BRANCH',
      visualStyle: 'Dashboard Telemetry • Multi-Branch Card',
    },
    {
      dayOffset: 3,
      hour: 16,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Plastic Buzzers vs Pocket Pager — The Honest EGP Breakdown',
      caption:
        'مقارنة صريحة بالأرقام:\n• بيجر بلاستيك: 22,000 – 30,000 ج.م + صيانة وبطاريات + أجهزة ضايعة\n• Pocket Pager: اشتراك شهري بسيط بالجنيه + صفر صيانة + براندنج كامل لكافيهك.',
      hashtags: ['#مقارنة', '#PocketPagerEG', '#أصحاب_الكافيهات', '#SmartCafe', '#CairoBusiness'],
      ctaText: 'DM "1" to receive the full EGP comparison PDF',
      approvalStatus: 'approved',
      visualHeadline: '25,000 EGP HARDWARE VS 1,200 EGP/MO',
      visualStyle: 'Side-by-Side Comparison Table Card',
    },
    {
      dayOffset: 3,
      hour: 19,
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'Terrace & Garden Cafés: Signal Never Drops Outdoors',
      caption:
        'أجهزة البيجر العادية إشارتها بتقطع في الجاردن أو الدور التاني! Pocket Pager بيشتغل على إنترنت العميل العادي في أي مكان داخل أو خارج الكافيه.\n\nUnlimited range for rooftop, garden, and mall food-court seating.',
      hashtags: ['#RooftopCairo', '#SheikhZayed', '#PocketPager', '#FoodCourtEG', '#HospitalityTech'],
      ctaText: 'Tap WhatsApp link to test outdoor alert range',
      approvalStatus: 'pending_review',
      visualHeadline: 'UNLIMITED OUTDOOR & ROOFTOP RANGE',
      visualStyle: '9:16 Outdoor Terrace Lifestyle Reel',
      videoDurationSec: 21,
      videoScenes: [
        '0-3s Hook: Guest holding blinking dead plastic buzzer at far end of garden terrace',
        '3-8s Contrast: Switching to Pocket Pager QR ticket on smartphone screen',
        '8-15s Range Proof: Barista indoors marks Ready -> instant chime 100m away in garden',
        '15-21s CTA: "Works in gardens, rooftops & malls. WhatsApp 2 for live demo"',
      ],
    },

    // Day +4 — 2 images + 1 short video
    {
      dayOffset: 4,
      hour: 10,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Hygienic & Contactless: Guests Never Touch Shared Plastic',
      caption:
        'مفيش أجهزة بلاستيك بتتنقل من إيد لإيد طول اليوم. تجربة نظيفة وعصرية تليق بمستوى الكافيه والـ Specialty Coffee بتاعك.\n\nModern specialty cafés deserve a sleek digital touchpoint, not scratched buzzers.',
      hashtags: ['#SpecialtyCoffeeEG', '#PocketPagerEG', '#Contactless', '#CafeDesign', '#Egypt'],
      ctaText: 'ابعت "2" لحجز عرض عملي 5 دقايق',
      approvalStatus: 'pending_review',
      visualHeadline: '100% CONTACTLESS • ZERO SHARED PLASTIC',
      visualStyle: 'Minimalist Espresso & Glass Card',
    },
    {
      dayOffset: 4,
      hour: 15,
      platform: 'instagram',
      mediaType: 'image',
      title: 'WhatsApp Alert Backup: Never Miss a Ready Order Again',
      caption:
        'حتى لو العميل قفل صفحة المتصفح، Pocket Pager يقدر يبعتله تنبيه جاهزية الأوردر مباشرة على واتساب.\n\nDual-channel alert: browser sound/vibration + optional WhatsApp ping.',
      hashtags: ['#WhatsAppBusiness', '#PocketPager', '#CairoCafes', '#AutomationEG', '#OrderReady'],
      ctaText: 'Message "1" on WhatsApp to switch it on for your café',
      approvalStatus: 'approved',
      visualHeadline: 'BROWSER CHIME + WHATSAPP PING',
      visualStyle: 'Notification Bubble • Cobalt Glass',
    },
    {
      dayOffset: 4,
      hour: 20,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'Setup Pocket Pager in Real Time (Under 60 Seconds!)',
      caption:
        'تحدي الـ 60 ثانية: هنشغّل نظام انتظار ذكي لكافيه كامل من الصفر بدون فني تركيب ولا سلك واحد! اتفرج لآخر الفيديو ⏱️\n\nNo technician visits. No cables. Start serving smarter before your next shift.',
      hashtags: ['#60SecondSetup', '#PocketPagerEG', '#مشروع_كافيه', '#TechForCafes', '#EgyptStartups'],
      ctaText: 'ابعت "2" وابدأ تجربتك النهارده',
      approvalStatus: 'pending_review',
      visualHeadline: 'FULL CAFÉ SETUP IN 60 SECONDS',
      visualStyle: '9:16 Timer Speed-Run Reel',
      videoDurationSec: 26,
      videoScenes: [
        '0-3s Hook: Stopwatch starts at 00:00 next to café espresso machine',
        '3-10s Step 1: Open counter dashboard on any iPad/phone & place acrylic QR stand',
        '10-19s Step 2: Create ticket #01 -> scan with guest phone -> tap Ready -> instant alert',
        '19-26s Payoff: Stopwatch stops at 00:48 — "Ready for rush hour. WhatsApp us now!"',
      ],
    },

    // Day +5 — 2 images + 1 short video
    {
      dayOffset: 5,
      hour: 11,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Weekend Peak Checklist for Cairo & North Coast Cafés',
      caption:
        'قبل زحمة الخميس والجمعة:\n✅ راجع مخزون البن واللبن\n✅ جهّز بار الكولد برو\n✅ فعّل Pocket Pager عشان الكاونتر يمشي بسلاسة بدون تكدس.',
      hashtags: ['#WeekendRush', '#NorthCoastCafes', '#Sahel2026', '#PocketPagerEG', '#CafeChecklist'],
      ctaText: 'DM "1" for seasonal & annual EGP bundles',
      approvalStatus: 'pending_review',
      visualHeadline: 'WEEKEND PEAK READINESS CHECKLIST',
      visualStyle: 'Checklist Blueprint • Cobalt Accent',
    },
    {
      dayOffset: 5,
      hour: 16,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Built for Bakery, Ice Cream, Juice Bars & Food Trucks',
      caption:
        'سواء عندك بيكري، آيس كريم، عصير، أو فود تراك في الشيخ زايد أو التجمع — Pocket Pager بيخلي الزحمة قدام الشباك منظمة وتضاعف المبيعات.\n\nNo power outlets needed for charging racks — ideal for kiosks & food trucks.',
      hashtags: ['#FoodTrucksEgypt', '#SheikhZayed', '#NewCairo', '#PocketPager', '#BakeryEG'],
      ctaText: 'ابعت "1" لمعرفة باقة الكيوسك والفود تراك',
      approvalStatus: 'pending_review',
      visualHeadline: 'IDEAL FOR KIOSKS & FOOD TRUCKS',
      visualStyle: 'Multi-Venue Grid • Dark Glass',
    },
    {
      dayOffset: 5,
      hour: 20,
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'Why Guests Rate Quiet Cafés 0.6 Stars Higher on Google Maps',
      caption:
        'العميل اللي جاي يشتغل أو يشرب قهوته في هدوء بيكره صوت النداء العالي على الأرقام. الهدوء = تقييم أعلى على Google Maps ورجوع أكتر.\n\nBetter ambiance directly lifts repeat visits and reviews.',
      hashtags: ['#GoogleReviews', '#CafeAmbiance', '#PocketPagerEG', '#WorkFromCafeCairo', '#Reels'],
      ctaText: 'Reply "2" on WhatsApp for live demo link',
      approvalStatus: 'pending_review',
      visualHeadline: '+0.6★ GOOGLE RATING WITH SILENT PICKUP',
      visualStyle: '9:16 Data Storytelling Reel',
      videoDurationSec: 20,
      videoScenes: [
        '0-4s Hook: Laptop guest wincing as loud megaphone/shouting interrupts meeting',
        '4-10s Insight: Showing 4.8★ Google review praising calm vibe & fast QR pickup',
        '10-16s Visual: Subtle phone chime on wooden café table with iced latte',
        '16-20s CTA: "Upgrade guest ambiance today — WhatsApp 1 for EGP plans"',
      ],
    },

    // Day +6 — 2 images + 1 short video
    {
      dayOffset: 6,
      hour: 10,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Collect Instant 1-Tap Guest Feedback Right After Pickup',
      caption:
        'بعد ما العميل يستلم طلبه بـ 5 دقايق، شاشة Pocket Pager بتسأله بهدوء عن تقييمه للخدمة — وتوصلك أي ملاحظة قبل ما تتحول لتقييم سلبي أونلاين!\n\nCatch service issues privately and route 5-star guests to Google Reviews.',
      hashtags: ['#CustomerFeedback', '#PocketPager', '#مطاعم_القاهرة', '#HospitalityEG', '#Growth'],
      ctaText: 'ابعت "2" وشوف ميزة تقييم العملاء التلقائي',
      approvalStatus: 'pending_review',
      visualHeadline: '1-TAP POST-PICKUP FEEDBACK LOOP',
      visualStyle: 'Star-Rating Glass Widget Card',
    },
    {
      dayOffset: 6,
      hour: 15,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Arabic & English Guest Interface Automatically Detected',
      caption:
        'واجهة العميل بتتظبط تلقائياً عربي أو إنجليزي حسب لغة موبايله — تجربة سلسة لكل ضيوفك في المعادي والزمالك والساحل.\n\nSeamless bilingual UX with RTL Arabic and crisp English out of the box.',
      hashtags: ['#BilingualUX', '#PocketPagerEG', '#CairoRestaurants', '#EgyptTech', '#QRMenu'],
      ctaText: 'Message "1" on WhatsApp to start this week',
      approvalStatus: 'pending_review',
      visualHeadline: 'AUTO ARABIC + ENGLISH GUEST UI',
      visualStyle: 'Dual-Phone Bilingual Preview',
    },
    {
      dayOffset: 6,
      hour: 19,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'Weekly Recap: 14,000+ Smooth Pickups Across Egyptian Cafés',
      caption:
        'أكتر من 14,000 أوردر اتسلّموا بهدوء الأسبوع ده عبر Pocket Pager في كافيهات ومطاعم مصر! لو لسه بتستخدم ورق أو أجهزة بلاستيك، ده وقت التغيير.\n\nJoin Egypt’s fastest-growing cafés running zero-hardware pickup.',
      hashtags: ['#PocketPagerEG', '#EgyptCafes', '#CafeOwners', '#GrowthEngine', '#TikTokBusiness'],
      ctaText: 'اضغط رابط واتساب وابعت "1" للباقات',
      approvalStatus: 'pending_review',
      visualHeadline: '14,000+ SMOOTH PICKUPS THIS WEEK',
      visualStyle: '9:16 Milestone Counter Reel',
      videoDurationSec: 23,
      videoScenes: [
        '0-4s Hook: Animated counter rolling up to 14,000+ Cairo café pickups',
        '4-10s Montage: Quick cuts of iced coffee, burger trays, and croissant boxes handed smoothly',
        '10-17s Proof: Zero broken buzzers, from 1,200 EGP/mo, 5-min activation',
        '17-23s CTA: "Ready to modernize your counter? Tap WhatsApp in bio"',
      ],
    },
  ];
}

function buildNileRoastRollingTemplates(): ScheduledTemplate[] {
  // 6 days prepared (Day 0 .. Day +5) so Nile Roast rolling buffer sits at 6/7 days ready!
  return [
    {
      dayOffset: 0,
      hour: 11,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Fresh Tuesday Micro-Lot: Ethiopian Guji Natural (90+)',
      caption:
        'تحميصة التلات الطازة وصلت! بن إثيوبي جوجي معالجة مجففة بإيحاءات الياسمين والخوخ والكاكاو الداكن — جاهز للتوريد اليومي للكافيهات.\n\nRoasted every Tuesday in Cairo. Request your 500g café sample pack via WhatsApp.',
      hashtags: ['#NileRoast', '#قهوة_مختصة', '#CairoCoffee', '#SpecialtyCoffeeEG', '#WholesaleBeans'],
      ctaText: 'ابعت "1" على واتساب لأسعار الجملة للكافيهات',
      approvalStatus: 'approved',
      visualHeadline: 'ETHIOPIAN GUJI 90+ • ROASTED TODAY',
      visualStyle: 'Warm Espresso Obsidian Card',
    },
    {
      dayOffset: 0,
      hour: 18,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'First Crack Sound: 15kg Giesen Roast Drop in Cairo',
      caption:
        'صوت الفيرست كراك في المحمصة الصبح مفيش زيه! شوف ثبات درجة التحميص اللي بتضمنلك نفس طعم الإسبريسو في كل كوب.\n\nConsistent roast curves for high-volume Cairo espresso bars.',
      hashtags: ['#CoffeeRoasting', '#ASMRCoffee', '#NileRoastEG', '#BaristaEgypt', '#Espresso'],
      ctaText: 'Message "2" for a free roastery cupping session',
      approvalStatus: 'approved',
      visualHeadline: 'PRECISION ROAST CURVE • ZERO BATCH DRIFT',
      visualStyle: '9:16 Roastery ASMR Reel',
      videoDurationSec: 18,
      videoScenes: [
        '0-3s Hook: Beans cascading into cooling tray with rich steam & crackle',
        '3-8s Detail: Roast curve graph steady at 204°C development time',
        '8-14s Pour: Tiger-striped espresso shot pulling silky crema',
        '14-18s CTA: "Free 500g café tasting pack — WhatsApp link in bio"',
      ],
    },
    {
      dayOffset: 1,
      hour: 12,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Why Consistent Bean Degassing Saves 2kg/Week in Dial-In Waste',
      caption:
        'البن اللي مش متخمر صح بيضيع منك نص كيلو في التظبيط كل صباح. بن النيل بيوصلك متخمر جاهز للطحن والاستخلاص فوراً.\n\nPre-rested 7-day espresso blends built for busy Egyptian coffee bars.',
      hashtags: ['#توريد_بن', '#NileRoast', '#كافيهات_القاهرة', '#BaristaTips', '#EspressoDialIn'],
      ctaText: 'Reply "1" for 10kg / 25kg / 50kg EGP tiers',
      approvalStatus: 'approved',
      visualHeadline: 'ZERO DIAL-IN WASTE • 7-DAY DEGASSED',
      visualStyle: 'Roaster Science Card • Ice Accent',
    },
    {
      dayOffset: 2,
      hour: 13,
      platform: 'instagram',
      mediaType: 'image',
      title: 'House Espresso Blend: Built to Cut Through Cold & Hot Milk',
      caption:
        'توليفة النيل المخصوصة للاتيه والفلات وايت: شوكولاتة بندق، كراميل، وقوام تقيل يفضل طعمه واضح مع اللبن السخن والتلج.\n\n70% Brazil Cerrado + 30% Colombia Huila — sweet, bold, zero bitterness.',
      hashtags: ['#FlatWhiteCairo', '#NileRoastCoffee', '#LatteArtEG', '#WholesaleCoffee'],
      ctaText: 'ابعت "2" لطلب عينة 500 جم مجانية لكافيهك',
      approvalStatus: 'pending_review',
      visualHeadline: 'BRAZIL + COLOMBIA MILK-READY BLEND',
      visualStyle: 'Tasting Notes Wheel • Dark Glass',
    },
    {
      dayOffset: 3,
      hour: 17,
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'Iced Spanish Latte Cost Breakdown for Cairo Cafés (EGP)',
      caption:
        'كام تكلفة كوب الـ Iced Spanish Latte الحقيقية وازاي تختار بن يرفع هامش ربحك بدون ما تقلل الجودة؟ الحساب الكامل في 20 ثانية.\n\nSmart wholesale bean costing improves café cup margin by 14%.',
      hashtags: ['#CafeProfit', '#SpanishLatte', '#NileRoastEG', '#مشاريع_مصر', '#CoffeeBusiness'],
      ctaText: 'DM "1" for wholesale EGP margin calculator',
      approvalStatus: 'pending_review',
      visualHeadline: '+14% CUP MARGIN WITH DIRECT ROASTERY',
      visualStyle: '9:16 Cost Breakdown Reel',
      videoDurationSec: 20,
      videoScenes: [
        '0-4s Hook: Pouring rich espresso over condensed milk & crystal ice',
        '4-10s Breakdown: On-screen EGP cost breakdown per 18g double shot',
        '10-16s Advantage: Direct-from-roastery wholesale pricing with weekly Cairo delivery',
        '16-20s CTA: "WhatsApp 1 for wholesale price list"',
      ],
    },
    {
      dayOffset: 4,
      hour: 11,
      platform: 'facebook',
      mediaType: 'image',
      title: 'Private-Label Roasted Bags for Your Café Brand',
      caption:
        'عايز تبيع بن باسم الكافيه بتاعك؟ بنوفرلك تحميص وتعبئة Private Label ابتداءً من 30 كيلو شهرياً بجودة ثابتة وتغليف فاخر.\n\nLaunch your café’s own retail coffee bags without buying a roaster.',
      hashtags: ['#PrivateLabelCoffee', '#NileRoast', '#CairoCafes', '#CoffeePackaging'],
      ctaText: 'ابعت "3" للتواصل مع فريق التوريد والتعبئة',
      approvalStatus: 'pending_review',
      visualHeadline: 'YOUR CAFÉ BRAND • OUR ROASTERY',
      visualStyle: 'Retail Bag Mockup • Liquid Glass',
    },
    {
      dayOffset: 5,
      hour: 14,
      platform: 'instagram',
      mediaType: 'image',
      title: 'Free Barista Calibration Visit With Every 25kg Monthly Plan',
      caption:
        'مش بس بنورّد بن — فريق التدريب بتاعنا بيزور كافيهك شهرياً لظبط الطاحونة ومراجعة الاستخلاص مجاناً مع باقات الـ 25 كيلو.\n\nIncludes complimentary monthly grinder calibration across Greater Cairo.',
      hashtags: ['#BaristaTrainingEG', '#NileRoastCoffee', '#SpecialtyCoffee', '#MaadiCafes'],
      ctaText: 'Message "1" on WhatsApp to schedule your first delivery',
      approvalStatus: 'pending_review',
      visualHeadline: 'FREE MONTHLY BARISTA CALIBRATION',
      visualStyle: 'Partner Perks Card • Cobalt Glow',
    },
  ];
}

/** Workflow 01 publishes at 10:00, 15:00 and 20:00 Cairo, so every queued post sits on one of those slots. */
function publishHour(hour: number): 10 | 15 | 20 {
  if (hour < 13) return 10;
  return hour < 18 ? 15 : 20;
}

const LEAD_VENUES: Record<'proj-pocket-pager' | 'proj-nile-roast', string[]> = {
  'proj-pocket-pager': [
    'Amr Fathy (Crumb & Co Dokki)', 'Yasmin Nabil (Olive Deli Zamalek)', 'Mahmoud Saad (Smash Yard Nasr City)',
    'Heba Lotfy (Corner Waffle Maadi)', 'Islam Gamal (Wok Street Mohandessin)', 'Rana Ezzat (Petit Four Heliopolis)',
    'Khaled Shawky (Grill House Tanta)', 'Aya Mostafa (Juice Lab Sheikh Zayed)', 'Bassem Nagy (Pier 9 Alexandria)',
  ],
  'proj-nile-roast': [
    'Omnia Farid (Filter Room Maadi)', 'George Samy (Kaffa Bar Heliopolis)', 'Mostafa Anwar (Desk & Cup New Cairo)',
    'Laila Hosny (Slow Bar Zamalek)', 'Ahmed Refaat (Moka Yard Giza)', 'Nada Sobhy (Grind Alexandria)',
  ],
};

const LEAD_MESSAGES: Array<{ menu: WhatsAppLead['menuSelection']; text: string; summary: string; bot: boolean }> = [
  { menu: '1', text: '1', summary: 'Sent the public price list in EGP.', bot: true },
  { menu: 'free_text', text: 'السعر كام لفرع واحد؟', summary: 'Answered with the public price and offered a trial.', bot: false },
  { menu: '2', text: '2', summary: 'Sent the demo link and asked for the branch address.', bot: true },
  { menu: 'free_text', text: 'ممكن تفاصيل أكتر عن التشغيل؟', summary: 'Explained how setup works and what is included.', bot: false },
  { menu: '3', text: '3', summary: 'Passed to sales with the branch count.', bot: true },
];

/** Older enquiries behind the CRM list, so the overview counts real lead rows instead of estimating them. */
function buildLeadHistory(
  projectId: 'proj-pocket-pager' | 'proj-nile-roast',
  campaigns: PaidAdCampaign[],
  today: string,
  total: number,
): WhatsAppLead[] {
  const sources = campaigns.filter((c) => c.projectId === projectId);
  const venues = LEAD_VENUES[projectId];
  const statuses: WhatsAppLead['status'][] = [
    'contacted', 'qualified', 'lost', 'contacted', 'demo_booked', 'qualified', 'lost', 'contacted', 'won', 'lost',
  ];
  const leads: WhatsAppLead[] = [];
  const phoneBlock = projectId === 'proj-pocket-pager' ? 1000 : 2000;
  for (let n = 0; n < total; n += 1) {
    // Spread over the 60 days before today, a little denser towards the end.
    const daysAgo = 1 + Math.floor(59 * (1 - ((n + 0.5) / total) ** 0.8));
    const source = sources[Math.floor(seededRandom(`${projectId}-source-${n}`) * sources.length)];
    const message = LEAD_MESSAGES[n % LEAD_MESSAGES.length];
    leads.push({
      id: `lead-hist-${projectId}-${n + 1}`,
      projectId,
      adCampaignId: source.id,
      customerName: venues[n % venues.length],
      phone: `+20100000${phoneBlock + n}`,
      sourceAdName: source.campaignName,
      menuSelection: message.menu,
      lastMessage: message.text,
      aiReplySummary: message.summary,
      handledBy: message.bot ? 'deterministic_bot' : 'claude_ai',
      status: statuses[n % statuses.length],
      createdAt: cairoTimeToIso(addDays(today, -daysAgo), 11 + ((n * 7) % 11), (n * 13) % 60),
    });
  }
  return leads.reverse();
}

export function createInitialDemoState(): DemoStoreState {
  const today = getTodayIsoDate();
  const nowMs = Date.now();
  // Today's sample events never sit in the future: anything later than now is pulled back, order kept.
  const isoTimestampDaysAgo = (daysAgo: number, hour: number, minute = 0): string => {
    const iso = cairoTimeToIso(addDays(today, -daysAgo), hour, minute);
    if (Date.parse(iso) <= nowMs) return iso;
    const minutesLeftInDay = 24 * 60 - (hour * 60 + minute);
    return new Date(nowMs - minutesLeftInDay * 6_000).toISOString();
  };
  const minutesAgo = (minutes: number): string => new Date(nowMs - minutes * 60_000).toISOString();
  const isoTimestampDaysAhead = (daysAhead: number, hour: number, minute = 0): string =>
    cairoTimeToIso(addDays(today, daysAhead), hour, minute);

  const owner: OwnerProfile = {
    id: 'owner-001',
    email: 'owner@growthcommand.local',
    fullName: 'عمر منصور',
    phone: '+201005550199',
    preferredLocale: 'ar',
    updatedAt: isoTimestampDaysAgo(0, 8, 30),
  };

  const projects: Project[] = [
    {
      id: 'proj-pocket-pager',
      slug: 'pocket-pager',
      name: 'Pocket Pager',
      nameAr: 'بوكيت بيجر',
      industry: 'QR & Pager Notifications (Cafés & Restaurants)',
      country: 'EG',
      currency: 'EGP',
      brandColor: '#22C55E',
      whatsappNumber: '+201009988771',
      dealAlertPhone: '+201009998811',
      escalationPhone: '+201005550199',
      typingDelayMinSec: 4,
      typingDelayMaxSec: 11,
      dailyPostsTarget: 2,
      dailyVideosTarget: 1,
      avgDealValueEgp: 1500,
      mediaBuyerMode: 'suggest',
      adMonthlyBudgetEgp: 25000,
      salesFacts: [
        'العميل مش محتاج ينزل أي تطبيق: بيصوّر الكود من موبايله وبيوصله تنبيه أول ما طلبه يجهز.',
        'مناسب للكافيه الصغير بفرع واحد وللسلاسل الكبيرة، ومفيش حد أدنى لعدد الطلبات.',
        'التشغيل بياخد حوالي 5 دقايق من أي تابلت أو موبايل على الكاونتر.',
        'شغال جنب أي كاشير عندك، حتى لو بونات ورق، ومش محتاج تغيّر حاجة.',
        'مفيش أجهزة بيدجر بلاستيك تتكسر أو تضيع أو بطاريتها تخلص.',
        'لو العميل قافل النت، بيوصله التنبيه على واتساب.',
      ].join(String.fromCharCode(10)),
      publicPriceSummary:
        'الباقة الأساسية تبدأ من 1,200 ج.م شهرياً شاملة استاندات الـ QR والتنبيهات الفورية',
      brandVoiceRules:
        'مصري كاجوال محترف لأصحاب الكافيهات. اذكر السعر علناً دائماً في الكومنتات التزاماً بالقانون المصري. حوّل أي طلب لأكثر من 3 فروع للتدخل البشري فوراً.',
      weeklyDigestPhone: '+201009998811',
      autoLearnedBestHook:
        'إظهار زحمة الكاشير وشكوى العميل في أول 2.5 ثانية قبل ظهور الـ QR Pager',
      fbPageId: 'pocketpager.eg',
      fbPageUrl: 'https://www.facebook.com/pocketpager.eg',
      igAccountId: '@pocketpager.eg',
      igProfileUrl: 'https://www.instagram.com/pocketpager.eg',
      tiktokHandle: '@pocketpager_egypt',
      tiktokProfileUrl: 'https://www.tiktok.com/@pocketpager_egypt',
      postingCadencePerDay: 3,
      status: 'active',
      createdAt: isoTimestampDaysAgo(45, 9, 0),
    },
    {
      id: 'proj-nile-roast',
      slug: 'nile-roast',
      name: 'Nile Roast Coffee',
      nameAr: 'محمصة النيل للقهوة',
      industry: 'Specialty Coffee Roastery & Cafés',
      country: 'EG',
      currency: 'EGP',
      brandColor: '#38BDF8',
      whatsappNumber: '+201224455660',
      dealAlertPhone: '+201112223344',
      escalationPhone: '+201118889900',
      typingDelayMinSec: 5,
      typingDelayMaxSec: 12,
      dailyPostsTarget: 2,
      dailyVideosTarget: 1,
      avgDealValueEgp: 9500,
      mediaBuyerMode: 'suggest',
      adMonthlyBudgetEgp: 12000,
      salesFacts: [
        'بنحمّص البن في القاهرة كل أسبوع، فبيوصلك طازة.',
        'بنورد للكافيهات بالجملة وبنوصل لحد الكافيه داخل القاهرة الكبرى.',
        'ممكن تاخد عينة تذوق 500 جرام قبل ما تطلب.',
      ].join(String.fromCharCode(10)),
      publicPriceSummary:
        'توريد الجملة يبدأ من 10 كجم شهرياً بسعر 620 ج.م/كجم شاملة التحميص الطازج والتوصيل داخل القاهرة الكبرى',
      brandVoiceRules:
        'نبرة باريستا ومحامص مختصة راقية وواضحة. اذكر سعر الكيلو والحد الأدنى للطلب علناً في الكومنتات دائماً. صعّد طلبات الـ Private Label فوق 50 كجم للمالك.',
      weeklyDigestPhone: '+201112223344',
      autoLearnedBestHook:
        'لقطة ماكرو لاستخلاص الإسبريسو مع صوت الفيرست كراك في أول 2 ثانية',
      fbPageId: 'nileroast.eg',
      fbPageUrl: 'https://www.facebook.com/nileroast.eg',
      igAccountId: '@nileroast.coffee',
      igProfileUrl: 'https://www.instagram.com/nileroast.coffee',
      tiktokHandle: '@nileroast_eg',
      tiktokProfileUrl: 'https://www.tiktok.com/@nileroast_eg',
      postingCadencePerDay: 2,
      status: 'active',
      createdAt: isoTimestampDaysAgo(45, 9, 15),
    },
  ];

  const snapshots: DailyAnalyticsSnapshot[] = [
    ...generateBaselineSnapshotsForProject('proj-pocket-pager', 3, today, 1.35),
    ...generateBaselineSnapshotsForProject('proj-nile-roast', 2, today, 0.92),
  ];

  const campaigns: PaidAdCampaign[] = [
    {
      id: 'ad-pp-01',
      projectId: 'proj-pocket-pager',
      platform: 'facebook',
      campaignName: 'Cairo Cafés — Zero-Hardware QR Pager Lead Gen',
      objective: 'whatsapp_leads',
      status: 'active',
      isBoostedPost: false,
      startDate: addDays(today, -28),
      endDate: null,
      dailyBudgetEgp: 350,
      totalSpendEgp: 9800,
      impressions: 184200,
      reach: 121400,
      clicks: 4320,
      whatsappLeads: 142,
      performanceNotes: 'Zamalek & Maadi café owners converting under 70 EGP/lead. Keep creative B running.',
      updatedAt: isoTimestampDaysAgo(0, 10, 15),
    },
    {
      id: 'ad-pp-02',
      projectId: 'proj-pocket-pager',
      platform: 'instagram',
      campaignName: 'Reel Boost: Cut Waiter Walk-Time by 40%',
      objective: 'whatsapp_leads',
      status: 'active',
      isBoostedPost: true,
      startDate: addDays(today, -14),
      endDate: null,
      dailyBudgetEgp: 220,
      totalSpendEgp: 3080,
      impressions: 74500,
      reach: 52100,
      clicks: 1640,
      whatsappLeads: 51,
      performanceNotes: 'Strong hook in first 2s showing packed terrace table pickup.',
      updatedAt: isoTimestampDaysAgo(1, 16, 40),
    },
    {
      id: 'ad-pp-03',
      projectId: 'proj-pocket-pager',
      platform: 'tiktok',
      campaignName: 'TikTok Spark: QR Order Ready Alert Demo',
      objective: 'reach',
      status: 'active',
      isBoostedPost: true,
      startDate: addDays(today, -10),
      endDate: null,
      dailyBudgetEgp: 180,
      totalSpendEgp: 1800,
      impressions: 112000,
      reach: 89300,
      clicks: 1290,
      whatsappLeads: 31,
      performanceNotes: 'Lowest CPL (58 EGP) & CPM (16 EGP); retargeting viewers on Meta.',
      updatedAt: isoTimestampDaysAgo(0, 12, 5),
    },
    {
      id: 'ad-pp-04',
      projectId: 'proj-pocket-pager',
      platform: 'facebook',
      campaignName: 'Ramadan Rush Pre-Booking Offer (Past Cohort)',
      objective: 'whatsapp_leads',
      status: 'completed',
      isBoostedPost: false,
      startDate: addDays(today, -42),
      endDate: addDays(today, -20),
      dailyBudgetEgp: 250,
      totalSpendEgp: 5500,
      impressions: 96400,
      reach: 64100,
      clicks: 2150,
      whatsappLeads: 64,
      performanceNotes: 'Completed seasonal campaign — 85.9 EGP/lead.',
      updatedAt: isoTimestampDaysAgo(20, 18, 0),
    },
    {
      id: 'ad-nr-01',
      projectId: 'proj-nile-roast',
      platform: 'instagram',
      campaignName: 'Specialty Beans Wholesale — Cairo Cafés',
      objective: 'whatsapp_leads',
      status: 'active',
      isBoostedPost: false,
      startDate: addDays(today, -21),
      endDate: null,
      dailyBudgetEgp: 240,
      totalSpendEgp: 5040,
      impressions: 91200,
      reach: 63400,
      clicks: 1880,
      whatsappLeads: 58,
      performanceNotes: 'B2B sample box CTA working well with boutique coffee shops.',
      updatedAt: isoTimestampDaysAgo(0, 9, 45),
    },
    {
      id: 'ad-nr-02',
      projectId: 'proj-nile-roast',
      platform: 'facebook',
      campaignName: 'Boosted Post: Fresh Ethiopian Single Origin Drop',
      objective: 'engagement',
      status: 'paused',
      isBoostedPost: true,
      startDate: addDays(today, -18),
      endDate: null,
      dailyBudgetEgp: 150,
      totalSpendEgp: 1950,
      impressions: 43000,
      reach: 31800,
      clicks: 740,
      whatsappLeads: 19,
      performanceNotes: 'Paused while restocking 1kg wholesale bags.',
      updatedAt: isoTimestampDaysAgo(3, 14, 20),
    },
  ];

  const recentLeads: WhatsAppLead[] = [
    {
      id: 'lead-008',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-01',
      customerName: 'Sherif El-Shenawy (Brew Lab New Cairo)',
      phone: '+201023456789',
      sourceAdName: 'Cairo Cafés — Zero-Hardware QR Pager Lead Gen',
      menuSelection: 'free_text',
      lastMessage: 'الأجهزة البلاستيك باظت تاني في الزحمة ومحتاج أكلم المدير فوراً نركب في 3 فروع النهارده',
      aiReplySummary:
        'Claude detected urgent multi-branch manager escalation, reassured customer with 5-min activation promise, and alerted escalation phone +201005550199.',
      handledBy: 'claude_ai',
      status: 'new',
      needsHuman: true,
      humanReason: 'Urgent 3-branch deployment request — customer asked to speak with manager today',
      createdAt: minutesAgo(9),
    },
    {
      id: 'lead-001',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-01',
      customerName: 'Karim El-Masry (Brew & Co Maadi)',
      phone: '+201012345678',
      sourceAdName: 'Cairo Cafés — Zero-Hardware QR Pager Lead Gen',
      menuSelection: '1',
      lastMessage: 'اتفقنا يلا نشترك في الباقة الأساسية لفرع المعادي ونبدأ بكرة الصبح',
      aiReplySummary:
        'Confirmed the Basic plan (1,200 EGP/mo) for Maadi branch and dispatched instant Deal Closed WhatsApp alert to +201009998811.',
      handledBy: 'claude_ai',
      status: 'won',
      dealReady: true,
      dealAlertSentTo: '+201009998811',
      createdAt: isoTimestampDaysAgo(0, 11, 20),
    },
    {
      id: 'lead-002',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-02',
      customerName: 'Nourhan Adel (Zest Burger Heliopolis)',
      phone: '+201122334455',
      sourceAdName: 'Reel Boost: Cut Waiter Walk-Time by 40%',
      menuSelection: 'free_text',
      lastMessage: 'عندنا فرعين في مصر الجديدة وعايزين نعرف هل بيشتغل مع الكاشير الحالي؟',
      aiReplySummary:
        'Claude replied in Egyptian Arabic after 7s natural typing delay: Works standalone in 5 mins via QR/browser with zero POS replacement; booked 15-min demo.',
      handledBy: 'claude_ai',
      status: 'demo_booked',
      createdAt: isoTimestampDaysAgo(0, 9, 45),
    },
    {
      id: 'lead-003',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-01',
      customerName: 'Tarek Hassan (Sahara Terrace)',
      phone: '+201098765432',
      sourceAdName: 'Cairo Cafés — Zero-Hardware QR Pager Lead Gen',
      menuSelection: '2',
      lastMessage: '2',
      aiReplySummary:
        'Sent interactive 3-minute live café demo link; owner confirmed annual subscription — deal alert sent to +201009998811.',
      handledBy: 'deterministic_bot',
      status: 'won',
      dealReady: true,
      dealAlertSentTo: '+201009998811',
      createdAt: isoTimestampDaysAgo(1, 17, 10),
    },
    {
      id: 'lead-004',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-03',
      customerName: 'Mina Fekry (Koshary Express — 6 Branches)',
      phone: '+201277889900',
      sourceAdName: 'TikTok Spark: QR Order Ready Alert Demo',
      menuSelection: '3',
      lastMessage: '3 - محتاجين عرض سعر لـ 6 فروع وربط API مع المطبخ',
      aiReplySummary:
        'Routed to enterprise multi-branch sales queue (6 branches + kitchen webhook request) and flagged for human account manager.',
      handledBy: 'deterministic_bot',
      status: 'qualified',
      needsHuman: true,
      humanReason: 'Enterprise 6-branch custom pricing & kitchen webhook integration inquiry',
      createdAt: minutesAgo(26),
    },
    {
      id: 'lead-005',
      projectId: 'proj-pocket-pager',
      adCampaignId: 'ad-pp-01',
      customerName: 'Salma Youssef (Lumi Patisserie)',
      phone: '+201555667788',
      sourceAdName: 'Cairo Cafés — Zero-Hardware QR Pager Lead Gen',
      menuSelection: 'free_text',
      lastMessage: 'Do customers need to download an app to get the order ready alert?',
      aiReplySummary:
        'Claude explained zero-app-download flow: guest scans QR at counter and gets instant browser sound/vibration + WhatsApp ping.',
      handledBy: 'claude_ai',
      status: 'qualified',
      createdAt: isoTimestampDaysAgo(2, 19, 30),
    },
    {
      id: 'lead-006',
      projectId: 'proj-nile-roast',
      adCampaignId: 'ad-nr-01',
      customerName: 'Hossam Reda (Cortado Corner)',
      phone: '+201066554433',
      sourceAdName: 'Specialty Beans Wholesale — Cairo Cafés',
      menuSelection: '1',
      lastMessage: 'تمام نعتمد توريد 25 كيلو شهرياً بداية من الأحد الجاي',
      aiReplySummary:
        'Confirmed 25kg/month wholesale coffee plan and sent Deal Closed alert to Nile Roast deal desk +201112223344.',
      handledBy: 'deterministic_bot',
      status: 'won',
      dealReady: true,
      dealAlertSentTo: '+201112223344',
      createdAt: isoTimestampDaysAgo(0, 13, 15),
    },
    {
      id: 'lead-007',
      projectId: 'proj-nile-roast',
      adCampaignId: 'ad-nr-01',
      customerName: 'Dina Samir (Artisan Loft)',
      phone: '+201144556677',
      sourceAdName: 'Specialty Beans Wholesale — Cairo Cafés',
      menuSelection: 'free_text',
      lastMessage: 'ممكن نعمل تعاقد Private Label بـ 100 كيلو شهرياً وتغليف خاص بينا؟',
      aiReplySummary:
        'Claude gathered packaging specs for 100kg/mo private label deal and escalated custom roast pricing to +201118889900.',
      handledBy: 'claude_ai',
      status: 'qualified',
      needsHuman: true,
      humanReason: 'Custom 100kg/mo private-label contract requires roastery owner quote',
      createdAt: minutesAgo(47),
    },
  ];

  const leads: WhatsAppLead[] = [
    ...recentLeads,
    ...buildLeadHistory('proj-pocket-pager', campaigns, today, 64),
    ...buildLeadHistory('proj-nile-roast', campaigns, today, 33),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Published historical posts with full granular metrics (views, reach, likes, comments, shares, saves, clicks, platformUrl)
  const publishedPosts: ContentPost[] = [
    {
      id: 'post-pp-pub-01',
      projectId: 'proj-pocket-pager',
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'Cut Terrace Waiter Walk-Time by 40%',
      caption:
        'Stop losing table turns because guests cannot hear order numbers. One QR scan = instant phone pager alert.\n\nوفّر 40% من مشي الويتر وسرّع تسليم الأوردرات في الكافيه بدون أجهزة بلاستيك.',
      hashtags: ['#PocketPagerEG', '#ZamalekCafes', '#CafeOps', '#QRPager', '#ReelsEgypt'],
      ctaText: 'DM "1" on WhatsApp for EGP pricing',
      generatorStack: 'Claude + FFmpeg',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: true,
      scheduledFor: isoTimestampDaysAgo(1, 19, 0),
      publishedAt: isoTimestampDaysAgo(1, 19, 2),
      views: 24800,
      reach: 18100,
      likes: 1180,
      comments: 94,
      shares: 215,
      saves: 342,
      engagement: 1831,
      clicks: 612,
      visualHeadline: 'CUT TERRACE WALK-TIME BY 40%',
      visualStyle: '9:16 Terrace Action Reel',
      videoDurationSec: 21,
      videoScenes: [
        '0-3s Hook: Waiter weaving through packed terrace holding cooling iced latte',
        '3-9s Problem: Missed order numbers & awkward table searches',
        '9-16s Solution: Counter taps Ready -> guest phone vibrates instantly',
        '16-21s CTA: WhatsApp "1" for zero-hardware setup from 1,200 EGP/mo',
      ],
      platformUrl: 'https://www.instagram.com/reel/pocketpager-terrace-40/',
    },
    {
      id: 'post-pp-pub-02',
      projectId: 'proj-pocket-pager',
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'Why Guests Love Silent Order-Ready Alerts',
      caption:
        'وداعاً لصوت النداء العالي على رقم الأوردر! شوف رد فعل العملاء لما موبايله يرن أول ما القهوة تجهز ☕📱\n\nSilent QR pickup feels premium and keeps your coffee bar calm.',
      hashtags: ['#TikTokEgypt', '#PocketPager', '#MaadiCafes', '#SpecialtyCoffeeEG', '#FYP'],
      ctaText: 'Tap bio WhatsApp link for live demo',
      generatorStack: 'Claude + FFmpeg',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: true,
      scheduledFor: isoTimestampDaysAgo(2, 20, 0),
      publishedAt: isoTimestampDaysAgo(2, 20, 1),
      views: 31400,
      reach: 24600,
      likes: 1620,
      comments: 138,
      shares: 390,
      saves: 410,
      engagement: 2558,
      clicks: 745,
      visualHeadline: 'SILENT PICKUP • PREMIUM CAFÉ VIBE',
      visualStyle: '9:16 Guest POV Reel',
      videoDurationSec: 18,
      videoScenes: [
        '0-3s Hook: Quiet specialty café shot with close-up QR counter scan',
        '3-8s Experience: Guest returns to laptop, relaxed without holding bulky buzzer',
        '8-14s Alert: Soft chime + green "Order #24 Ready" pulse on iPhone',
        '14-18s CTA: Link in bio for 5-min café onboarding',
      ],
      platformUrl: 'https://www.tiktok.com/@pocketpager_egypt/video/739281746201',
    },
    {
      id: 'post-pp-pub-03',
      projectId: 'proj-pocket-pager',
      platform: 'facebook',
      mediaType: 'image',
      title: 'Why Plastic Coaster Pagers Break & Cost 25,000 EGP',
      caption:
        'Plastic buzzers get lost, run out of battery, and cost a fortune to replace. Switch to Pocket Pager on guests’ own phones.\n\nوفر أكتر من 25,000 جنيه تكلفة أجهزة وصيانة بطاريات كل سنة.',
      hashtags: ['#PocketPagerEG', '#مطاعم_القاهرة', '#إدارة_الكافيهات', '#ZeroHardware'],
      ctaText: 'Message us for a 5-min café setup',
      generatorStack: 'Claude + Gemini',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(1, 14, 0),
      publishedAt: isoTimestampDaysAgo(1, 14, 1),
      views: 11250,
      reach: 8420,
      likes: 430,
      comments: 47,
      shares: 88,
      saves: 129,
      engagement: 694,
      clicks: 318,
      visualHeadline: 'PLASTIC PAGERS COST 25,000 EGP/YR',
      visualStyle: 'Cost Breakdown • Obsidian Card',
      platformUrl: 'https://www.facebook.com/pocketpager.eg/posts/1029384712',
    },
    {
      id: 'post-pp-pub-04',
      projectId: 'proj-pocket-pager',
      platform: 'instagram',
      mediaType: 'image',
      title: 'Zero App Download: How QR Pickup Works in 3 Steps',
      caption:
        '3 خطوات بس: 1) العميل يطلب ويمسح الـ QR\n2) الكاشير يدوس جاهز\n3) موبايل العميل يرن فوراً!\n\nFastest counter experience in Cairo.',
      hashtags: ['#QRMenu', '#PocketPager', '#Heliopolis', '#CairoStartups', '#CafeDesign'],
      ctaText: 'Reply "2" on WhatsApp for interactive demo',
      generatorStack: 'Claude + Gemini',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(3, 12, 0),
      publishedAt: isoTimestampDaysAgo(3, 12, 2),
      views: 9840,
      reach: 7190,
      likes: 388,
      comments: 31,
      shares: 64,
      saves: 175,
      engagement: 658,
      clicks: 254,
      visualHeadline: 'SCAN -> TAP READY -> BUZZ',
      visualStyle: '3-Step Liquid Glass Diagram',
      platformUrl: 'https://www.instagram.com/p/pocketpager-3steps/',
    },
    {
      id: 'post-pp-pub-05',
      projectId: 'proj-pocket-pager',
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'Before & After: Clearing a Crowded Pickup Counter in Maadi',
      caption:
        'قبل وبعد Pocket Pager في كافيه مزدحم بالمعادي: اختفى التكدس قدام الكاشير وزادت المبيعات في ساعات الذروة بنسبة 22%.\n\nCleaner counter = more walk-in customers actually ordering.',
      hashtags: ['#Maadi', '#PocketPagerEG', '#CafeGrowth', '#BeforeAfter', '#Hospitality'],
      ctaText: 'DM "1" for EGP pricing',
      generatorStack: 'Claude + FFmpeg',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(4, 19, 30),
      publishedAt: isoTimestampDaysAgo(4, 19, 31),
      views: 19600,
      reach: 14900,
      likes: 890,
      comments: 62,
      shares: 154,
      saves: 268,
      engagement: 1374,
      clicks: 430,
      visualHeadline: '+22% PEAK-HOUR WALK-IN ORDERS',
      visualStyle: '9:16 Split-Screen Transformation',
      videoDurationSec: 24,
      videoScenes: [
        '0-4s Before: 12 guests hovering tightly around espresso pickup bar',
        '4-10s Shift: Counter activates Pocket Pager QR tent card',
        '10-18s After: Guests seated comfortably; pickups happen in 4 seconds flat',
        '18-24s CTA: WhatsApp "1" to launch in your branch today',
      ],
      platformUrl: 'https://www.instagram.com/reel/pocketpager-maadi-counter/',
    },
    {
      id: 'post-pp-pub-06',
      projectId: 'proj-pocket-pager',
      platform: 'facebook',
      mediaType: 'image',
      title: 'Works Alongside Any POS — Foodics, Odoo, or Paper Tickets',
      caption:
        'سواء شغال على Foodics أو Odoo أو حتى بونات ورقية — Pocket Pager بيشتغل جنبك فوراً بدون أي تعقيد تقني.\n\nZero IT migration required.',
      hashtags: ['#Foodics', '#RestaurantPOS', '#PocketPagerEG', '#EgyptRestaurants'],
      ctaText: 'Message "3" for multi-branch integration',
      generatorStack: 'Claude + Gemini',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(5, 15, 0),
      publishedAt: isoTimestampDaysAgo(5, 15, 2),
      views: 8920,
      reach: 6510,
      likes: 312,
      comments: 39,
      shares: 72,
      saves: 146,
      engagement: 569,
      clicks: 229,
      visualHeadline: 'WORKS WITH ANY POS OR PAPER TICKET',
      visualStyle: 'Integration Badges • Obsidian Glass',
      platformUrl: 'https://www.facebook.com/pocketpager.eg/posts/1029384110',
    },

    // Nile Roast Coffee published historical posts
    {
      id: 'post-nr-pub-01',
      projectId: 'proj-nile-roast',
      platform: 'instagram',
      mediaType: 'image',
      title: 'Tuesday Roast Drop: Guji Natural 90+ Score',
      caption:
        'Roasted fresh in Cairo every Tuesday morning. Notes of jasmine, ripe peach, and dark cacao.\n\nتحميصة التلات الطازة جاهزة للتوريد للكافيهات المختصة.',
      hashtags: ['#NileRoast', '#SpecialtyCoffeeEG', '#EthiopianCoffee', '#CairoCafes'],
      ctaText: 'Order wholesale sample pack via WhatsApp',
      generatorStack: 'Claude + Gemini',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: true,
      scheduledFor: isoTimestampDaysAgo(1, 10, 0),
      publishedAt: isoTimestampDaysAgo(1, 10, 1),
      views: 11400,
      reach: 8650,
      likes: 510,
      comments: 41,
      shares: 78,
      saves: 184,
      engagement: 813,
      clicks: 312,
      visualHeadline: 'GUJI NATURAL 90+ • FRESH ROAST',
      visualStyle: 'Single Origin Tasting Card',
      platformUrl: 'https://www.instagram.com/p/nileroast-guji-90/',
    },
    {
      id: 'post-nr-pub-02',
      projectId: 'proj-nile-roast',
      platform: 'tiktok',
      mediaType: 'short_video',
      title: 'Espresso Dial-In: 18g In, 38g Out in 27s',
      caption:
        'Consistency across 200 cups a day starts with fresh degassed beans and calibrated grind.\n\nثبات طعم الإسبريسو في 200 كوب يومياً بيبدأ من تحميص متوازن.',
      hashtags: ['#EspressoDialIn', '#BaristaEgypt', '#NileRoastEG', '#CoffeeTok'],
      ctaText: 'Message "1" for café wholesale tiers',
      generatorStack: 'Claude + FFmpeg',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(2, 18, 0),
      publishedAt: isoTimestampDaysAgo(2, 18, 3),
      views: 18900,
      reach: 14100,
      likes: 920,
      comments: 68,
      shares: 145,
      saves: 295,
      engagement: 1428,
      clicks: 288,
      visualHeadline: '18G IN • 38G OUT • 27 SECONDS',
      visualStyle: '9:16 Macro Espresso Pull Reel',
      videoDurationSec: 17,
      videoScenes: [
        '0-3s Hook: Bottomless portafilter golden tiger-stripe extraction',
        '3-8s Recipe: 18g dose, 93°C water, 27s timer overlay',
        '8-13s Texture: Velvet microfoam pour into ceramic cortado glass',
        '13-17s CTA: WhatsApp "1" for wholesale EGP café pricing',
      ],
      platformUrl: 'https://www.tiktok.com/@nileroast_eg/video/739201938402',
    },
    {
      id: 'post-nr-pub-03',
      projectId: 'proj-nile-roast',
      platform: 'facebook',
      mediaType: 'image',
      title: 'Weekly Greater Cairo Roastery Delivery Routes',
      caption:
        'توصيل مجاني مرتين أسبوعياً للمعادي، الزمالك، مصر الجديدة، التجمع، والشيخ زايد لطلبات الـ 10 كيلو فأكثر.\n\nFreshly roasted beans delivered straight to your bar twice weekly.',
      hashtags: ['#توريد_قهوة', '#NileRoast', '#CairoRoastery', '#WholesaleEG'],
      ctaText: 'Reply "1" to lock your weekly delivery slot',
      generatorStack: 'Claude + Gemini',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(3, 11, 0),
      publishedAt: isoTimestampDaysAgo(3, 11, 2),
      views: 7650,
      reach: 5820,
      likes: 265,
      comments: 29,
      shares: 54,
      saves: 96,
      engagement: 444,
      clicks: 194,
      visualHeadline: 'TWICE-WEEKLY CAIRO ROASTERY DELIVERY',
      visualStyle: 'Route Map • Dark Obsidian',
      platformUrl: 'https://www.facebook.com/nileroast.eg/posts/998827162',
    },
    {
      id: 'post-nr-pub-04',
      projectId: 'proj-nile-roast',
      platform: 'instagram',
      mediaType: 'short_video',
      title: 'Cold Brew Concentrate Ratio for High-Volume Summer Cafés',
      caption:
        'أسرع وصفة كولد برو مركّز تطلّعلك 40 كوب في 5 دقايق بدون ما تفقد الإيحاءات الفاكهية للبن الإثيوبي.\n\n1:6 concentrate recipe using Nile Roast coarse-ground single origin.',
      hashtags: ['#ColdBrew', '#CairoSummer', '#NileRoastCoffee', '#BaristaRecipe'],
      ctaText: 'DM "2" to request a 500g cold-brew tasting pack',
      generatorStack: 'Claude + FFmpeg',
      status: 'published',
      approvalStatus: 'approved',
      isBoosted: false,
      scheduledFor: isoTimestampDaysAgo(4, 17, 0),
      publishedAt: isoTimestampDaysAgo(4, 17, 2),
      views: 15400,
      reach: 11800,
      likes: 740,
      comments: 53,
      shares: 132,
      saves: 310,
      engagement: 1235,
      clicks: 241,
      visualHeadline: '40 COLD BREWS IN 5 MINS • 1:6 RATIO',
      visualStyle: '9:16 Barista Recipe Reel',
      videoDurationSec: 22,
      videoScenes: [
        '0-4s Hook: Pouring dark amber cold brew concentrate over clear ice sphere',
        '4-10s Method: 1kg coarse Nile Roast + 6L filtered water steeped 16 hours',
        '10-17s Margin: High speed service + zero espresso machine bottleneck',
        '17-22s CTA: Request free 500g café sample pack on WhatsApp',
      ],
      platformUrl: 'https://www.instagram.com/reel/nileroast-coldbrew-ratio/',
    },
  ];

  // Build 7-day rolling queue for Pocket Pager (21 items: Days 0..6, 2 images + 1 video/day)
  // + 6-day rolling queue for Nile Roast (7 items across Days 0..5)
  const pocketRollingPosts: ContentPost[] = buildPocketPagerRollingTemplates().map((tpl, idx) => ({
    id: `post-pp-roll-${String(idx + 1).padStart(2, '0')}`,
    projectId: 'proj-pocket-pager',
    platform: tpl.platform,
    mediaType: tpl.mediaType,
    title: tpl.title,
    caption: tpl.caption,
    hashtags: tpl.hashtags,
    ctaText: tpl.ctaText,
    generatorStack: tpl.mediaType === 'short_video' ? 'Claude + FFmpeg' : 'Claude + Gemini',
    status: 'scheduled',
    approvalStatus: tpl.approvalStatus,
    isBoosted: false,
    scheduledFor: isoTimestampDaysAhead(tpl.dayOffset, publishHour(tpl.hour), 0),
    publishedAt: null,
    views: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    engagement: 0,
    clicks: 0,
    visualHeadline: tpl.visualHeadline,
    visualStyle: tpl.visualStyle,
    ...(tpl.videoDurationSec !== undefined ? { videoDurationSec: tpl.videoDurationSec } : {}),
    ...(tpl.videoScenes !== undefined ? { videoScenes: tpl.videoScenes } : {}),
    ...(tpl.revisionNote !== undefined ? { revisionNote: tpl.revisionNote } : {}),
  }));

  const nileRollingPosts: ContentPost[] = buildNileRoastRollingTemplates().map((tpl, idx) => ({
    id: `post-nr-roll-${String(idx + 1).padStart(2, '0')}`,
    projectId: 'proj-nile-roast',
    platform: tpl.platform,
    mediaType: tpl.mediaType,
    title: tpl.title,
    caption: tpl.caption,
    hashtags: tpl.hashtags,
    ctaText: tpl.ctaText,
    generatorStack: tpl.mediaType === 'short_video' ? 'Claude + FFmpeg' : 'Claude + Gemini',
    status: 'scheduled',
    approvalStatus: tpl.approvalStatus,
    isBoosted: false,
    scheduledFor: isoTimestampDaysAhead(tpl.dayOffset, publishHour(tpl.hour), 0),
    publishedAt: null,
    views: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    engagement: 0,
    clicks: 0,
    visualHeadline: tpl.visualHeadline,
    visualStyle: tpl.visualStyle,
    ...(tpl.videoDurationSec !== undefined ? { videoDurationSec: tpl.videoDurationSec } : {}),
    ...(tpl.videoScenes !== undefined ? { videoScenes: tpl.videoScenes } : {}),
  }));

  const posts: ContentPost[] = [...pocketRollingPosts, ...nileRollingPosts, ...publishedPosts];

  const rollingBufferDaysReady: Record<string, number> = {};
  for (const project of projects) {
    rollingBufferDaysReady[project.id] = computeRollingBufferDays(posts, project.id, today);
  }

  const notifications: AppNotification[] = [
    {
      id: 'notif-001',
      projectId: 'proj-pocket-pager',
      type: 'human_handoff',
      title: 'Human Handoff Needed — Brew Lab New Cairo',
      titleAr: 'مطلوب تدخل بشري — Brew Lab التجمع الخامس',
      message:
        'Sherif El-Shenawy requested an urgent manager call for 3 branches today. Escalation sent to +201005550199.',
      messageAr:
        'شريف الشناوي طلب التحدث مع المدير فوراً لتشغيل 3 فروع اليوم. تم إرسال تنبيه التصعيد إلى +201005550199.',
      read: false,
      createdAt: minutesAgo(9),
      targetTab: 'whatsapp-leads',
    },
    {
      id: 'notif-002',
      projectId: 'proj-pocket-pager',
      type: 'deal_closed',
      title: 'Deal Confirmed — Alert Sent to +201009998811',
      titleAr: 'تم تأكيد اشتراك — إشعار مُرسل إلى +201009998811',
      message:
        'Karim El-Masry (Brew & Co Maadi) confirmed the Basic plan via WhatsApp. Instant deal alert delivered to Pocket Pager deal desk.',
      messageAr:
        'كريم المصري (Brew & Co المعادي) أكد الاشتراك في الباقة الأساسية عبر واتساب. تم إرسال تنبيه الصفقة فوراً لرقم صفقات بوكيت بيجر.',
      read: false,
      createdAt: isoTimestampDaysAgo(0, 11, 21),
      targetTab: 'whatsapp-leads',
    },
    {
      id: 'notif-003',
      projectId: 'proj-pocket-pager',
      type: 'content_regenerated',
      title: 'AI Regenerated Day +2 Short Video',
      titleAr: 'تم إعادة توليد فيديو اليوم +2 بالذكاء الاصطناعي',
      message:
        'Fresh Egyptian Arabic hook generated for "300 Burgers in 3 Hours — Zero Shouted Ticket Numbers". Ready for your review.',
      messageAr:
        'تم إنشاء مقدمة جديدة بالعامية المصرية لفيديو "300 برجر في 3 ساعات بدون نداء أرقام" — جاهز للمراجعة والاعتماد.',
      read: false,
      createdAt: isoTimestampDaysAgo(0, 10, 5),
      targetTab: 'content-monitor',
    },
    {
      id: 'notif-004',
      projectId: 'proj-nile-roast',
      type: 'buffer_ready',
      title: 'Rolling Buffer at 6/7 Days — Nile Roast Coffee',
      titleAr: 'الرصيد المجدول 6 من 7 أيام — محمصة النيل',
      message:
        'Nile Roast Coffee has 6/7 upcoming days prepared (Pocket Pager is full at 7/7). Click Generate Day +7 to keep autopilot full.',
      messageAr:
        'محمصة النيل لديها 6 من 7 أيام قادمة جاهزة (بوكيت بيجر مكتمل 7/7). اضغط توليد اليوم +7 لإكمال جدول الأسبوع.',
      read: true,
      createdAt: isoTimestampDaysAgo(0, 8, 45),
      targetTab: 'content-monitor',
    },
  ];

  // Last Friday whose 21:00 digest has already gone out.
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const fridayOffset = (weekday + 2) % 7;
  const daysSinceFriday =
    fridayOffset === 0 && Date.parse(cairoTimeToIso(today, 21)) > nowMs ? 7 : fridayOffset;

  const workflows: AutomationWorkflow[] = [
    {
      id: 'wf-01',
      filename: '01-daily-content-autopost.json',
      name: '7-Day Rolling Content Generator & Publisher',
      nameAr: 'توليد ونشر جدول الـ 7 أيام التلقائي',
      description:
        'Maintains a 7-day rolling queue (2 images + 1 short video/day), generates bilingual copy + Gemini visuals/FFmpeg reels, and publishes approved posts.',
      descriptionAr:
        'يحافظ على جدول متجدد لـ 7 أيام (صورتان + فيديو قصير يومياً)، يولد النصوص والمرئيات وينشر المحتوى المعتمد تلقائياً.',
      triggerType: 'cron',
      scheduleLabel: 'Every day at 10:00, 15:00 and 20:00 Cairo',
      scheduleLabelAr: 'كل يوم 10:00 و15:00 و20:00 بتوقيت القاهرة',
      status: 'active',
      lastRunAt: isoTimestampDaysAgo(0, 15, 0),
      successRate: 98.4,
      avgDurationMs: 4820,
    },
    {
      id: 'wf-02',
      filename: '02-social-and-ads-metrics-sync.json',
      name: 'Social & Paid Ads Metrics Sync',
      nameAr: 'مزامنة إحصائيات المنصات والإعلانات',
      description:
        'Fetches Meta Graph insights, Ad spend (EGP), TikTok video stats, and upserts daily_analytics_snapshots in Postgres.',
      descriptionAr:
        'يجلب إحصائيات ميتا، الإنفاق الإعلاني بالجنيه، وتيك توك ويحدث اللقطات اليومية في قاعدة البيانات.',
      triggerType: 'cron',
      scheduleLabel: 'Every 6 hours',
      scheduleLabelAr: 'كل 6 ساعات',
      status: 'active',
      lastRunAt: isoTimestampDaysAgo(0, 12, 0),
      successRate: 99.6,
      avgDurationMs: 1640,
    },
    {
      id: 'wf-03',
      filename: '03-whatsapp-24-7-autoresponder.json',
      name: 'WhatsApp 24/7 Human-Paced Auto-Responder',
      nameAr: 'الرد التلقائي الذكي على واتساب 24/7',
      description:
        'Handles 1/2/3 menu + Claude AI replies with natural human typing delay (4–12s), plus instant Deal Closed & Human Escalation WhatsApp alerts.',
      descriptionAr:
        'يعالج ردود القائمة و Claude بتأخير كتابة بشري طبيعي (4–12 ثانية)، مع تنبيهات فورية للصفقات والتصعيد البشري لكل مشروع.',
      triggerType: 'webhook',
      scheduleLabel: 'On every WhatsApp message',
      scheduleLabelAr: 'مع كل رسالة واتساب',
      status: 'active',
      lastRunAt: isoTimestampDaysAgo(0, 13, 15),
      successRate: 99.9,
      avgDurationMs: 410,
    },
    {
      id: 'wf-04',
      filename: '04-comment-to-dm-and-weekly-digest.json',
      name: 'Price Comment Replies & Friday Digest',
      nameAr: 'الرد على تعليقات السعر وتقرير الجمعة',
      description:
        'Answers price comments on Facebook and Instagram with the public EGP price plus a DM, and sends the owner a weekly WhatsApp digest every Friday.',
      descriptionAr:
        'يرد على تعليقات السعر على فيسبوك وإنستجرام بالسعر المعلن بالجنيه مع رسالة خاصة، ويبعت لصاحب المشروع تقرير أسبوعي على واتساب كل جمعة.',
      triggerType: 'cron',
      scheduleLabel: 'Fridays at 21:00 Cairo, and on every new comment',
      scheduleLabelAr: 'الجمعة 21:00 بتوقيت القاهرة، ومع كل تعليق جديد',
      status: 'active',
      lastRunAt: isoTimestampDaysAgo(daysSinceFriday, 21, 0),
      successRate: 99.1,
      avgDurationMs: 3150,
    },
    {
      id: 'wf-05',
      filename: '05-media-buyer.json',
      name: 'Media Buyer',
      nameAr: 'الميديا باير',
      description: 'Reads every running ad twice a day, moves budget to the ads that bring cheap customers and stops the ones that waste money, within the monthly budget.',
      descriptionAr: 'بيراجع إعلاناتك مرتين في اليوم، يزود اللي بيجيب عملاء رخاص ويوقف اللي بيضيع فلوس، من غير ما يعدي ميزانية الشهر.',
      triggerType: 'cron',
      scheduleLabel: 'Every day at 09:00 and 18:00 Cairo',
      scheduleLabelAr: 'كل يوم 9 الصبح و6 بالليل',
      status: 'active',
      lastRunAt: isoTimestampDaysAgo(0, 9, 0),
      successRate: 100,
      avgDurationMs: 2300,
    },
    {
      id: 'wf-06',
      filename: '06-messenger-instagram-dm.json',
      name: 'Messenger & Instagram Seller',
      nameAr: 'الرد على رسايل ماسنجر وإنستجرام',
      description: 'Answers Facebook Page and Instagram direct messages with the same AI seller as WhatsApp.',
      descriptionAr: 'بيرد على رسايل الصفحة وإنستجرام بنفس البياع بتاع واتساب.',
      triggerType: 'webhook',
      scheduleLabel: 'On every Messenger or Instagram message',
      scheduleLabelAr: 'مع كل رسالة على ماسنجر أو إنستجرام',
      status: 'active',
      lastRunAt: '',
      successRate: 0,
      avgDurationMs: 0,
    },
  ];

  const workflowRuns: WorkflowRun[] = [
    {
      id: 'run-001',
      workflowId: 'wf-02',
      workflowFilename: '02-social-and-ads-metrics-sync.json',
      projectName: 'All Active Projects (2)',
      status: 'success',
      startedAt: isoTimestampDaysAgo(0, 12, 0),
      durationMs: 1580,
      summary: 'Synced 6 platform snapshots, 6 ad campaigns & granular post metrics into Postgres.',
    },
    {
      id: 'run-002',
      workflowId: 'wf-01',
      workflowFilename: '01-daily-content-autopost.json',
      projectName: 'Pocket Pager',
      status: 'success',
      startedAt: isoTimestampDaysAgo(0, 15, 0),
      durationMs: 4650,
      summary: 'Refilled 7-day rolling queue (2 images + 1 FFmpeg reel) and verified approved slots.',
    },
    {
      id: 'run-003',
      workflowId: 'wf-03',
      workflowFilename: '03-whatsapp-24-7-autoresponder.json',
      projectName: 'Nile Roast Coffee',
      status: 'success',
      startedAt: isoTimestampDaysAgo(0, 13, 15),
      durationMs: 5820,
      summary: 'Replied after 5.6s typing delay & sent Deal Closed alert for Cortado Corner to +201112223344.',
    },
    {
      id: 'run-004',
      workflowId: 'wf-03',
      workflowFilename: '03-whatsapp-24-7-autoresponder.json',
      projectName: 'Pocket Pager',
      status: 'success',
      startedAt: minutesAgo(9),
      durationMs: 6420,
      summary: 'Claude AI flagged urgent 3-branch inquiry (Brew Lab) and alerted escalation phone +201005550199.',
    },
    {
      id: 'run-005',
      workflowId: 'wf-01',
      workflowFilename: '01-daily-content-autopost.json',
      projectName: 'Pocket Pager',
      status: 'success',
      startedAt: isoTimestampDaysAgo(0, 10, 0),
      durationMs: 5340,
      summary: 'Rendered FFmpeg 9:16 reel "POV: Friday Night Rush in Zamalek" into Day 0 queue.',
    },
    {
      id: 'run-006',
      workflowId: 'wf-04',
      workflowFilename: '04-comment-to-dm-and-weekly-digest.json',
      projectName: 'All Active Projects (2)',
      status: 'success',
      startedAt: isoTimestampDaysAgo(daysSinceFriday, 21, 0),
      durationMs: 3280,
      summary: 'Built and sent the Friday digest for 2 projects.',
    },
  ];
  workflowRuns.sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  // The digest covers the 7 days ending on its Friday.
  const competitors = INITIAL_COMPETITORS;
  const lastFriday = addDays(today, -daysSinceFriday);
  // Every word on screen is Arabic (owner, 2026-12-08): the sample rows pass through arabicDemo.ts.
  const projectOf = (id: string) => projects.find((p) => p.id === id) ?? projects[0];
  const arPosts = posts.map((p) => arabizePost(p, projectOf(p.projectId)));
  const arCampaigns = campaigns.map(arabizeCampaign);
  const arLeads = leads.map(arabizeLead);
  const arNotifications = notifications.map((n) => ({ ...n, titleAr: arText(n.titleAr), messageAr: arText(n.messageAr) }));
  const arProjects = projects.map((p) => ({
    ...p,
    publicPriceSummary: p.publicPriceSummary && arInline(p.publicPriceSummary),
    autoLearnedBestHook: p.autoLearnedBestHook && arInline(p.autoLearnedBestHook),
    brandVoiceRules: p.brandVoiceRules && arInline(p.brandVoiceRules),
  }));
  const arCompetitors = competitors.map((c) => ({
    ...c,
    nameAr: arInline(c.nameAr),
    categoryAr: arInline(c.categoryAr),
    whatTheyHaveAr: c.whatTheyHaveAr.map(arInline),
    whatWeHaveAr: c.whatWeHaveAr.map(arInline),
    topViralVideo: { ...c.topViralVideo, titleAr: arInline(c.topViralVideo.titleAr), whyItWentViralAr: arInline(c.topViralVideo.whyItWentViralAr) },
    aiUpgradeRecommendations: c.aiUpgradeRecommendations.map((r) => ({ ...r, titleAr: arInline(r.titleAr), detailAr: arInline(r.detailAr) })),
  }));
  const weeklyReports: WeeklyReport[] = arProjects.map((project) => ({
    ...buildWeeklyReport({ project, snapshots, posts: arPosts, leads: arLeads, competitors: arCompetitors, weekEnd: lastFriday }),
    id: `report-${project.id}`,
    sentToPhone: project.weeklyDigestPhone ?? null,
    sentAt: isoTimestampDaysAgo(daysSinceFriday, 21, 0),
    createdAt: isoTimestampDaysAgo(daysSinceFriday, 21, 0),
  }));

  return {
    isAuthenticated: false,
    owner,
    projects: arProjects,
    activeProjectId: 'proj-pocket-pager',
    snapshots,
    campaigns: arCampaigns,
    leads: arLeads,
    posts: arPosts,
    workflows,
    workflowRuns,
    notifications: arNotifications,
    competitors: arCompetitors,
    weeklyReports,
    buyerActions: arProjects.flatMap((project) =>
      mergePlan([], project.id, planMediaBuys({
        project, campaigns: arCampaigns, posts: arPosts, leads: arLeads, today,
        spentThisMonthEgp: spentThisMonth(snapshots, project.id, today),
        recentlyChanged: new Set(),
      }).decisions, project.mediaBuyerMode ?? 'suggest', isoTimestampDaysAgo(0, 9, 0), () => `buy-${project.id}-${Math.random().toString(36).slice(2, 10)}`),
    ),
    library: [],
    rollingBufferDaysReady,
  };
}
