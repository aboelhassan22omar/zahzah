import type { Project } from '../types/domain';
import type { WhatsAppSimulation } from './repository';
import { factsOf, retailReply, salesFlowOf, salesReply, type Turn } from '../views/whatsapp/salesBot';

const ARABIC = /[؀-ۿ]/;

/** "No problem" must not read as a complaint. */
const REASSURANCE = /(مفيش|مافيش|ما فيش|مش|ولا|لا) مشكل[ةه]|no problem|not a problem/gi;
const ESCALATION =
  /مدير|بشري|موظف|مشكل[ةه]|زعلان|شكوى|فروع كتير|\b(manager|human|frustrated|angry|complaint|complain)\b|speak to someone|real person/i;

/** Questions and refusals that mention subscribing are not deals. */
const NOT_A_DEAL =
  /[?؟]|(مش|مابقتش|ما) (عايز|عاوز|محتاج|هنشترك|هشترك)|\b(not|don't|dont|won't|cancel|unsubscribe)\b|إلغاء|الغاء|\b(how|what|when|can|could|if)\b|ازاي|إزاي|لو |هل |كام|بكام/i;
const DEAL =
  /اتفقنا|اشترك|نشترك|يلا نبدأ|احجز|جاهز للتعاقد|ابعت الفاتور[ةه]|نعتمد|\b(confirm|confirmed|subscribe|ready to sign|let'?s start|let us start|close the deal|close deal)\b/i;

const GREETING = /^(hi|hello|hey|start|menu|السلام عليكم|مرحبا|اهلا|أهلا|أهلاً|هاي|القائمة)[\s!.،]*$/i;

export function detectEscalation(text: string): boolean {
  return ESCALATION.test(text.replace(REASSURANCE, ' '));
}

export function detectDealReady(text: string): boolean {
  return DEAL.test(text) && !NOT_A_DEAL.test(text);
}

/** Human pace: a longer reply takes longer to type, inside the project's own min and max. */
export function typingDelaySeconds(project: Project, replyText: string): number {
  const min = Math.max(0, project.typingDelayMinSec);
  const max = Math.max(min, project.typingDelayMaxSec);
  return Math.round(min + (max - min) * Math.min(1, replyText.length / 320));
}

/** Local-mode stand-in for POST /api/whatsapp/reply. Prices only ever come from `project.publicPriceSummary`. */
export function simulateWhatsAppReply(project: Project, rawText: string, history: Turn[] = []): WhatsAppSimulation {
  const text = rawText.trim();
  const ar = ARABIC.test(text);
  const name = ar ? project.nameAr : project.name;
  const price = project.publicPriceSummary?.trim().replace(/[.،\s]+$/, '') ?? '';
  const isPager = project.slug === 'pocket-pager';
  const isRoastery = project.slug === 'nile-roast';

  const reply = (
    replyText: string,
    replySummary: string,
    extra: Partial<WhatsAppSimulation> = {},
  ): WhatsAppSimulation => ({
    replyText,
    replySummary,
    menuSelection: 'free_text',
    handledBy: 'claude_ai',
    needsHuman: false,
    dealReady: false,
    typingDelaySec: typingDelaySeconds(project, replyText),
    mode: 'demo',
    ...extra,
  });
  const menuReply = (replyText: string, replySummary: string, extra: Partial<WhatsAppSimulation> = {}) =>
    reply(replyText, replySummary, { handledBy: 'deterministic_bot', mode: 'deterministic', ...extra });

  // A shop (online store or clothes): no menu, no calls, the order is taken here (salesBot.ts retailReply).
  if (salesFlowOf(project) === 'retail') {
    if (detectEscalation(text)) {
      return reply(
        `حاضر 🌸 بلغت فريق ${name}، وهيردوا عليكي بنفسهم هنا على واتساب في أقرب وقت.`,
        'محتاجة حد يرد عليها بنفسه، وبعتنالك تنبيه.',
        { needsHuman: true, humanReason: 'العميلة طلبت حد من الفريق أو عندها شكوى', alertPhone: project.escalationPhone },
      );
    }
    const step = retailReply({ brand: project.nameAr || project.name, price, facts: factsOf(project.salesFacts), history, message: text, shop: { storeUrl: project.storeUrl } });
    return reply(step.reply, step.summary, { dealReady: step.dealReady, ...(step.dealReady ? { alertPhone: project.dealAlertPhone } : {}) });
  }

  if (detectEscalation(text)) {
    return reply(
      ar
        ? `حاضر يا فندم، وصلت رسالتك لمدير الحسابات في ${name} وهيتواصل معاك بنفسه في أقرب وقت.`
        : `Understood. I have passed this to our ${name} account manager, who will contact you personally.`,
      'محتاج حد يكلمه بنفسه، وبعتنالك تنبيه.',
      {
        needsHuman: true,
        humanReason: 'العميل طلب يكلم المدير أو عنده شكوى',
        alertPhone: project.escalationPhone,
      },
    );
  }

  if (detectDealReady(text)) {
    return reply(
      ar
        ? `ممتاز! أهلاً بيك في ${name}. سجلنا طلبك وبلّغنا الفريق عشان نبدأ التجهيز معاك.`
        : `Great, welcome to ${name}! Your request is confirmed and our team has been told so we can get you started.`,
      'وافق يشتري، وبعتنالك تنبيه البيعة.',
      { dealReady: true, alertPhone: project.dealAlertPhone },
    );
  }

  // The menu opens the first message only; later a greeting is part of the conversation.
  if (GREETING.test(text) && history.length === 0) {
    const second = isPager
      ? ['شوف تجربة حية 3 دقايق', 'See a 3-minute live demo']
      : isRoastery
        ? ['اطلب عينة تذوق', 'Ask for a tasting sample']
        : ['اعرف التفاصيل أو جرّب', 'See details or try it'];
    return menuReply(
      ar
        ? `أهلاً بيك في ${name}! ابعت رقم:\n1) الأسعار\n2) ${second[0]}\n3) كلّم فريق المبيعات`
        : `Welcome to ${name}! Reply with a number:\n1) Prices\n2) ${second[1]}\n3) Talk to sales`,
      'بعتناله رسالة الترحيب والاختيارات.',
    );
  }

  // A menu number carries no language, so menu replies follow the market: Arabic first.
  if (/^[1١]$/.test(text)) {
    return menuReply(
      price
        ? `${project.nameAr}: ${price}.\nابعت 2 للتجربة أو 3 لفريق المبيعات.`
        : `شكراً لاهتمامك بـ ${project.nameAr}! فريقنا هيبعتلك السعر المناسب ليك حالاً.`,
      price ? 'بعتناله الأسعار (اختار 1).' : 'مفيش سعر مكتوب، فالسؤال راح لحد يرد بنفسه.',
      {
        menuSelection: '1',
        ...(price
          ? {}
          : { needsHuman: true, humanReason: 'مفيش سعر مكتوب للمشروع ده', alertPhone: project.escalationPhone }),
      },
    );
  }

  if (/^[2٢]$/.test(text)) {
    return menuReply(
      isPager
        ? 'العميل بيعمل Scan للـ QR على الكاونتر وموبايله بينبهه أول ما الطلب يجهز. تحب نعملك تجربة 5 دقايق لفرعك النهارده؟'
        : isRoastery
          ? 'نجهزلك عينة تذوق. ابعت اسم الكافيه والمنطقة ونرتب التوصيل.'
          : `نجهزلك تجربة مع ${project.nameAr}. ابعت اسمك والمنطقة والوقت المناسب.`,
      'عرضنا عليه يجرب (اختار 2).',
      { menuSelection: '2' },
    );
  }

  if (/^[3٣]$/.test(text)) {
    return menuReply(
      `هنوصلك بفريق المبيعات في ${project.nameAr} حالاً. ابعت المدينة وعدد الفروع أو الكمية المطلوبة عشان نجهز العرض.`,
      'عايز يكلم المبيعات (اختار 3).',
      {
        menuSelection: '3',
        needsHuman: true,
        humanReason: 'العميل عايز يكلم المبيعات (اختار 3)',
        alertPhone: project.escalationPhone,
      },
    );
  }

  // Everything else: the same seller as the live bot (views/whatsapp/salesBot.ts).
  const step = salesReply({ brand: project.nameAr || project.name, price, facts: factsOf(project.salesFacts), history, message: text });
  return reply(step.reply, step.summary, {
    dealReady: step.dealReady,
    ...(step.dealReady ? { alertPhone: project.dealAlertPhone } : {}),
  });
}
