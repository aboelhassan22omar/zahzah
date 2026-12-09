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
import { draftFromTemplate, type CopyDraft } from './copyTemplates.js';
import { inventsPrice, priceAmounts, statesPrice, usablePriceSummary } from './pricing.js';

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
  'styleReferences, when present, are notes the owner wrote about posts and videos whose look they like: follow that mood, colours, framing and pace in the image prompt and the video scenes. They describe a look, not facts: never copy claims from them into the post.',
].join('\n');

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

function validateCopy(value: Record<string, unknown>, price: string | undefined): CopyDraft {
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
  return draft;
}

interface CopyJob {
  req: CopyGenerationRequest | CopyRegenerationRequest;
  name: string;
  task: string;
  extra: Record<string, unknown>;
  replacedTitle?: string;
}

async function writeCopy({ req, name, task, extra, replacedTitle }: CopyJob): Promise<CopyGenerationResponse> {
  const platform: Platform = req.platform ?? 'instagram';
  const mediaType: MediaType = req.mediaType ?? 'image';
  const price = usablePriceSummary(req.publicPriceSummary);
  const base = { projectSlug: req.projectSlug || 'pocket-pager', platform, mediaType };

  const live = await generateJson({
    name,
    system: `${COPY_RULES}\n\n${task}`,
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
      ...extra,
    },
    schema: COPY_SCHEMA,
    effort: 'medium',
    timeoutMs: 120_000,
    validate: (value) => validateCopy(value, price),
  });

  if (live) {
    const { captionAr } = live.data;
    // A caption quoting one package only would hide the others, so the full summary follows.
    const incomplete = price && priceAmounts(captionAr).length > 0 && !statesPrice(captionAr, price);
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

export function generateSocialPostCopy(req: CopyGenerationRequest): Promise<CopyGenerationResponse> {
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

export async function regenerateSocialPostCopy(req: CopyRegenerationRequest): Promise<CopyGenerationResponse> {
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
