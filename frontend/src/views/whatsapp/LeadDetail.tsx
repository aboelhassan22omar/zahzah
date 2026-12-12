import type { ReactNode } from 'react';
import { Check, ChevronDown, MessageCircle } from 'lucide-react';
import type { LeadStatus, WhatsAppLead } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { Button, Field, Select } from '../../ui';
import { PLATFORM_NAME, PlatformMark } from '../../ui/PlatformMark';
import { cx, fmtDateTime, minutesSince, waLink } from '../../lib/format';
import { Bubble } from './Bubble';
import { useNow } from './hooks';
import { HANDLED_BY, LEAD_STATUS, LEAD_STATUSES, MENU_CHOICE, SLA_MINUTES, dealClosed, sentMenuNumber } from './leadLabels';
import { WaitTimer } from './WaitTimer';

/** Every control for the same customer shares one pending key. */
function useLeadStatus(lead: WhatsAppLead) {
  const { run, isPending, tr } = useOrbit();
  const key = `lead-status:${lead.id}`;
  const save = (status: LeadStatus, success: string) => run((r) => r.updateLeadStatus(lead.id, status), { key, success });
  const setStatus = (s: LeadStatus) => save(s, tr(`Saved: ${LEAD_STATUS[s].en}`, `اتحفظ: ${LEAD_STATUS[s].ar}`));
  /** Takes the customer off the waiting list. Someone already past "we talked" keeps their status. */
  const answered = () =>
    save(
      lead.status === 'demo_booked' || lead.status === 'won' ? lead.status : 'contacted',
      tr(`Done, you replied to ${lead.customerName}`, `تمام، رديت على ⁨${lead.customerName}⁩`),
    );
  return { setStatus, answered, saving: isPending(key) };
}

/** Opens WhatsApp, plus "I replied" while the customer waits. `quiet` when another button on screen is the next one to press. */
export function LeadActions({ lead, quiet, className }: { lead: WhatsAppLead; quiet?: boolean; className?: string }) {
  const { tr } = useOrbit();
  const { answered, saving } = useLeadStatus(lead);
  // Messenger and Instagram customers have no phone: their chat is in the page inbox.
  const meta = /^(messenger|instagram):/.exec(lead.phone)?.[1];
  const href = meta ? (meta === 'instagram' ? 'https://www.instagram.com/direct/inbox/' : 'https://business.facebook.com/latest/inbox/all') : waLink(lead.phone);
  return (
    <div className={cx('flex gap-2', className)}>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={cx(
          'inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-control px-4.5 text-[0.9375rem] transition-colors active:translate-y-px',
          quiet ? 'border border-line-strong bg-surface font-medium text-ink hover:bg-hover' : 'bg-accent font-semibold text-on-accent hover:bg-accent-hover',
        )}
      >
        <MessageCircle className="size-4" aria-hidden />
        {lead.needsHuman ? tr('Reply', 'رد عليه') : meta ? tr('Open the chat', meta === 'instagram' ? 'افتح الشات على إنستجرام' : 'افتح الشات على ماسنجر') : tr('Message on WhatsApp', 'كلمه على واتساب')}
      </a>
      {lead.needsHuman && (
        <Button
          variant="ghost"
          icon={Check}
          loading={saving}
          className="flex-1"
          // A fast second click must not land on the next person once this one leaves the list.
          onClick={(e) => e.detail < 2 && void answered()}
        >
          {tr('I replied', 'رديت عليه')}
        </Button>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="mt-0.5 break-words text-base">{children}</dd>
    </div>
  );
}

const Phone = ({ value }: { value: string }) => <span dir="ltr" className="tnum">{value}</span>;

/** Why this person needs the owner. Turns red by itself when the wait passes the limit. */
function WaitNotice({ lead }: { lead: WhatsAppLead }) {
  const { tr } = useOrbit();
  const late = minutesSince(lead.createdAt, useNow()) > SLA_MINUTES;
  return (
    <div className={cx('rounded-control px-4 py-3', late ? 'bg-bad-soft' : 'bg-warn-soft')}>
      <WaitTimer since={lead.createdAt} />
      <p className="mt-1"><bdi>{lead.humanReason || tr('They asked for a person.', 'طلب يكلم حد.')}</bdi></p>
    </div>
  );
}

/** Everything about one customer except name and actions, which belong to the drawer around it. */
export function LeadDetail({ lead }: { lead: WhatsAppLead }) {
  const { state, tr, locale } = useOrbit();
  const { setStatus, saving } = useLeadStatus(lead);
  const ad = state.campaigns.find((c) => c.id === lead.adCampaignId);
  const project = state.projects.find((p) => p.id === lead.projectId);
  const when = fmtDateTime(lead.createdAt, locale);

  return (
    <div className="space-y-6">
      {lead.needsHuman && <WaitNotice lead={lead} />}
      {dealClosed(lead) && (
        <p className="flex items-center gap-2 rounded-control bg-good-soft px-4 py-3 font-medium text-good">
          <Check className="size-4 shrink-0" aria-hidden />
          {lead.status === 'won' ? tr('Bought from you', 'اشترى منك') : tr('Agreed to buy', 'وافق يشتري')}
        </p>
      )}

      <section aria-label={tr('Conversation', 'الكلام اللي دار')} className="space-y-4">
        <Bubble from="customer" meta={<span className="tnum">{sentMenuNumber(lead) ? `${MENU_CHOICE[lead.menuSelection][locale]} · ${when}` : when}</span>}>{lead.lastMessage}</Bubble>
        {lead.aiReplySummary && <Bubble from="us" meta={tr('In short, what we answered', 'ملخص الرد اللي وصله')}>{lead.aiReplySummary}</Bubble>}
      </section>

      <div className="space-y-5 border-t border-line pt-5">
        <dl>
          <Fact label={tr('Where they came from', 'جالك منين؟')}>
            {ad ? (
              <>
                <span className="flex items-center gap-1.5">
                  <PlatformMark platform={ad.platform} locale={locale} className="text-ink-2" />
                  {tr(`An ad on ${PLATFORM_NAME[ad.platform].en}`, `من إعلان على ${PLATFORM_NAME[ad.platform].ar}`)}
                </span>
                <span className="mt-0.5 block text-sm text-ink-2"><bdi>{ad.campaignName}</bdi></span>
              </>
            ) : (
              <bdi>{lead.sourceAdName || tr('Messaged you directly', 'كلمك على طول')}</bdi>
            )}
          </Fact>
        </dl>
        <Field label={tr('Where are you with them?', 'وصلت معاه لإيه؟')}>
          {(a11y) => (
            <Select {...a11y} value={lead.status} disabled={saving} aria-busy={saving || undefined} onChange={(e) => void setStatus(e.target.value as LeadStatus)}>
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS[s][locale]}</option>)}
            </Select>
          )}
        </Field>
      </div>

      <details className="group border-t border-line pt-2">
        <summary className="flex h-11 list-none items-center gap-2 font-medium text-accent-ink [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          {tr('More details', 'تفاصيل أكتر')}
        </summary>
        <dl className="space-y-4 pt-2">
          <Fact label={tr('What they wanted', 'كان عايز إيه')}>{MENU_CHOICE[lead.menuSelection][locale]}</Fact>
          <Fact label={tr('Who answered', 'مين رد عليه')}>{HANDLED_BY[lead.handledBy][locale]}</Fact>
          {lead.needsHuman && project?.escalationPhone && (
            <Fact label={tr('We alert you on', 'بننبهك على رقم')}><Phone value={project.escalationPhone} /></Fact>
          )}
          {lead.dealReady && (
            <Fact label={tr('We told you about the sale on', 'بلغناك بالبيعة على رقم')}>
              {lead.dealAlertSentTo ? <Phone value={lead.dealAlertSentTo} /> : tr('No alert was sent', 'ما اتبعتش تنبيه')}
            </Fact>
          )}
        </dl>
      </details>
    </div>
  );
}
