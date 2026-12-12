import { generateSocialPostCopy, regenerateSocialPostCopy } from '../claude/claudeService.js';
import { styleNotesFor } from './library.js';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../routes/http.js';
import { normalizeHashtags } from '../routes/validate.js';
import type { CopyGenerationResponse, UpcomingSeason, VideoScriptScene } from '../types/index.js';
import { countReadyDays, mapProject } from './bootstrap.js';
import type { Platform, Project } from './domain.js';
import { fashionAdCopy, queueRender, type CopyWithProduct } from './media.js';
import { ORDER_CTA } from '../media/adRules.js';
import { planDayFor, type PlanItem } from '../brain/ownerFiles.js';
import { brandKitFor, isFashionKit } from '../media/brandKit.js';
import { copyFacts, findProductIn, productCatalog, type ProductCopyFacts, type ProductFacts } from '../media/productSource.js';
import { findProject, insertNotification } from './mutations.js';
import { daysBetween, upcomingSeasons } from './seasons.js';
import { countAr } from './arabic.js';
import { addDays, cairoDay, cairoHour } from './time.js';

/**
 * Content is prepared 7 days ahead: the first run fills the week, then each day adds the day 7 days
 * later (Saturday makes next Saturday). Same window as workflow 01's "Find Missing Days".
 */
const MAX_DAYS_AHEAD = 7;
/** Later than this there is no point in filling today. */
const LAST_HOUR_FOR_TODAY = 18;
const MAX_VARIANT_ATTEMPTS = 5;
/** Posts this close to an event already lead up to it. */
const SEASON_LEAD_IN_DAYS = 2;

interface Slot {
  platform: Platform;
  mediaType: 'image' | 'short_video';
  time: string; // Africa/Cairo
}

// Workflow 01 publishes at 10:00, 15:00 and 20:00 Cairo.
const IMAGE_SLOTS: Slot[] = [
  { platform: 'facebook', mediaType: 'image', time: '10:00' },
  { platform: 'instagram', mediaType: 'image', time: '15:00' },
  { platform: 'facebook', mediaType: 'image', time: '20:00' },
  { platform: 'instagram', mediaType: 'image', time: '10:00' },
  { platform: 'facebook', mediaType: 'image', time: '15:00' },
];
const VIDEO_SLOTS: Slot[] = [
  { platform: 'tiktok', mediaType: 'short_video', time: '20:00' },
  { platform: 'instagram', mediaType: 'short_video', time: '20:00' },
  { platform: 'tiktok', mediaType: 'short_video', time: '15:00' },
];

const ANGLES = [
  'A concrete problem the customer has today and how it disappears',
  'A short how-it-works walkthrough',
  'An honest comparison with the old way of doing it',
  'A real-life peak-hour moment in an Egyptian venue',
  'An answer to a common question before buying',
  'A practical tip the audience can use immediately',
  'What it costs and what is included, using the public price text only',
];

/** Angles for modest-fashion projects: one real piece per post, a different reason to want it each time. */
const FASHION_ANGLES = [
  'Hook with a question she recognises (looking for a calm, modest and elegant look), then reveal the piece',
  'Pattern interrupt ("wait, look at this first"), then the piece and its calm colours',
  'The daily dilemma of what to wear that is modest and chic, solved by this piece',
  'Who it is for (work, university, outings, the niqab wearer), shown on the real piece',
  'Its calm colours: help her pick the one that suits her outfit',
  'A close look at the real fabric and finish, then the real price',
  'Short list: three things that matter in a khimar or niqab (cover, fabric, colour), answered by this piece',
];

/**
 * A fashion project's real pieces, for the content plan to rotate through (store first, then the
 * baked catalogue). Empty for other businesses, or when nothing answers.
 */
async function projectProducts(project: Project): Promise<ProductFacts[]> {
  const kit = brandKitFor({ slug: project.slug, name: project.nameAr || project.name, industry: project.industry });
  if (!isFashionKit(kit)) return [];
  const storeUrl = (project as Project & { storeUrl?: string | null }).storeUrl ?? undefined;
  return productCatalog(kit, storeUrl).catch(() => []);
}

function projectContext(project: Project) {
  return {
    projectId: project.id,
    projectSlug: project.slug,
    projectName: project.name,
    projectNameAr: project.nameAr,
    industry: project.industry,
    brandColor: project.brandColor,
    publicPriceSummary: project.publicPriceSummary,
    brandVoiceRules: project.brandVoiceRules,
    autoLearnedBestHook: project.autoLearnedBestHook,
  };
}

/**
 * The event a post for this day should speak to. The queue runs a week ahead, so season content is
 * written about a week before it is published. A holiday colours the whole day; a long season
 * (Ramadan, Sahel) or the weekly rush only its last post, so the feed does not repeat itself.
 */
export function seasonFor(day: string, isLastSlot: boolean): UpcomingSeason | undefined {
  const near = upcomingSeasons(day).filter((s) => s.start <= (s.weekly ? day : addDays(day, SEASON_LEAD_IN_DAYS)));
  const length = (s: (typeof near)[number]) => daysBetween(s.start, s.end);
  const holiday = near.find((s) => !s.weekly && length(s) < 7);
  const season = holiday ?? (isLastSlot ? (near.find((s) => !s.weekly) ?? near[0]) : undefined);
  if (!season) return undefined;
  const article = season.weekly || season.id.startsWith('sahel') ? 'the ' : '';
  return { nameEn: article + season.title, nameAr: season.titleAr, startsOn: season.start, idea: season.theme };
}

/** "0-3s: what is seen", the format the storyboard preview uses. */
function storyboard(scenes: VideoScriptScene[]): string[] {
  let start = 0;
  return scenes.map((scene) => {
    const end = start + scene.durationSeconds;
    const line = `${start}-${end}s: ${scene.visualDescription}`;
    start = end;
    return line;
  });
}

function copyColumns(copy: CopyGenerationResponse, isVideo: boolean) {
  return {
    title: copy.title,
    // Published text is Arabic only; the English draft stays out of the post.
    caption: copy.captionAr,
    hashtags: normalizeHashtags(copy.hashtags),
    ctaText: copy.ctaText,
    visualHeadline: copy.headlineAr || copy.title,
    visualStyle: isVideo ? 'فيديو طولي' : 'صورة البوست',
    videoDurationSec: isVideo ? Math.round(copy.videoScriptScenes.reduce((sum, s) => sum + s.durationSeconds, 0)) : null,
    videoScenes: isVideo ? storyboard(copy.videoScriptScenes) : null,
  };
}

/** Newest first. */
async function recentTitles(projectId: string): Promise<string[]> {
  return (await recentPosts(projectId)).map((r) => r.title);
}

async function recentPosts(projectId: string): Promise<Array<{ title: string; caption: string }>> {
  return query(
    'SELECT title, caption FROM content_posts WHERE project_id = $1 ORDER BY scheduled_for DESC NULLS LAST LIMIT 30',
    [projectId]
  );
}

async function writeFreshCopy(
  project: Project,
  slot: Slot,
  used: string[],
  angle: string,
  upcomingSeason: UpcomingSeason | undefined,
  product?: ProductCopyFacts
): Promise<CopyWithProduct> {
  const request = {
    ...projectContext(project),
    ...(product ? { product } : {}),
    styleReferences: await styleNotesFor(project.id),
    platform: slot.platform,
    mediaType: slot.mediaType,
    upcomingSeason,
  };
  let copy = await generateSocialPostCopy({
    ...request,
    topic: used.length > 0 ? `${angle}. Use a different idea from these recent posts: ${used.slice(0, 12).join(' | ')}` : angle,
  });
  // Offline templates are few: ask for alternatives instead of repeating one.
  for (let attempt = 0; attempt < MAX_VARIANT_ATTEMPTS && used.includes(copy.title); attempt += 1) {
    copy = await regenerateSocialPostCopy({ ...request, originalTitle: copy.title, originalCaption: copy.captionAr });
  }
  // The render shows the same piece the text talks about.
  return product ? { ...copy, product } : copy;
}

/** First Cairo day, from today on, that has no posts yet. */
async function firstEmptyDay(projectId: string): Promise<string> {
  const rows = await query(
    `SELECT DISTINCT to_char(scheduled_for AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS day
     FROM content_posts WHERE project_id = $1 AND status <> 'failed' AND scheduled_for > NOW() - INTERVAL '2 days'`,
    [projectId]
  );
  const filled = new Set(rows.map((r) => r.day));
  const today = cairoDay();
  for (let offset = cairoHour() < LAST_HOUR_FOR_TODAY ? 0 : 1; offset <= MAX_DAYS_AHEAD; offset += 1) {
    const day = addDays(today, offset);
    if (!filled.has(day)) return day;
  }
  throw new HttpError(409, `The queue is already full for the next ${MAX_DAYS_AHEAD} days.`, {
    ar: `كل الأيام جاهزة لحد ${MAX_DAYS_AHEAD} يوم قدام.`,
  });
}

const dailyTotal = (p: Project) => p.dailyPostsTarget + p.dailyVideosTarget;

async function projectWithEmptiestBuffer(): Promise<Project> {
  const [rows, ready] = await Promise.all([
    query("SELECT * FROM projects WHERE status = 'active' ORDER BY created_at, id"),
    countReadyDays(),
  ]);
  const candidates = rows.map(mapProject).filter((p) => dailyTotal(p) > 0);
  if (candidates.length === 0) throw new HttpError(409, 'No active project has a daily posts or videos target.', { ar: 'مفيش مشروع شغال ليه عدد بوستات أو فيديوهات في اليوم.' });
  return candidates.reduce((best, p) => ((ready[p.id] ?? 0) < (ready[best.id] ?? 0) ? p : best));
}

const generating = new Set<string>();

/** Fills the next empty day of the queue; every new post waits for the owner's review. */
export async function generateNextDay(idOrSlug: string): Promise<string[]> {
  const project = idOrSlug === 'all' ? await projectWithEmptiestBuffer() : await findProject(idOrSlug);
  if (dailyTotal(project) === 0) {
    throw new HttpError(409, 'The daily posts and videos targets of this project are both 0.', { ar: 'عدد البوستات والفيديوهات في اليوم للمشروع ده صفر.' });
  }
  // Two clicks (or a click and the n8n schedule) must not fill the same day twice.
  if (generating.has(project.id)) {
    throw new HttpError(409, `A new day is already being generated for ${project.name}.`, {
      ar: `في يوم جديد بيتجهز دلوقتي لـ ${project.nameAr || project.name}.`,
    });
  }
  generating.add(project.id);
  try {
    return await fillDay(project, await firstEmptyDay(project.id));
  } finally {
    generating.delete(project.id);
  }
}

/** A plan item as post copy, or undefined when its piece is gone or its price changed. */
function plannedCopy(project: Project, slot: Slot, item: PlanItem, products: ProductFacts[]): CopyWithProduct | undefined {
  const piece = products.find((p) => p.slug === item.productSlug);
  if (!piece) return undefined;
  if (item.priceEgp !== undefined && piece.priceEgp !== undefined && item.priceEgp !== piece.priceEgp) return undefined;
  const isVideo = slot.mediaType === 'short_video';
  const scenes: VideoScriptScene[] = isVideo
    ? item.scenes.slice(0, 10).map((scene, index) => ({
        sceneNumber: index + 1,
        durationSeconds: scene.seconds,
        visualDescription: scene.visual,
        overlayTextAr: scene.onScreen,
        overlayTextEn: '',
        voiceoverAr: scene.voiceover,
      }))
    : [];
  if (isVideo && scenes.length < 2) return undefined;
  const headline = item.headline.split('..')[0].trim() || item.headline;
  return {
    mode: 'live',
    model: 'owner-plan',
    projectSlug: project.slug,
    platform: slot.platform,
    mediaType: slot.mediaType,
    title: item.headline,
    headlineAr: isVideo ? item.hook || headline : headline,
    captionAr: item.caption,
    captionEn: '',
    hashtags: item.hashtags,
    imagePrompt: '',
    videoScriptScenes: scenes,
    ctaText: ORDER_CTA,
    product: copyFacts(piece),
  };
}

async function fillDay(project: Project, day: string): Promise<string[]> {
  const slots = [
    ...IMAGE_SLOTS.slice(0, project.dailyPostsTarget),
    ...VIDEO_SLOTS.slice(0, project.dailyVideosTarget),
  ];
  const recent = await recentPosts(project.id);
  const used = recent.map((r) => r.title);
  // A plan item is skipped only when the same text went out recently (one piece may have several items).
  const usedCaptions = new Set(recent.map((r) => r.caption));
  const dayNumber = Math.floor(Date.parse(day) / 86_400_000);
  const copies: CopyWithProduct[] = [];
  // Fashion projects: every post is about one real piece, and the plan walks through all of them.
  const products = await projectProducts(project);
  // The owner's 7-day plan (brain/<slug>.plan.json), when there is one: its hooks, image text and
  // scenes go out as written, as long as the piece and its price still match the live catalogue.
  const planDay = products.length ? planDayFor(project.slug, day) : undefined;
  let planPost = 0;
  for (const [i, slot] of slots.entries()) {
    const planned = planDay && (slot.mediaType === 'short_video' ? planDay.reel : planDay.posts[planPost++]);
    const fromPlan = planned && plannedCopy(project, slot, planned, products);
    if (fromPlan && !usedCaptions.has(fromPlan.captionAr)) {
      usedCaptions.add(fromPlan.captionAr);
      used.unshift(fromPlan.title);
      copies.push(fromPlan);
      continue;
    }
    const angles = products.length ? FASHION_ANGLES : ANGLES;
    const angle = angles[(dayNumber * slots.length + i) % angles.length];
    const piece = products.length ? products[(dayNumber * slots.length + i) % products.length] : undefined;
    const copy = await writeFreshCopy(project, slot, used, angle, seasonFor(day, i === slots.length - 1), piece && copyFacts(piece));
    used.unshift(copy.title);
    copies.push(copy);
  }

  // Fashion ads never mention payment and all end on the one call to action (owner, 2026-12-12).
  if (products.length) copies.splice(0, copies.length, ...copies.map(fashionAdCopy));
  const ids = await withTransaction(async (tx) => {
    const created: string[] = [];
    for (const [i, slot] of slots.entries()) {
      const isVideo = slot.mediaType === 'short_video';
      const c = copyColumns(copies[i], isVideo);
      const { rows } = await tx.query(
        `INSERT INTO content_posts (
           project_id, platform, media_type, title, caption, hashtags, cta_text, generator_stack,
           status, approval_status, scheduled_for, visual_headline, visual_style, video_duration_sec, video_scenes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled', 'pending_review',
                   ($9::date + $10::time) AT TIME ZONE 'Africa/Cairo', $11, $12, $13, $14)
         RETURNING id`,
        [
          project.id, slot.platform, slot.mediaType, c.title, c.caption, c.hashtags, c.ctaText,
          isVideo ? 'Claude + FFmpeg' : 'Claude + Gemini',
          day, slot.time, c.visualHeadline, c.visualStyle, c.videoDurationSec, c.videoScenes,
        ]
      );
      created.push(rows[0].id);
    }
    await insertNotification(tx, {
      projectId: project.id,
      type: 'buffer_ready',
      title: `New day ready for review (${day}): ${project.name}`,
      titleAr: `يوم جديد جاهز تراجعه (${day}): ${project.nameAr || project.name}`,
      message: `Added ${project.dailyPostsTarget} image posts and ${project.dailyVideosTarget} short videos for ${day}. They publish only after you approve them.`,
      messageAr: `جهزنا ${countAr(project.dailyPostsTarget, 'بوست واحد', 'بوستين', 'بوستات', 'بوست')} و${countAr(project.dailyVideosTarget, 'فيديو واحد', 'فيديوهين', 'فيديوهات', 'فيديو')} ليوم ${day}. مش هينزلوا غير لما توافق.`,
      targetTab: 'content-monitor',
    });
    return created;
  });
  ids.forEach((id, i) => queueRender(id, copies[i]));
  return ids;
}

/** Replaces copy and visual of a queued post. It always goes back to pending review. */
export async function regeneratePost(postId: string, feedback: string | undefined): Promise<void> {
  // While 'regenerating' the post cannot be published, approved or edited.
  const post = await withTransaction(async (tx) => {
    const { rows } = await tx.query('SELECT * FROM content_posts WHERE id = $1 FOR UPDATE', [postId]);
    if (!rows[0]) throw new HttpError(404, 'Post not found.', { ar: 'البوست ده مبقاش موجود.' });
    if (rows[0].status === 'published') throw new HttpError(409, 'This post is already published.', { ar: 'البوست ده نزل خلاص.' });
    if (rows[0].approval_status === 'regenerating') throw new HttpError(409, 'This post is already being regenerated.', { ar: 'البوست ده بيتعمل من جديد دلوقتي.' });
    await tx.query(`UPDATE content_posts SET approval_status = 'regenerating' WHERE id = $1`, [postId]);
    return rows[0];
  });

  try {
    const project = await findProject(post.project_id);
    const isVideo = post.media_type === 'short_video';
    const products = await projectProducts(project);
    const piece = products.length ? findProductIn(`${post.title}\n${post.caption}`, products) : undefined;
    const request = {
      ...projectContext(project),
      ...(piece ? { product: copyFacts(piece) } : {}),
      styleReferences: await styleNotesFor(project.id),
      platform: post.platform as Platform,
      mediaType: isVideo ? ('short_video' as const) : ('image' as const),
      originalTitle: post.title as string,
      originalCaption: post.caption as string,
      upcomingSeason: post.scheduled_for ? seasonFor(cairoDay(post.scheduled_for), isVideo) : undefined,
      feedback,
    };
    const used = await recentTitles(project.id);
    let copy = await regenerateSocialPostCopy(request);
    for (let attempt = 0; attempt < MAX_VARIANT_ATTEMPTS && used.includes(copy.title); attempt += 1) {
      copy = await regenerateSocialPostCopy({ ...request, originalTitle: copy.title });
    }
    if (products.length) copy = fashionAdCopy(copy);
    const c = copyColumns(copy, isVideo);
    const kind = isVideo ? { en: 'short video', ar: 'الفيديو' } : { en: 'image post', ar: 'البوست' };

    await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE content_posts
         SET title = $2, caption = $3, hashtags = $4, cta_text = $5, visual_headline = $6, visual_style = $7,
             video_duration_sec = $8, video_scenes = $9, revision_note = $10, asset_url = NULL,
             status = 'scheduled', approval_status = 'pending_review', copy_version = copy_version + 1
         WHERE id = $1`,
        [
          postId, c.title, c.caption, c.hashtags, c.ctaText, c.visualHeadline, c.visualStyle,
          c.videoDurationSec, c.videoScenes, feedback || 'Fresh AI hook & caption generated',
        ]
      );
      await insertNotification(tx, {
        projectId: project.id,
        type: 'content_regenerated',
        title: `AI Regenerated: ${c.title.slice(0, 60)}`,
        titleAr: `${kind.ar} اتعمل من جديد: ${project.nameAr || project.name}`,
        message: feedback
          ? `Updated the ${kind.en} based on your note ("${feedback}"). Ready for review.`
          : `New text, hashtags and visual angle for the ${kind.en} on ${post.platform}. Ready for review.`,
        messageAr: feedback
          ? `غيّرنا ${kind.ar} زي ما قلت ("${feedback}"). جاهز تشوفه.`
          : `${kind.ar} ليه كلام وهاشتاجات وشكل جديد. جاهز تشوفه.`,
        targetTab: 'content-monitor',
      });
    });
    const withProduct: CopyWithProduct = piece ? { ...copy, product: copyFacts(piece) } : copy;
    queueRender(postId, withProduct);
  } catch (err) {
    // The old copy is untouched, but the owner asked for a change: it needs a new look before publishing.
    await query(
      `UPDATE content_posts SET approval_status = 'pending_review' WHERE id = $1 AND approval_status = 'regenerating'`,
      [postId]
    ).catch(() => undefined);
    throw err;
  }
}
