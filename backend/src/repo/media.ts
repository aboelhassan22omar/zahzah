import { getPool, query } from '../db/pool.js';
import { generateBrandImage } from '../gemini/geminiImageService.js';
import type { CopyGenerationResponse } from '../types/index.js';
import { buildShortVideo } from '../video/videoBuilderService.js';
import { insertNotification } from './mutations.js';

/** Renders run one after another: FFmpeg already uses every core. */
let renderChain: Promise<void> = Promise.resolve();
const queued = new Set<string>();

/** Draws every unpublished post that has no image or video yet (after a restart, or after its text changed). */
export async function renderMissingAssets(): Promise<number> {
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

async function renderPost(postId: string, copy?: CopyGenerationResponse): Promise<void> {
  const [post] = await query(
    `SELECT c.*, p.slug, COALESCE(NULLIF(p.name_ar, ''), p.name) AS project_name, p.brand_color, p.industry,
            p.brand_accent, p.brand_style, p.ig_account_id, p.tiktok_handle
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
  let assetUrl = '';
  let durationSeconds: number | null = null;
  try {
    if (isVideo) {
      const video = await buildShortVideo({
        ...brand,
        title: post.title,
        captionText: copy?.captionAr ?? post.caption.split('\n\n')[0],
        ctaText: post.cta_text ?? undefined,
        scenes: copy?.videoScriptScenes.length ? copy.videoScriptScenes : undefined,
        durationSeconds: copy ? undefined : (post.video_duration_sec ?? undefined),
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
      });
      // JPEG is the one format every publishing API accepts.
      assetUrl = image.jpegPublicUrl || image.publicUrl;
    }
  } catch (err) {
    console.error(`[media] post ${postId}:`, err);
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
  await insertNotification(getPool(), {
    projectId: post.project_id,
    type: 'content_regenerated',
    title: `No ${kind.en} yet: ${post.title.slice(0, 60)}`,
    titleAr: `لم يتم إنشاء ${kind.ar}: ${post.title.slice(0, 60)}`,
    message: `The text is saved, but the ${kind.en} could not be created. Approve or regenerate the post to try again.`,
    messageAr: `النص محفوظ، لكن تعذر إنشاء ${kind.ar}. اعتمد المنشور أو أعد توليده للمحاولة مرة أخرى.`,
    targetTab: 'content-monitor',
  });
}
