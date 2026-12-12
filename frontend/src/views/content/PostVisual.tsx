import { useState } from 'react';
import { Download, Image as ImageIcon, Play } from 'lucide-react';
import type { ContentPost, Project } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { cx } from '../../lib/format';
import { accentOf, artPalette, brandMark } from './brandPalette';

/** Poster type scales with the artwork (cqi), so one layout works at any width. */
function headlineSize(text: string): string {
  const longestWord = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  const byLength = text.length <= 14 ? 19 : text.length <= 30 ? 15 : text.length <= 48 ? 12 : 9.5;
  return `${Math.min(byLength, 120 / longestWord)}cqi`;
}

/** First letter of the brand, skipping the Arabic article: the same rule as the drawn posters. */
const initialOf = (name: string) => {
  const word = name.trim().split(/\s+/)[0] ?? '';
  return [...(word.startsWith('ال') && word.length > 3 ? word.slice(2) : word)][0] ?? '•';
};

/** The post drawn with the project's brand kit, until the real image or video exists. Same layout as the poster. */
export function DraftArt({ headline, cta, isVideo, project, brandName, failed, label }: {
  headline: string;
  cta?: string;
  isVideo: boolean;
  project?: Pick<Project, 'brandColor' | 'brandAccent' | 'brandStyle'>;
  brandName: string;
  failed?: boolean;
  label?: string;
}) {
  const color = project?.brandColor ?? '';
  const p = artPalette(color, project?.brandStyle);
  const button = brandMark(p.kind === 'solid' ? '#111111' : color);
  return (
    <div className={cx('absolute inset-x-0 top-0 flex flex-col overflow-hidden p-[7cqi] text-end', failed ? 'bottom-8' : 'bottom-0')} style={{ background: p.bg, color: p.ink }}>
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-[2.5cqi]">
          <span className="flex size-[9cqi] shrink-0 items-center justify-center rounded-[2.5cqi] text-[5cqi] font-bold" style={button}>{initialOf(brandName)}</span>
          <span className="min-w-0 truncate text-[max(0.75rem,4.4cqi)] font-bold" dir="auto">{brandName}</span>
        </span>
        {label && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[max(0.6875rem,3.4cqi)] opacity-80">
            {isVideo && <Play className="size-[1em] fill-current" aria-hidden />}
            {label}
          </span>
        )}
      </div>
      <p dir="auto" className="mt-[6cqi] font-bold leading-[1.15] [overflow-wrap:anywhere]" style={{ fontSize: headlineSize(headline) }}>{headline}</p>
      <span className="mt-[4cqi] block h-[1.6cqi] w-[16cqi] rounded-full" style={{ background: accentOf(color, project?.brandAccent) }} aria-hidden="true" />
      {cta && (
        <span className="mt-auto inline-flex max-w-full self-start rounded-full px-[5cqi] py-[2.4cqi] text-[max(0.6875rem,3.8cqi)] font-bold" style={button}>
          <span className="truncate">{cta}</span>
        </span>
      )}
    </div>
  );
}

/**
 * The post as it will look. Real media when it exists (with a drawn fallback if it fails to load),
 * otherwise a draft in the brand colour. `thumb` is a decorative list thumbnail.
 */
export function PostVisual({ post, thumb, className }: { post: ContentPost; thumb?: boolean; className?: string }) {
  const { state, projectName, tr } = useOrbit();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [square, setSquare] = useState(false);
  const project = state.projects.find((p) => p.id === post.projectId);
  const brandColor = project?.brandColor ?? '';
  const isReel = post.mediaType === 'short_video';
  const src = post.assetUrl && post.assetUrl !== failedUrl ? post.assetUrl : null;
  const fail = () => setFailedUrl(post.assetUrl ?? null);

  if (thumb) {
    const p = artPalette(brandColor, project?.brandStyle);
    const I = isReel ? Play : ImageIcon;
    return (
      <span
        aria-hidden="true"
        className={cx('relative flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md', className)}
        style={{ background: p.bg, color: p.ink2 }}
      >
        {src && !isReel && <img src={src} alt="" loading="lazy" onError={fail} className="absolute inset-0 size-full object-cover" />}
        {src && isReel && <video key={src} src={`${src}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} onError={fail} className="absolute inset-0 size-full object-cover" />}
        {!src && <I className="size-4" />}
      </span>
    );
  }

  return (
    <div className={cx('@container relative w-full overflow-hidden bg-raised', isReel ? 'aspect-[9/16]' : square && src ? 'aspect-square' : 'aspect-[4/5]', className)}>
      {src && isReel ? (
        <video key={src} src={src} controls playsInline preload="metadata" onError={fail} aria-label={post.title} className="absolute inset-0 size-full object-contain" />
      ) : src ? (
        <img
          src={src}
          alt={post.visualHeadline || post.title}
          onError={fail}
          onLoad={(e) => setSquare(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight > 0.9)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <DraftArt
          headline={post.visualHeadline || post.title}
          cta={post.ctaText}
          isVideo={isReel}
          project={project}
          brandName={projectName(post.projectId)}
          failed={Boolean(post.assetUrl)}
          label={
            post.assetUrl
              ? isReel ? tr('Draft video', 'فيديو مبدئي') : tr('Draft picture', 'صورة مبدئية')
              : isReel ? tr('Video on its way', 'الفيديو بيتجهز…') : tr('Picture on its way', 'الصورة بتتجهز…')
          }
        />
      )}
      {post.assetUrl && !src && (
        <p role="status" className="absolute inset-x-0 bottom-0 h-8 truncate bg-raised px-3 py-2 text-xs text-ink-2">
          {tr('The finished file could not be loaded.', 'الملف النهائي مش راضي يفتح.')}
        </p>
      )}
    </div>
  );
}

/** Saves the finished picture or video, ready to post or to use in an ad as it is. */
export function DownloadMedia({ post, className }: { post: ContentPost; className?: string }) {
  const { tr } = useOrbit();
  if (!post.assetUrl) return null;
  const isReel = post.mediaType === 'short_video';
  const file = post.assetUrl.split('?')[0].split('/').pop() || (isReel ? 'video.mp4' : 'post.jpg');
  return (
    <a
      href={post.assetUrl}
      download={file}
      className={cx('inline-flex h-11 items-center justify-center gap-2 rounded-full bg-raised px-5 text-[0.9375rem] font-medium text-ink transition-colors hover:bg-hover active:scale-[0.97]', className)}
    >
      <Download className="size-4" aria-hidden />
      {isReel ? tr('Download the video', 'نزّل الفيديو') : tr('Download the picture', 'نزّل الصورة')}
    </a>
  );
}
