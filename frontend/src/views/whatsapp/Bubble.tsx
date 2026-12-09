import type { ReactNode } from 'react';
import { cx } from '../../lib/format';

/** One chat message. The customer sits at the start edge, our reply at the end edge. */
export function Bubble({ from, meta, children }: { from: 'customer' | 'us'; meta?: ReactNode; children: ReactNode }) {
  const us = from === 'us';
  return (
    <div className={cx('flex max-w-[min(34rem,88%)] flex-col', us ? 'ms-auto items-end' : 'me-auto items-start')}>
      <div dir="auto" className={cx('min-w-0 max-w-full whitespace-pre-wrap break-words rounded-panel px-3.5 py-2.5 text-ink', us ? 'bg-accent-soft' : 'bg-raised')}>
        {children}
      </div>
      {meta && <p className="mt-1 text-sm text-ink-3">{meta}</p>}
    </div>
  );
}
