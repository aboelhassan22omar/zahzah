import { UnusableOutputError } from '../ai/errors.js';
import { generateJson, objectSchema, requireText, requireTextList, type JsonSchema } from '../ai/textProvider.js';
import type {
  CopyGenerationRequest,
  CopyGenerationResponse,
  CopyRegenerationRequest,
  MediaType,
  Platform,
  VideoScriptScene,
} from '../types/index.js';
import { draftFromTemplate, HOOK_FORMULAS, type CopyDraft } from './copyTemplates.js';
import { inventsPrice, priceAmounts, statesPrice, usablePriceSummary } from './pricing.js';
import { isModestFashion } from '../media/brandKit.js';
import type { ProductCopyFacts } from '../media/productSource.js';

/** The real piece a post is about (media/productSource.ts), from the store or the catalogue. */
export interface ProductExtras {
  product?: ProductCopyFacts;
}

/** Call words: WhatsApp is the only way to order for the fashion projects. */
const CALL_WORDS = /(?:^|[\s،.!؟])(?:كلمنا|كلمينا|كلمونا|كلّمنا|اتصل|اتصلي|اتصلوا)(?=$|[\s،.!؟])/u;
import { query } from '../db/pool.js';
import { catalogAmounts, catalogFor, derivePriceSummary, foreignLinks, money, storeOrigin, type StoreCatalog } from '../store/storeCatalog.js';

/** Reported as `model` when a template was used instead of an AI provider. */
export const TEMPLATE_MODEL = 'orbit-template';

const text = (description: string): JsonSchema => ({ type: 'string', description });

const COPY_SCHEMA = objectSchema({
  title: text('Short title in Egyptian Arabic, under 60 characters'),
  headlineAr: text('Headline printed on the visual, Egyptian Arabic, 3 to 7 words, no emoji'),
  captionAr: text('Full caption in Egyptian Arabic'),
  captionEn: text('Short caption in English'),
  hashtags: { type: 'array', items: { type: 'string' }, description: '4 to 8 hashtags, Arabic words only (underscores between words), no English' },
  imagePrompt: text('English prompt for a photo without any text in it'),
  videoScriptScenes: {
    type: 'array',
    description: '3 to 5 scenes for a vertical video, 12 to 18 seconds together',
    items: objectSchema({
      sceneNumber: { type: 'integer' },
      durationSeconds: { type: 'number', description: 'Between 2 and 5' },
      visualDescription: text('What the viewer sees'),
      overlayTextAr: text('On-screen line in Egyptian Arabic, at most 8 words, no emoji'),
      overlayTextEn: text('The same line in English'),
      voiceoverAr: text('Spoken line in Egyptian Arabic'),
    }),
  },
  ctaText: text('Call to action in Egyptian Arabic, under 45 characters'),
});

const COPY_RULES = [
  'You write social posts for a small business in Egypt. Captions are natural Egyptian Arabic the way a local owner would write them, plus a short English version for the owner\'s records only.',
  'Everything that gets published is 100% Arabic: title, caption, headline, hashtags, on-screen lines and the call to action. No English words; write the brand with its Arabic name (projectNameAr).',
  'Open with a concrete situation the customer recognises. Say what the product does. End with one clear WhatsApp call to action. Avoid hype, empty superlatives and more than two emoji.',
  'Prices: publicPriceSummary is the only source. If you mention a price, copy the amounts exactly as they appear there. If it is missing, mention no price at all.',
  'Use only facts found in the input. Do not make up discounts, free trials, guarantees, statistics, customer names, delivery times or reviews.',
  'winningHookFromPastPosts, when present, describes the opening that performed best so far: build the first line and the first video scene on that pattern, in fresh words. It is an internal note, so never copy it or its figures into the post.',
  'upcomingSeason, when present, is days away: tie the situation in the post to it naturally. Do not invent a seasonal offer.',
  'brandVoiceRules come from the business owner; follow them unless they conflict with the price and fact rules.',
  'product, when present, is the real piece this post is about: name it with its exact nameAr and describe only its real colours, material and fabric. Never invent sizes, fabrics, colours or offers. Its priceEgp is a real catalogue price and may be quoted exactly as "<number> جنيه".',
  'audience "women": the customers are women. Address them in the feminine Egyptian form (اطلبي، تواصلي معانا، اختاري، ليكي), respectfully and modestly, with no comments on looks or the body. The call to action is exactly "اطلبي من الموقع أو تواصلي معانا على واتساب" (ctaText too, and the last line of every caption); never write call words such as كلمنا or اتصل.',
  'audience "women" (a modest-fashion shop): never mention payment in any form: no cash on delivery, no "الدفع عند الاستلام", no "كاش", no payment method (the shop takes several, so naming one is wrong). Shipping to all governorates may be mentioned.',
  'styleReferences, when present, are notes the owner wrote about posts and videos whose look they like: follow that mood, colours, framing and pace in the image prompt and the video scenes. They describe a look, not facts: never copy claims from them into the post.',
].join('\n');

const REEL_RULES = [
  'mediaType "short_video": the reel is a story of 15 to 30 seconds. videoScriptScenes[0].overlayTextAr is the hook, on screen in the first 2 seconds: at most 7 words, a question she recognises, a "wait, look", a daily dilemma or a short list, never the product name alone. videoScriptScenes[1].overlayTextAr names her desire or problem in at most 8 words. The later scenes show the piece, its colours, the fabric, the real price and the call to action. All voiceoverAr lines together are ONE flowing spoken script read by one woman in one take: natural spoken Egyptian Arabic in the feminine, each line one short sentence of at most 10 words. The voice never says the price (no numbers, no "جنيه", no "سعره" in any voiceoverAr line); the price is shown on screen only (overlayTextAr of the price scene). The last voiceoverAr line is exactly "اطلبي من الموقع أو تواصلي معانا على واتساب". Never mention payment.',
  'headlineAr is printed big on the post picture with one word in gold: 3 to 6 strong words that stop the scroll (a desire, a question or a bold look promise), not a plain product label.',
  'hookFormulas, when present, are proven opening shapes for this audience: use one of them as the shape of the first line, in fresh words.',
  'competitorWinningPatterns, when present, are what went viral for competitors (openings, formats, angles, what the comments ask). Reuse the patterns, never their words, names, links, prices or offers, and skip anything listed under avoid.',
].join('\n');

/**
 * What went viral for the project's competitors (intel/competitorRadar.ts, built by the radar job).
 * Optional: imported by name at run time, so copy still works without the radar or before it ran.
 */
async function competitorPatterns(projectId: string | undefined, projectSlug: string | undefined): Promise<Record<string, unknown> | undefined> {
  const id = projectId || projectSlug;
  if (!id) return undefined;
  try {
    const modulePath = '../intel/competitorRadar.js';
    const radar = (await import(modulePath)) as { getWinningPatterns?: (id: string) => Promise<unknown> };
    const patterns = (await radar.getWinningPatterns?.(id)) as Record<string, unknown> | null | undefined;
    if (!patterns || typeof patterns !== 'object') return undefined;
    const list = (key: string, max: number) => (Array.isArray(patterns[key]) ? (patterns[key] as unknown[]).slice(0, max) : undefined);
    const hooks = list('hooks', 5)?.map((h) => (h && typeof h === 'object' ? { text: String((h as Record<string, unknown>).text ?? ''), why: String((h as Record<string, unknown>).why ?? '') } : { text: String(h), why: '' }));
    const picked = {
      hooks: hooks?.filter((h) => h.text),
      formats: list('formats', 4),
      angles: list('angles', 5),
      commentThemes: list('commentThemes', 5),
      ideas: list('ideas', 5),
      avoid: list('avoid', 5),
    };
    return Object.values(picked).some((v) => v && v.length) ? picked : undefined;
  } catch {
    return undefined;
  }
}

/** Published hashtags are Arabic only: Latin ones are dropped, and too few left makes the copy unusable. */
function arabicHashtags(tags: string[]): string[] {
  const arabic = tags
    .map((tag) => `#${tag.replace(/^#+/, '').trim().replace(/\s+/g, '_')}`)
    .filter((tag) => !/[A-Za-z]/.test(tag) && /[\u0600-\u06FF]/.test(tag));
  if (arabic.length < 2) throw new UnusableOutputError('"hashtags" had fewer than two Arabic hashtags');
  return arabic;
}

function readScenes(value: unknown): VideoScriptScene[] {
  const scenes = (Array.isArray(value) ? value : [])
    .filter((scene): scene is Record<string, unknown> => Boolean(scene) && typeof scene === 'object')
    .slice(0, 8)
    .map((scene, index) => ({
      sceneNumber: index + 1,
      durationSeconds: Math.min(8, Math.max(1.5, Number(scene.durationSeconds) || 3)),
      visualDescription: String(scene.visualDescription ?? '').trim(),
      overlayTextAr: String(scene.overlayTextAr ?? '').trim(),
      overlayTextEn: String(scene.overlayTextEn ?? '').trim(),
      voiceoverAr: String(scene.voiceoverAr ?? '').trim(),
    }))
    .filter((scene) => scene.overlayTextAr || scene.overlayTextEn);
  if (scenes.length < 2) throw new UnusableOutputError('"videoScriptScenes" was incomplete');
  return scenes;
}

/** The project's online store (projects.store_url): captions may link to it and quote its prices, nothing else. */
async function projectStore(req: { projectId?: string; projectSlug?: string }): Promise<{ storeUrl?: string; catalog: StoreCatalog | null }> {
  if (!req.projectId && !req.projectSlug) return { catalog: null };
  const [row] = await query(
    `SELECT id, store_url FROM projects WHERE ${req.projectId ? 'id::text = $1' : 'slug = $1'}`,
    [req.projectId ?? req.projectSlug]
  ).catch(() => []);
  const storeUrl = storeOrigin(row?.store_url) ?? undefined;
  return { storeUrl, catalog: storeUrl ? await catalogFor(storeUrl, row?.id) : null };
}

function validateCopy(value: Record<string, unknown>, price: string | undefined, storeUrl?: string): CopyDraft {
  const draft: CopyDraft = {
    title: requireText(value, 'title', 140),
    headlineAr: requireText(value, 'headlineAr', 90),
    captionAr: requireText(value, 'captionAr', 2000),
    captionEn: requireText(value, 'captionEn', 2000),
    hashtags: arabicHashtags(requireTextList(value, 'hashtags', 12)),
    imagePrompt: requireText(value, 'imagePrompt', 1500),
    videoScriptScenes: readScenes(value.videoScriptScenes),
    ctaText: requireText(value, 'ctaText', 90),
  };
  const published = [
    draft.title,
    draft.headlineAr,
    draft.captionAr,
    draft.captionEn,
    draft.ctaText,
    ...draft.videoScriptScenes.flatMap((scene) => [scene.overlayTextAr, scene.overlayTextEn, scene.voiceoverAr ?? '']),
  ].join('\n');
  if (inventsPrice(published, price)) {
    throw new UnusableOutputError('the copy quoted a price or discount that is not in publicPriceSummary');
  }
  // Links: only the project's own store (and none at all without one).
  const links = foreignLinks(published, storeUrl ?? null);
  if (links.length) throw new UnusableOutputError(`the copy contained a link outside the store: ${links[0]}`);
  return draft;
}

interface CopyJob {
  req: (CopyGenerationRequest | CopyRegenerationRequest) & ProductExtras;
  name: string;
  task: string;
  extra: Record<string, unknown>;
  replacedTitle?: string;
}

async function writeCopy({ req, name, task, extra, replacedTitle }: CopyJob): Promise<CopyGenerationResponse> {
  const platform: Platform = req.platform ?? 'instagram';
  const mediaType: MediaType = req.mediaType ?? 'image';
  const { storeUrl, catalog } = await projectStore(req);
  const price = usablePriceSummary(req.publicPriceSummary) ?? usablePriceSummary(derivePriceSummary(catalog));
  const product = req.product;
  const women = isModestFashion(`${req.projectSlug ?? ''} ${req.projectName ?? ''} ${req.projectNameAr ?? ''} ${req.industry ?? ''}`);
  // The piece's own catalogue price may be quoted too.
  const productPrice = product?.priceEgp ? `${Math.round(product.priceEgp)} جنيه` : '';
  const allowedAmounts = [price ?? '', catalogAmounts(catalog), productPrice].join('\n');
  const base = { projectSlug: req.projectSlug || 'pocket-pager', platform, mediaType };
  const storeRule = storeUrl
    ? `\nThe project sells on its online store (storeUrl). A caption may end with the store link or the exact url of the product it shows (storeProducts), and may quote that product's price from storeProducts. No other links.`
    : '';

  const patterns = await competitorPatterns(req.projectId, req.projectSlug);
  const live = await generateJson({
    name,
    system: `${COPY_RULES}\n${REEL_RULES}\n\n${task}${storeRule}`,
    input: {
      projectName: req.projectName || 'Pocket Pager',
      projectNameAr: req.projectNameAr,
      industry: req.industry || 'QR order alerts for cafés and restaurants in Egypt',
      platform,
      mediaType,
      tone: req.tone,
      publicPriceSummary: price,
      brandVoiceRules: req.brandVoiceRules,
      styleReferences: req.styleReferences?.length ? req.styleReferences : undefined,
      winningHookFromPastPosts: req.autoLearnedBestHook,
      upcomingSeason: req.upcomingSeason,
      ...(storeUrl
        ? {
            storeUrl,
            storeProducts: catalog?.products.filter((p) => p.available).slice(0, 12).map((p) => ({
              name: p.name,
              price: p.priceEgp === p.maxPriceEgp ? `${money(p.priceEgp)} جنيه` : `من ${money(p.priceEgp)} لـ${money(p.maxPriceEgp)} جنيه`,
              url: p.url,
            })),
          }
        : {}),
      ...(product ? { product } : {}),
      ...(women ? { audience: 'women', hookFormulas: HOOK_FORMULAS } : {}),
      ...(patterns ? { competitorWinningPatterns: patterns } : {}),
      ...extra,
    },
    schema: COPY_SCHEMA,
    effort: 'medium',
    timeoutMs: 120_000,
    validate: (value) => {
      const draft = validateCopy(value, allowedAmounts, storeUrl);
      if (women && CALL_WORDS.test(`${draft.captionAr}\n${draft.ctaText}`)) {
        throw new UnusableOutputError('the copy asked for a call; WhatsApp is the only way to order');
      }
      return draft;
    },
  });

  if (live) {
    const { captionAr } = live.data;
    // A caption quoting one package only would hide the others, so the full summary follows.
    const onlyThePiece = Boolean(productPrice) && priceAmounts(captionAr).every((amount) => productPrice.startsWith(`${amount} `));
    const incomplete = price && !onlyThePiece && priceAmounts(captionAr).length > 0 && !statesPrice(captionAr, price);
    return {
      ...base,
      ...live.data,
      captionAr: incomplete ? `${captionAr}\n\nالسعر: ${price}` : captionAr,
      mode: 'live',
      model: live.model,
      notes: 'Written by AI from the project data.',
    };
  }
  return {
    ...base,
    ...draftFromTemplate(req, replacedTitle),
    mode: 'demo',
    model: TEMPLATE_MODEL,
    notes: 'Ready-made template: AI demo mode is on, or no AI provider answered.',
  };
}

export function generateSocialPostCopy(req: CopyGenerationRequest & ProductExtras): Promise<CopyGenerationResponse> {
  return writeCopy({
    req,
    name: 'social copy',
    task: 'Write one new post.',
    extra: {
      topic: req.topic,
      ctaTarget: req.ctaTarget || 'WhatsApp',
    },
  });
}

export async function regenerateSocialPostCopy(req: CopyRegenerationRequest & ProductExtras): Promise<CopyGenerationResponse> {
  const feedback = req.feedback?.trim();
  const result = await writeCopy({
    req,
    name: 'copy regeneration',
    task: 'The owner wants to replace previousPost. Write a clearly different one: another hook, another situation, another visual. Apply ownerFeedback, but never quote the feedback itself in the post.',
    extra: {
      previousPost: { title: req.originalTitle, caption: req.originalCaption },
      ownerFeedback: feedback || 'Try a fresher angle.',
    },
    replacedTitle: req.originalTitle,
  });
  return {
    ...result,
    regeneratedFromTitle: req.originalTitle,
    ...(feedback ? { appliedFeedback: feedback } : {}),
    notes:
      result.mode === 'demo' && feedback
        ? `${result.notes} A template cannot apply your note; edit the text or turn on an AI provider.`
        : result.notes,
  };
}
