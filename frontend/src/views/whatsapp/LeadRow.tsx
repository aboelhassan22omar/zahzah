import { Check, ChevronLeft } from 'lucide-react';
import type { WhatsAppLead } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { Badge } from '../../ui';
import { cx } from '../../lib/format';
import { LeadActions } from './LeadDetail';
import { LEAD_STATUS, ago, dealClosed, said } from './leadLabels';
import { WaitTimer } from './WaitTimer';

/** Customer text truncates at its own end (dir=auto) but still lines up with the interface edge. */
const useEdge = () => (useOrbit().isAr ? 'text-right' : 'text-left');

const ROW = 'flex w-full items-center gap-3 px-4 text-start transition-colors hover:bg-raised focus-visible:outline-offset-[-2px] sm:px-5';
const Chevron = () => <ChevronLeft className="size-5 shrink-0 text-ink-3 ltr:-scale-x-100" aria-hidden />;

/** Someone who needs a person: who, how long, what they said, and the button. */
export function WaitingRow({ lead, first, onOpen }: { lead: WhatsAppLead; first: boolean; onOpen: () => void }) {
  const { project, projectName, locale } = useOrbit();
  const edge = useEdge();
  return (
    <li>
      <button type="button" onClick={onOpen} className={cx(ROW, 'pb-3 pt-4')}>
        <span className="min-w-0 flex-1">
          <span dir="auto" className={cx('block text-base font-semibold leading-snug', edge)}>{lead.customerName}</span>
          <WaitTimer since={lead.createdAt} className="mt-1" />
          <span dir="auto" className={cx('mt-1 line-clamp-2 text-base leading-[1.8]', edge)}>{said(lead, locale)}</span>
          {!project && <span className="mt-1 block text-sm text-ink-3">{projectName(lead.projectId)}</span>}
        </span>
        <Chevron />
      </button>
      <LeadActions lead={lead} quiet={!first} className="px-4 pb-4 sm:px-5" />
    </li>
  );
}

export function LeadRow({ lead, onOpen }: { lead: WhatsAppLead; onOpen: () => void }) {
  const { project, projectName, tr, locale } = useOrbit();
  const edge = useEdge();
  return (
    <li>
      <button type="button" onClick={onOpen} className={cx(ROW, 'py-3.5')}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-3">
            <span dir="auto" className={cx('min-w-0 truncate text-base font-medium', edge)}>{lead.customerName}</span>
            {lead.needsHuman ? (
              <Badge tone="warn">{tr('Waiting for you', 'مستنيك')}</Badge>
            ) : dealClosed(lead) ? (
              <Badge tone="good" icon={Check}>{lead.status === 'won' ? LEAD_STATUS.won[locale] : tr('Agreed to buy', 'وافق يشتري')}</Badge>
            ) : (
              <span className="shrink-0 text-sm text-ink-2">{LEAD_STATUS[lead.status][locale]}</span>
            )}
          </span>
          <span dir="auto" className={cx('mt-0.5 block truncate leading-[1.9] text-ink-2', edge)}>{said(lead, locale)}</span>
          <span className="mt-0.5 block text-sm text-ink-3 tnum">{[ago(lead.createdAt, locale), !project && projectName(lead.projectId)].filter(Boolean).join(' · ')}</span>
        </span>
        <Chevron />
      </button>
    </li>
  );
}
