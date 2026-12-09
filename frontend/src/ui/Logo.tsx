import { cx } from '../lib/format';

/** زهزه ("it's blooming"): four white petals on a red tile, black at the heart. Same drawing as public/zahzah.svg. */
export function Mark({ className = 'size-9', bare }: { className?: string; /** No tile, for use on red. */ bare?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      {!bare && <rect width="40" height="40" rx="11" fill="#e0141e" />}
      <g fill="#fff">
        <ellipse cx="20" cy="12.6" rx="5.2" ry="7" />
        <ellipse cx="20" cy="27.4" rx="5.2" ry="7" />
        <ellipse cx="12.6" cy="20" rx="7" ry="5.2" />
        <ellipse cx="27.4" cy="20" rx="7" ry="5.2" />
      </g>
      <circle cx="20" cy="20" r="4.2" fill="#000" />
    </svg>
  );
}

export function Logo({ className, bare }: { className?: string; bare?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <Mark bare={bare} />
      <span lang="ar" className="font-display text-[1.375rem] font-extrabold leading-none">زهزه</span>
    </span>
  );
}
