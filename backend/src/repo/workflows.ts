import type { AutomationWorkflow } from './domain.js';

export type WorkflowDefinition = Pick<
  AutomationWorkflow,
  | 'id'
  | 'filename'
  | 'name'
  | 'nameAr'
  | 'description'
  | 'descriptionAr'
  | 'triggerType'
  | 'scheduleLabel'
  | 'scheduleLabelAr'
> & { /** n8n webhook path for a manual run; null = health check only */ runWebhook: string | null };

export const WORKFLOWS: WorkflowDefinition[] = [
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
    runWebhook: '/webhook/orbit-run-content',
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
    runWebhook: '/webhook/orbit-run-metrics',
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
    runWebhook: null,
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
    runWebhook: '/webhook/orbit-run-digest',
  },
  {
    id: 'wf-05',
    filename: '05-media-buyer.json',
    name: 'Media Buyer',
    nameAr: 'الميديا باير',
    description:
      'Reads every running ad twice a day, moves budget to the ads that bring cheap customers and stops the ones that waste money, within the monthly budget.',
    descriptionAr: 'بيراجع إعلاناتك مرتين في اليوم، يزود اللي بيجيب عملاء رخاص ويوقف اللي بيضيع فلوس، من غير ما يعدي ميزانية الشهر.',
    triggerType: 'cron',
    scheduleLabel: 'Every day at 09:00 and 18:00 Cairo',
    scheduleLabelAr: 'كل يوم 9 الصبح و6 بالليل',
    runWebhook: '/webhook/orbit-run-buyer',
  },
  {
    id: 'wf-06',
    filename: '06-messenger-instagram-dm.json',
    name: 'Messenger & Instagram Seller',
    nameAr: 'الرد على رسايل ماسنجر وإنستجرام',
    description:
      'Answers Facebook Page and Instagram direct messages with the same AI seller as WhatsApp, and alerts the owner when a customer needs a person or confirms an order.',
    descriptionAr: 'بيرد على رسايل الصفحة وإنستجرام بنفس البياع بتاع واتساب، ويقولك لو حد محتاجك أو أكد طلب.',
    triggerType: 'webhook',
    scheduleLabel: 'On every Messenger or Instagram message',
    scheduleLabelAr: 'مع كل رسالة على ماسنجر أو إنستجرام',
    runWebhook: null,
  },
];
