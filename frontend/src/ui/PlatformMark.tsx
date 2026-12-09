import type { Platform } from '../types/domain';
import { cx } from '../lib/format';

const PATHS: Record<Platform, string> = {
  facebook: 'M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1Z',
  instagram: 'M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Zm0 2a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3H8Zm4 2.8a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4Zm0 2a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Zm4.6-3.5a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Z',
  tiktok: 'M16.2 3c.3 2.2 1.6 3.6 3.8 3.8v2.7c-1.4.1-2.6-.4-3.8-1.1v6.1c0 5-5.5 7.6-9.1 5.2-3.7-2.5-2.5-8.9 2.7-9.3v2.9c-.4.1-.9.2-1.3.3-1.2.4-1.9 1.200-1.7 2.500.3 2.200 4.200 2.700 4.200-1.400V3h3.200Z',
};

export const PLATFORM_NAME: Record<Platform, { en: string; ar: string }> = {
  facebook: { en: 'Facebook', ar: 'فيسبوك' },
  instagram: { en: 'Instagram', ar: 'إنستجرام' },
  tiktok: { en: 'TikTok', ar: 'تيك توك' },
};

/** Platform glyph, optionally with its name. Monochrome on purpose: colour is reserved for state. */
export function PlatformMark({ platform, locale, withName, className }: { platform: Platform; locale: 'en' | 'ar'; withName?: boolean; className?: string }) {
  const name = PLATFORM_NAME[platform][locale];
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="currentColor" fillRule="evenodd" role={withName ? undefined : 'img'} aria-label={withName ? undefined : name} aria-hidden={withName || undefined}>
        <path d={PATHS[platform]} />
      </svg>
      {withName && name}
    </span>
  );
}
