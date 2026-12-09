/**
 * The demo data was written half in English. The owner wants every word on screen in Arabic (2026-12-08),
 * so every demo row passes through here: known texts come from demoArabic.json, everything else follows
 * the same rules the AI writer follows now (Arabic paragraphs only, Arabic hashtags only).
 */
import dict from './demoArabic.json' with { type: 'json' };
import type { ContentPost, PaidAdCampaign, Project, WhatsAppLead } from './domain.js';

const LATIN = /[A-Za-z]/;
const ARABIC = /[؀-ۿ]/;
const byLength = (table: Record<string, string>) => Object.entries(table).sort((a, b) => b[0].length - a[0].length);
const PHRASES = byLength(dict.phrases);
const INLINE = byLength(dict.inline);
const WORDS: Record<string, string> = dict.words;
const lookup = (table: Record<string, string>, text: string) => (Object.hasOwn(table, text) ? table[text] : undefined);

/** Brand and product words inside an otherwise Arabic sentence. */
export function arInline(text: string): string {
  if (!LATIN.test(text)) return text;
  let out = text;
  for (const [en, ar] of INLINE) out = out.split(en).join(ar);
  return out;
}

const KNOWN = byLength({ ...dict.titles, ...dict.campaigns, ...dict.summaries, ...dict.reasons });

/**
 * Free text that quotes demo titles, ad names or customer names inside an Arabic sentence
 * (reports, notifications, competitor notes): every known piece is swapped, then any remaining
 * English word goes through the name dictionary.
 */
export function arText(text: string): string {
  if (!LATIN.test(text)) return text;
  let out = text;
  for (const [en, ar] of KNOWN) out = out.split(en).join(ar);
  out = arInline(out);
  return LATIN.test(out) ? arName(out) : out;
}

/** "Sherif El-Shenawy (Brew Lab New Cairo)" -> "شريف الشناوي (برو لاب التجمع الخامس)". */
export function arName(name: string): string {
  if (!LATIN.test(name)) return name;
  let out = lookup(dict.owner, name) ?? name;
  for (const [en, ar] of PHRASES) out = out.split(en).join(ar);
  out = out.replace(/[A-Za-z][A-Za-z'.]*/g, (word) => WORDS[word] ?? word);
  return out.replace(/ & /g, ' و').replace(/\s+—\s+/g, '، ');
}

/** The first Arabic sentence of a caption, as a short title. */
function titleFromCaption(caption: string): string {
  const sentence = caption.split(/\n+/).find((line) => ARABIC.test(line)) ?? '';
  const words = arInline(sentence).split(/[.!؟?،]/)[0].trim().split(/\s+/);
  return words.slice(0, 8).join(' ');
}

export function arTitle(title: string, caption = ''): string {
  if (!LATIN.test(title)) return title;
  return lookup(dict.titles, title) ?? (titleFromCaption(caption) || arInline(title));
}

/** "احجز ديمو على واتساب • Book a demo on WhatsApp" -> the Arabic half only. */
function arabicHalf(text: string): string {
  if (!LATIN.test(text) || !ARABIC.test(text)) return text;
  const parts = text.split(/\s*[•|]\s*|\s+\/\s+/).filter((part) => ARABIC.test(part) && !/[A-Za-z]{2,}/.test(part));
  return parts.length ? parts.join(' • ') : text;
}

/** Only the Arabic paragraphs stay. */
export function arCaption(caption: string): string {
  if (!LATIN.test(caption)) return caption;
  const paragraphs = caption.split(/\n\s*\n/).map((p) => p.split('\n').filter((line) => ARABIC.test(line) || !LATIN.test(line)).join('\n'));
  return arInline(paragraphs.filter((p) => p.trim() && ARABIC.test(p)).join('\n\n'));
}

const hashtagOf = (name: string) => `#${name.trim().replace(/[^\p{L}\p{N}]+/gu, '_')}`;

export function arHashtags(tags: string[], brandAr: string): string[] {
  const arabic = tags.filter((tag) => !LATIN.test(tag));
  for (const extra of [hashtagOf(brandAr), '#مصر', '#القاهرة']) {
    if (arabic.length >= 3) break;
    if (!arabic.includes(extra)) arabic.unshift(extra);
  }
  return arabic;
}

export function arCta(cta: string): string {
  if (!LATIN.test(cta)) return cta;
  if (ARABIC.test(cta)) return arInline(arabicHalf(cta));
  const option = cta.match(/"([123])"/)?.[1];
  if (option === '1') return 'ابعت "1" على واتساب وتعرف الأسعار';
  if (option === '2') return 'ابعت "2" على واتساب وجرّب بنفسك';
  if (option === '3') return 'ابعت "3" على واتساب لعروض الفروع';
  return 'كلمنا على واتساب';
}

/** Storyboard lines for a video, in the order the viewer sees them. */
export function arScenes(scenes: string[], title: string, project: Pick<Project, 'slug' | 'nameAr' | 'name'>): string[] {
  if (!scenes.some((scene) => LATIN.test(scene) && !ARABIC.test(scene))) return scenes.map((scene) => arInline(arabicHalf(scene)));
  const brand = project.nameAr || project.name;
  const coffee = project.slug === 'nile-roast';
  const lines = [
    `البداية: ${title}`,
    coffee ? 'المشكلة: الكافيه محتاج بن طازة ومش لاقي مورد ثابت' : 'المشكلة: العميل واقف مستني ومش عارف طلبه جهز ولا لأ',
    coffee ? `الحل: ${brand} بتحمص كل أسبوع وتوصل لحد الكافيه` : `الحل: ${brand} بيبعتله تنبيه على موبايله أول ما يجهز`,
    'الآخر: كلمنا على واتساب',
  ];
  return scenes.map((_, i) => lines[Math.min(i, lines.length - 1)]);
}

export function arabizePost<P extends Pick<ContentPost, 'title' | 'caption' | 'hashtags' | 'ctaText' | 'mediaType'> & Partial<Pick<ContentPost, 'visualHeadline' | 'visualStyle' | 'videoScenes'>>>(
  post: P,
  project: Pick<Project, 'slug' | 'nameAr' | 'name'>,
): P {
  const title = arTitle(post.title, post.caption);
  const brand = project.nameAr || project.name;
  return {
    ...post,
    title,
    caption: arCaption(post.caption),
    hashtags: arHashtags(post.hashtags, brand),
    ctaText: arCta(post.ctaText),
    ...(post.visualHeadline !== undefined ? { visualHeadline: LATIN.test(post.visualHeadline) ? title : post.visualHeadline } : {}),
    ...(post.visualStyle !== undefined ? { visualStyle: post.mediaType === 'short_video' ? 'فيديو طولي' : 'صورة البوست' } : {}),
    ...(post.videoScenes ? { videoScenes: arScenes(post.videoScenes, title, project) } : {}),
  };
}

export function arCampaignName(name: string): string {
  return lookup(dict.campaigns, name) ?? arInline(name);
}

export function arabizeCampaign(c: PaidAdCampaign): PaidAdCampaign {
  return { ...c, campaignName: arCampaignName(c.campaignName), performanceNotes: lookup(dict.notes, c.performanceNotes) ?? arInline(c.performanceNotes) };
}

export function arSummary(text: string): string {
  return lookup(dict.summaries, text) ?? arInline(text);
}

export function arabizeLead(l: WhatsAppLead): WhatsAppLead {
  return {
    ...l,
    customerName: arName(l.customerName),
    sourceAdName: arCampaignName(l.sourceAdName),
    lastMessage: lookup(dict.messages, l.lastMessage) ?? l.lastMessage,
    aiReplySummary: arSummary(l.aiReplySummary),
    ...(l.humanReason ? { humanReason: lookup(dict.reasons, l.humanReason) ?? arInline(l.humanReason) } : {}),
  };
}
