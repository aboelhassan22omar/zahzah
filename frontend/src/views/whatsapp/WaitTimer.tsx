import { Clock } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { cx, fmtDuration, minutesSince } from '../../lib/format';
import { useNow } from './hooks';
import { SLA_MINUTES } from './leadLabels';

/** How long a customer has waited, in words. Turns red by itself after 15 minutes. */
export function WaitTimer({ since, className }: { since: string; className?: string }) {
  const { tr, locale } = useOrbit();
  const minutes = minutesSince(since, useNow());
  const late = minutes > SLA_MINUTES;
  const wait = fmtDuration(minutes, locale);
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-sm font-medium tnum', late ? 'text-bad' : 'text-warn', className)}>
      <Clock className="size-4 shrink-0" aria-hidden />
      {minutes < 1
        ? tr('Just wrote to you', 'لسه باعت دلوقتي')
        : late
          ? tr(`Late: waiting ${wait}`, `اتأخرت عليه، مستني بقاله ${wait}`)
          : tr(`Waiting ${wait}`, `مستني بقاله ${wait}`)}
    </span>
  );
}
