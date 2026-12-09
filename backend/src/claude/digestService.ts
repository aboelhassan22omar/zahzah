import { UnusableOutputError } from '../ai/errors.js';
import { currentGeminiModel } from '../ai/geminiClient.js';
import { generateJson, objectSchema, requireText } from '../ai/textProvider.js';
import { config } from '../config/env.js';
import { TTS_VOICE } from '../tts/ttsService.js';
import type { WeeklyDigestRequest, WeeklyDigestResponse } from '../types/index.js';
import { TEMPLATE_MODEL } from './copyService.js';
import { normaliseNumbers } from './pricing.js';

const DIGEST_SCHEMA = objectSchema({
  summaryEn: { type: 'string', description: 'Executive summary in English, 3 to 4 sentences' },
  summaryAr: { type: 'string', description: 'The same summary in Egyptian Arabic' },
  voiceNoteScriptAr: {
    type: 'string',
    description: 'Spoken Egyptian Arabic, about 45 seconds, plain sentences without symbols, emoji or markdown',
  },
});

const count = (value: unknown): number =>
  Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;
const grouped = (value: number): string => value.toLocaleString('en-US');

function lastSevenDays(): string {
  const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
  const now = Date.now();
  return `${cairoDay.format(now - 6 * 86_400_000)} → ${cairoDay.format(now)}`;
}

const sentences = (parts: Array<string | false>, separator = ' '): string => parts.filter(Boolean).join(separator);

/** The figures are calculated here; a model may only put them into words. */
export async function generateWeeklyDigest(req: WeeklyDigestRequest): Promise<WeeklyDigestResponse> {
  const name = req.projectName?.trim() || 'Pocket Pager';
  const nameAr = req.projectNameAr?.trim() || name;
  const totalViews = count(req.totalViews);
  const totalLeads = count(req.totalLeads);
  const closedDeals = count(req.closedDeals);
  const totalSpendEgp = count(req.totalSpendEgp);
  const estimatedRevenueEgp = Math.round(closedDeals * Math.max(0, Number(req.avgDealValueEgp) || 0));
  const estimatedRoas = totalSpendEgp > 0 ? Number((estimatedRevenueEgp / totalSpendEgp).toFixed(2)) : 0;
  const topVideoTitle = req.topVideoTitle?.trim() ?? '';
  const hook = req.autoLearnedBestHook?.trim() ?? '';
  const competitorSummary = req.competitorSummary?.trim() ?? '';
  const week = lastSevenDays();

  const summaryEn = sentences([
    `${name}, ${week}: ${grouped(totalViews)} views, ${totalLeads} WhatsApp leads and ${closedDeals} closed deals.`,
    `Ad spend was ${grouped(totalSpendEgp)} EGP against about ${grouped(estimatedRevenueEgp)} EGP in estimated revenue (${estimatedRoas}x).`,
    topVideoTitle !== '' && `Top video: "${topVideoTitle}".`,
    hook !== '' && `Best hook so far: ${hook}.`,
    competitorSummary !== '' && `Competitors: ${competitorSummary}`,
  ]);
  const summaryAr = sentences([
    `${nameAr}، ${week}: ${grouped(totalViews)} مشاهدة، ${totalLeads} عميل على واتساب، و${closedDeals} صفقة اتقفلت.`,
    `الصرف الإعلاني ${grouped(totalSpendEgp)} ج.م مقابل إيراد تقديري ${grouped(estimatedRevenueEgp)} ج.م (${estimatedRoas}x).`,
    topVideoTitle !== '' && `أفضل فيديو: "${topVideoTitle}".`,
    hook !== '' && `أنجح بداية فيديو: ${hook}.`,
    competitorSummary !== '' && `المنافسين: ${competitorSummary}`,
  ]);
  const whatsappTextMessage = sentences(
    [
      `📊 *تقرير ${nameAr} الأسبوعي*`,
      `🗓️ ${week}`,
      `• المشاهدات: *${grouped(totalViews)}*`,
      `• عملاء واتساب: *${totalLeads}* | صفقات: *${closedDeals}*`,
      `• الصرف الإعلاني: *${grouped(totalSpendEgp)} ج.م* | العائد التقديري: *${estimatedRoas}x*`,
      topVideoTitle !== '' && `🏆 *أفضل فيديو:* ${topVideoTitle}`,
      hook !== '' && `🧠 *أنجح بداية فيديو:* ${hook}`,
      competitorSummary !== '' && `🎯 *المنافسين:* ${competitorSummary}`,
    ],
    '\n'
  );
  const voiceNoteScriptAr = sentences([
    `مساء الخير يا فندم، ده تقرير ${nameAr} الأسبوعي.`,
    `الأسبوع ده وصلنا لـ ${totalViews} مشاهدة، وجالنا ${totalLeads} عميل على واتساب، وقفلنا ${closedDeals} صفقة.`,
    `صرفنا على الإعلانات ${totalSpendEgp} جنيه، والإيراد التقديري ${estimatedRevenueEgp} جنيه.`,
    topVideoTitle !== '' && `أقوى فيديو كان ${topVideoTitle}.`,
    hook !== '' && `وأنجح بداية فيديو لحد دلوقتي: ${hook}.`,
    competitorSummary !== '' && `وبالنسبة للمنافسين: ${competitorSummary}.`,
    'أسبوع موفق إن شاء الله.',
  ]);

  const live = await generateJson({
    name: 'weekly digest',
    system: [
      `You write the Friday digest for the owner of ${name} (${nameAr}) in Egypt. Say what happened, what it means and what to do next week. Calm and factual.`,
      'Use only the figures in the input, and write views, leads and deals as digits in both summaries. Revenue and ROAS are estimates; call them that. Skip anything that is empty or zero without inventing a replacement.',
    ].join('\n'),
    input: {
      week,
      totalViews,
      totalLeads,
      closedDeals,
      totalSpendEgp,
      estimatedRevenueEgp,
      estimatedRoas,
      topVideoTitle,
      topVideoViews: req.topVideoViews,
      bestHook: hook,
      competitorSummary,
    },
    schema: DIGEST_SCHEMA,
    effort: 'medium',
    timeoutMs: 90_000,
    validate: (value) => {
      const data = {
        summaryEn: requireText(value, 'summaryEn', 2000),
        summaryAr: requireText(value, 'summaryAr', 2000),
        voiceNoteScriptAr: requireText(value, 'voiceNoteScriptAr', 2500),
      };
      for (const summary of [data.summaryEn, data.summaryAr]) {
        const numbers = new Set(normaliseNumbers(summary).match(/\d+/g) ?? []);
        if ([totalViews, totalLeads, closedDeals].some((figure) => figure > 0 && !numbers.has(String(figure)))) {
          throw new UnusableOutputError('the summary changed or dropped a figure');
        }
      }
      return data;
    },
  });

  return {
    mode: live ? 'live' : 'demo',
    model: live?.model ?? TEMPLATE_MODEL,
    projectSlug: req.projectSlug || 'pocket-pager',
    weekLabel: week,
    recipientPhone: req.weeklyDigestPhone?.trim() ?? '',
    ...(live?.data ?? { summaryEn, summaryAr, voiceNoteScriptAr }),
    whatsappTextMessage,
    geminiTtsConfig: {
      model: currentGeminiModel(config.geminiTtsModel),
      voiceName: TTS_VOICE,
      languageCode: 'ar-EG',
    },
    kpiHighlights: { totalViews, totalLeads, closedDeals, totalSpendEgp, estimatedRevenueEgp, estimatedRoas },
    topVideoTitle,
    autoLearnedBestHook: hook,
    competitorSummary,
    notes: live
      ? 'Summary written by AI; the figures are calculated, not generated.'
      : 'Standard digest from the calculated figures.',
  };
}
