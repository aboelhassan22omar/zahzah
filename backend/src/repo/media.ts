import { getPool, query } from '../db/pool.js';
import { generateBrandImage } from '../gemini/geminiImageService.js';
import type { CopyGenerationResponse } from '../types/index.js';
import { buildShortVideo, VoiceUnavailableError } from '../video/videoBuilderService.js';
import { insertNotification } from './mutations.js';
import { brandKitFor, isFashionKit, storeOrigin, type BrandKit } from '../media/brandKit.js';
import { chooseLayout, layoutFits, type FashionLayout, type Promises } from '../media/fashionPoster.js';
import { ORDER_CTA, withoutPayment, withoutSpokenPrice } from '../media/adRules.js';
import {
  adColoursOnly,
  studioShotsOnly,
  bakedCatalog,
  chooseProduct,
  productCatalog,
  productShots,
  storePromises,
  type ProductCopyFacts,
  type ProductFacts,
  type Shot,
} from '../media/productSource.js';

/** Copy as the content engine hands it over: with the real product the post is about. */
export type CopyWithProduct = CopyGenerationResponse & { product?: ProductCopyFacts };

function hashOf(value: string): number {
  let h = 2166136261;
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** Promises printed only when both the brand folder and (when it answers) the store confirm them. */
async function confirmedPromises(kit: BrandKit, origin: string | undefined): Promise<Promises | undefined> {
  const own = kit.assets?.store;
  if (!own) return undefined;
  const live = await storePromises(origin);
  return {
    shipsToAllGovernorates: own.shipsToAllGovernorates && (live?.shipsToAllGovernorates ?? true),
  };
}

/**
 * The real piece a fashion post shows, with its pictures: the store's own studio pictures, then the
 * baked catalogue (the same studio pictures). Undefined for other kinds of business.
 * Library photos are never used here (owner, 2026-12-12): the real photos «على الطبيعة» are only sent by
 * the WhatsApp bot when a customer asks for them, never put in a post, poster, reel, story or ad.
 */
export async function productForPost(params: {
  kit: BrandKit;
  projectId: string;
  storeUrl?: string;
  text: string;
  preferSlug?: string;
  seed: string;
  maxShots?: number;
}): Promise<{ product: ProductFacts; shots: Shot[]; promises?: Promises; origin?: string } | undefined> {
  if (!isFashionKit(params.kit)) return undefined;
  const origin = storeOrigin(params.storeUrl) ?? params.kit.assets?.store?.origin;
  const catalog = await productCatalog(params.kit, origin);
  const choice = chooseProduct({ catalog, textValue: params.text, preferSlug: params.preferSlug, rotation: hashOf(params.seed) });
  let shots = choice ? await productShots(choice, origin, params.maxShots ?? 9) : [];
  let product = choice?.product;
  // A fashion post is never drawn without the real piece: when the store's pictures did not come,
  // the brand's own baked catalogue (always in the image) gives the picture.
  if (shots.length === 0) {
    const baked = adColoursOnly(bakedCatalog(params.kit), params.kit.assets?.adColours ?? []);
    const fallback = chooseProduct({ catalog: baked, textValue: params.text, preferSlug: params.preferSlug ?? product?.slug, rotation: hashOf(params.seed) });
    if (fallback) {
      shots = await productShots(fallback, undefined, params.maxShots ?? 9);
      product = fallback.product;
    }
  }
  // Belt and braces: nothing from the media folder (library uploads, real photos) ever reaches a picture.
  shots = studioShotsOnly(shots);
  if (!product || shots.length === 0) return undefined;
  return { product, shots, promises: await confirmedPromises(params.kit, origin), origin };
}

/**
 * Which poster a fashion post gets: the ad layouts (offer: huge real price; hook: tilted headline)
 * come up most, the catalogue layouts in between, so a feed never repeats one look.
 */
const LAYOUT_ROTATION: readonly FashionLayout[] = ['offer', 'hook', 'window', 'offer', 'colours', 'hook', 'trust'];

export function layoutForPost(seed: number, product: ProductFacts, shots: Shot[], promises?: Promises): FashionLayout {
  const wanted = LAYOUT_ROTATION[Math.abs(seed) % LAYOUT_ROTATION.length];
  return layoutFits(wanted, product, shots, promises) ? wanted : chooseLayout(seed, product, shots, promises);
}

/**
 * The look or the wording of fashion posts and reels changed. Waiting posts of fashion projects that
 * still carry an older picture or video are drawn again, once per version.
 * v6 (owner, 2026-12-12, second round): studio pictures only (never the real photos), the price shown
 * on screen but never said, and one call to action «اطلبي من الموقع أو تواصلي معانا على واتساب»
 * spoken last and on the button. Payment is never mentioned.
 * v7 (owner, 2026-12-12, third round): no price in the video at all, neither said nor shown.
 */
const RENDERER_VERSION = 'fashion-media-v7-2026-12-12-no-price-in-reels';
const OLD_CTA = /اطلبي(?:ه|ها)? (?:دلوقتي )?من الموقع أو (?:ابعتيلنا )?على واتساب/gu;

/** A fashion caption as it may go out now: no payment, the one call to action. */
export function currentFashionCaption(caption: string): string {
  return withoutPayment(caption).replace(OLD_CTA, ORDER_CTA);
}

/** Fashion copy as it may go out: caption, call to action and every reel line without payment. */
export function fashionAdCopy<T extends CopyGenerationResponse>(copy: T): T {
  const line = (value: string | undefined) => (value ? withoutPayment(value) : value);
  return {
    ...copy,
    captionAr: currentFashionCaption(copy.captionAr),
    headlineAr: line(copy.headlineAr) ?? copy.headlineAr,
    ctaText: ORDER_CTA,
    videoScriptScenes: (copy.videoScriptScenes ?? []).map((scene) => ({
      ...scene,
      overlayTextAr: line(scene.overlayTextAr) ?? '',
      ...(scene.voiceoverAr ? { voiceoverAr: withoutSpokenPrice(line(scene.voiceoverAr) ?? '') } : {}),
      visualDescription: line(scene.visualDescription) ?? '',
    })),
  };
}

async function redrawOutdatedFashionMedia(): Promise<void> {
  const [{ done }] = await query(`SELECT EXISTS (SELECT 1 FROM data_migrations WHERE id = $1) AS done`, [RENDERER_VERSION]);
  if (done) return;
  const projects = await query(`SELECT id, slug, COALESCE(NULLIF(name_ar, ''), name) AS name, industry FROM projects`);
  const fashion = projects.filter((p) => isFashionKit(brandKitFor({ slug: p.slug, name: p.name, industry: p.industry ?? undefined }))).map((p) => p.id);
  if (fashion.length > 0) {
    const waiting = await query(
      `SELECT id, caption, cta_text FROM content_posts WHERE project_id = ANY($1::uuid[]) AND status <> 'published'`,
      [fashion]
    );
    let reworded = 0;
    for (const post of waiting) {
      const caption = currentFashionCaption(String(post.caption ?? ''));
      const cta = post.cta_text == null ? null : withoutPayment(String(post.cta_text)).replace(OLD_CTA, ORDER_CTA) || ORDER_CTA;
      if (caption === post.caption && cta === post.cta_text) continue;
      await query(`UPDATE content_posts SET caption = $2, cta_text = $3 WHERE id = $1 AND status <> 'published'`, [post.id, caption, cta]);
      reworded += 1;
    }
    if (reworded) console.log(`[media] ${reworded} waiting fashion posts: payment wording removed, new call to action`);
    const cleared = await query(
      `UPDATE content_posts SET asset_url = NULL
       WHERE project_id = ANY($1::uuid[]) AND status <> 'published' AND asset_url IS NOT NULL RETURNING id`,
      [fashion]
    );
    if (cleared.length) console.log(`[media] ${cleared.length} waiting fashion posts get the new pictures and videos`);
  }
  await query(`INSERT INTO data_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`, [RENDERER_VERSION]);
}

/** Renders run one after another: FFmpeg already uses every core. */
let renderChain: Promise<void> = Promise.resolve();
const queued = new Set<string>();

/** Draws every unpublished post that has no image or video yet (after a restart, or after its text changed). */
export async function renderMissingAssets(): Promise<number> {
  await redrawOutdatedFashionMedia().catch((err) => console.error('[media] could not mark old fashion pictures:', err));
  const rows = await query(`SELECT id FROM content_posts WHERE asset_url IS NULL AND status <> 'published' ORDER BY scheduled_for`);
  for (const row of rows) queueRender(row.id);
  return rows.length;
}

export function whenRendersFinish(): Promise<void> {
  return renderChain;
}

/**
 * Creates the image or video of a saved post in the background and stores its URL.
 * The copy is already safe in the database; a failed render only leaves a notification.
 */
export function queueRender(postId: string, copy?: CopyGenerationResponse): void {
  // New copy always renders; a plain "asset missing" request is dropped while a render is waiting.
  if (!copy && queued.has(postId)) return;
  queued.add(postId);
  renderChain = renderChain
    .then(() => renderPost(postId, copy))
    .catch((err) => console.error(`[media] render of post ${postId} failed:`, err))
    .finally(() => queued.delete(postId));
}

const voiceNotified = new Set<string>();
let voiceRetry: NodeJS.Timeout | undefined;
const VOICE_RETRY_MS = 3 * 60 * 60_000;

/** The free TTS quota comes back: reels that had no voice are drawn again in a few hours. */
function retryVoicelessReelsLater(): void {
  if (voiceRetry) return;
  voiceRetry = setTimeout(() => {
    voiceRetry = undefined;
    void renderMissingAssets().catch((err) => console.error('[media] voice retry:', err));
  }, VOICE_RETRY_MS);
  voiceRetry.unref();
}

async function renderPost(postId: string, copy?: CopyGenerationResponse): Promise<void> {
  // store_url is read through to_jsonb: it may not exist yet in every database.
  const [post] = await query(
    `SELECT c.*, p.slug, COALESCE(NULLIF(p.name_ar, ''), p.name) AS project_name, p.brand_color, p.industry,
            p.brand_accent, p.brand_style, p.ig_account_id, p.tiktok_handle, to_jsonb(p) ->> 'store_url' AS store_url
     FROM content_posts c JOIN projects p ON p.id = c.project_id WHERE c.id = $1`,
    [postId]
  );
  if (!post || post.status === 'published') return;

  const isVideo = post.media_type === 'short_video';
  // The project's brand kit: every image and video of the project looks the same way.
  const handle = [post.ig_account_id, post.tiktok_handle].find((h) => typeof h === 'string' && /^@[\w.]{2,40}$/.test(h.trim()));
  const brand = {
    projectSlug: post.slug as string,
    projectName: post.project_name as string,
    brandColor: post.brand_color as string,
    brandAccent: (post.brand_accent as string | null) ?? undefined,
    brandStyle: (post.brand_style as 'flood' | 'deep' | 'paper' | null) ?? undefined,
    brandHandle: handle?.trim(),
  };
  const kit = brandKitFor({
    slug: brand.projectSlug,
    name: brand.projectName,
    color: brand.brandColor,
    accent: brand.brandAccent,
    style: brand.brandStyle,
    handle: brand.brandHandle,
    industry: post.industry ?? undefined,
  });
  const piece = await productForPost({
    kit,
    projectId: post.project_id,
    storeUrl: post.store_url ?? undefined,
    text: `${post.title}\n${post.caption ?? ''}`,
    preferSlug: (copy as CopyWithProduct | undefined)?.product?.slug,
    seed: String(postId),
    maxShots: isVideo ? 5 : 9,
  }).catch((err) => {
    console.error(`[media] post ${postId}: no product pictures:`, err);
    return undefined;
  });
  let assetUrl = '';
  let durationSeconds: number | null = null;
  let waitsForVoice = false;
  try {
    if (isVideo) {
      const video = await buildShortVideo({
        ...brand,
        title: post.title,
        captionText: copy?.captionAr ?? post.caption.split('\n\n')[0],
        ctaText: post.cta_text ?? undefined,
        scenes: copy?.videoScriptScenes.length ? copy.videoScriptScenes : undefined,
        durationSeconds: copy ? undefined : (post.video_duration_sec ?? undefined),
        ...(piece && piece.shots.length > 0
          ? {
              fashion: {
                kit,
                product: piece.product,
                shots: piece.shots,
                promises: piece.promises,
                // The copy's first two scenes are the hook and the desire; without copy, the headline.
                hook: copy?.videoScriptScenes[0]?.overlayTextAr || post.visual_headline || undefined,
                desire: copy?.videoScriptScenes[1]?.overlayTextAr,
                voice: copy?.videoScriptScenes.slice(0, 2).map((scene) => scene.voiceoverAr ?? '').filter(Boolean),
                seed: hashOf(`${postId}|story`),
              },
            }
          : {}),
      });
      assetUrl = video.publicUrl;
      durationSeconds = Math.round(video.durationSeconds);
    } else {
      const headline = copy?.headlineAr || post.visual_headline || post.title;
      const image = await generateBrandImage({
        ...brand,
        industry: post.industry,
        prompt: copy?.imagePrompt ?? `${post.title}. Style: ${post.visual_style ?? 'clean brand visual'}`,
        aspectRatio: post.platform === 'instagram' ? '4:5' : '1:1',
        headline,
        subheadline: headline === post.title ? undefined : post.title,
        ctaText: post.cta_text ?? undefined,
        ...(isFashionKit(kit)
          ? {
              fashion: {
                kit,
                product: piece?.product,
                shots: piece?.shots ?? [],
                promises: piece?.promises,
                layout: piece ? layoutForPost(hashOf(`${postId}|layout`), piece.product, piece.shots, piece.promises) : 'window',
              },
            }
          : {}),
      });
      // JPEG is the one format every publishing API accepts.
      assetUrl = image.jpegPublicUrl || image.publicUrl;
    }
  } catch (err) {
    if (err instanceof VoiceUnavailableError) {
      waitsForVoice = true;
      console.warn(`[media] post ${postId}: ${err.message}`);
      retryVoicelessReelsLater();
    } else {
      console.error(`[media] post ${postId}:`, err);
    }
  }

  if (assetUrl) {
    // copy_version: a regeneration that happened meanwhile makes this render outdated.
    await query(
      `UPDATE content_posts SET asset_url = $3, video_duration_sec = COALESCE($4, video_duration_sec)
       WHERE id = $1 AND copy_version = $2 AND status <> 'published'`,
      [postId, post.copy_version, assetUrl, durationSeconds]
    );
    return;
  }
  const kind = isVideo ? { en: 'video', ar: 'الفيديو' } : { en: 'image', ar: 'الصورة' };
  // A reel waiting for its voice is tried again on its own; the owner hears about it once.
  if (waitsForVoice && voiceNotified.has(postId)) return;
  if (waitsForVoice) voiceNotified.add(postId);
  await insertNotification(getPool(), {
    projectId: post.project_id,
    type: 'content_regenerated',
    title: `No ${kind.en} yet: ${post.title.slice(0, 60)}`,
    titleAr: `لم يتم إنشاء ${kind.ar}: ${post.title.slice(0, 60)}`,
    message: waitsForVoice
      ? 'The text is saved. The free voice-over quota is used up for now, so the reel is not sent out mute: it is made again automatically in a few hours.'
      : `The text is saved, but the ${kind.en} could not be created. Approve or regenerate the post to try again.`,
    messageAr: waitsForVoice
      ? 'النص محفوظ. حصة الصوت المجانية خلصت مؤقتاً، فالفيديو مش هيتنشر من غير صوت: هيتعمل تاني تلقائياً بعد كام ساعة.'
      : `النص محفوظ، لكن تعذر إنشاء ${kind.ar}. اعتمد المنشور أو أعد توليده للمحاولة مرة أخرى.`,
    targetTab: 'content-monitor',
  });
}
