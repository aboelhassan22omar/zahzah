import { useState } from 'react';
import { CircleCheck, ListFilter, MessageCircle, MessagesSquare, Search } from 'lucide-react';
import type { LeadStatus, MenuSelection, WhatsAppLead } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { Button, EmptyState, Field, Input, Modal, PageHeader, Panel, Select } from '../ui';
import { cx } from '../lib/format';
import { LeadActions, LeadDetail } from './whatsapp/LeadDetail';
import { LEAD_STATUS, LEAD_STATUSES, MENU_CHOICE, dealClosed, said } from './whatsapp/leadLabels';
import { LeadRow, WaitingRow } from './whatsapp/LeadRow';
import { ReplyTester } from './whatsapp/ReplyTester';
import { StoreOrders } from './whatsapp/StoreOrders';
import { BotSwitch } from './whatsapp/BotSwitch';

const FIRST_WAITING = 5;
const FIRST_PAGE = 10;
const NEXT_PAGE = 30;
const digits = (s: string) => s.replace(/\D/g, '');

export default function WhatsAppLeadsView() {
  const { state, inScope, project, projectName, tr } = useOrbit();
  const [openId, setOpenId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [allWaiting, setAllWaiting] = useState(false);

  const leads = inScope(state.leads);
  const orders = inScope(state.storeOrders ?? []);
  const waiting = leads.filter((l) => l.needsHuman).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const shown = allWaiting ? waiting : waiting.slice(0, FIRST_WAITING);
  const open = leads.find((l) => l.id === openId);

  return (
    <>
      <PageHeader
        title={tr('Customers', 'العملاء')}
        description="كل اللي كلموك على واتساب. اللي محتاجك ترد عليه بنفسك هتلاقيه فوق."
        actions={<Button icon={MessagesSquare} onClick={() => setTesting(true)}>{tr('Try the auto-reply', 'جرّب الرد التلقائي')}</Button>}
      />

      <BotSwitch />

      {leads.length === 0 && orders.length === 0 ? (
        <Panel flush>
          <EmptyState icon={MessageCircle} title={tr('No customers yet', 'لسه مفيش عملاء')}>
            {tr('Anyone who messages you on WhatsApp shows up here.', 'أي حد يكلمك على واتساب هتلاقيه هنا.')}
          </EmptyState>
        </Panel>
      ) : (
        <div className={cx('grid grid-cols-1 items-start gap-6', waiting.length > 0 && 'xl:grid-cols-2')}>
          {waiting.length > 0 ? (
            <Panel
              flush
              title={
                <span className="flex items-center gap-2">
                  {tr('Waiting for you', 'مستنيينك')}
                  <span className="min-w-6 rounded-full bg-accent px-1.5 text-center text-sm text-on-accent tnum">{waiting.length}</span>
                </span>
              }
            >
              <ul className="divide-y divide-line">
                {shown.map((l, i) => <WaitingRow key={l.id} lead={l} first={i === 0} onOpen={() => setOpenId(l.id)} />)}
              </ul>
              {waiting.length > shown.length && (
                <div className="border-t border-line p-4">
                  <Button className="w-full" onClick={() => setAllWaiting(true)}>{tr(`Show the other ${waiting.length - shown.length}`, `وريني الباقي (${waiting.length - shown.length})`)}</Button>
                </div>
              )}
            </Panel>
          ) : (
            <p className="panel flex items-center gap-3 px-5 py-4 text-base font-medium">
              <CircleCheck className="size-5 shrink-0 text-good" aria-hidden />
              {tr('Nobody is waiting for you.', 'كله تمام، محدش مستنيك.')}
            </p>
          )}
          <Everyone leads={leads} onOpen={setOpenId} />
        </div>
      )}
      <StoreOrders orders={orders} />

      {open && (
        <Modal
          side="end"
          title={`\u2068${open.customerName}\u2069`}
          description={
            <>
              <span dir="ltr" className="tnum">{open.phone}</span>
              {!project && <> · {projectName(open.projectId)}</>}
            </>
          }
          closeLabel={tr('Close', 'اقفل')}
          onClose={() => setOpenId(null)}
          footer={<LeadActions lead={open} className="w-full" />}
        >
          <LeadDetail key={open.id} lead={open} />
        </Modal>
      )}
      {testing && <ReplyTester onClose={() => setTesting(false)} />}
    </>
  );
}

type Who = 'all' | 'waiting' | 'deal' | LeadStatus;

/** The whole list, newest first, with a search box. Filters stay folded until asked for. */
function Everyone({ leads, onOpen }: { leads: WhatsAppLead[]; onOpen: (id: string) => void }) {
  const { tr, locale } = useOrbit();
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [who, setWho] = useState<Who>('all');
  const [menu, setMenu] = useState<'all' | MenuSelection>('all');
  const [limit, setLimit] = useState(FIRST_PAGE);

  const q = query.trim().toLowerCase();
  // "010 1234" should find +20101234...
  const qDigits = /^[\d\s+()-]+$/.test(q) ? digits(q).replace(/^0+/, '') : '';
  const matches = leads
    .filter(
      (l) =>
        (who === 'all' || (who === 'waiting' ? l.needsHuman : who === 'deal' ? dealClosed(l) : l.status === who)) &&
        (menu === 'all' || l.menuSelection === menu) &&
        (!q ||
          [l.customerName, l.lastMessage, said(l, locale), l.sourceAdName, l.humanReason ?? ''].some((s) => s.toLowerCase().includes(q)) ||
          (qDigits !== '' && digits(l.phone).includes(qDigits))),
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const active = Number(who !== 'all') + Number(menu !== 'all');

  const clear = () => {
    setQuery('');
    setWho('all');
    setMenu('all');
  };

  return (
    <Panel flush title={tr('All customers', 'كل العملاء')}>
      <div role="search" className="space-y-4 border-b border-line px-4 py-4 sm:px-5">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input
              type="search"
              aria-label={tr('Search customers', 'دوّر على عميل')}
              placeholder={tr('Name or number', 'دوّر باسم أو رقم')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ paddingInlineStart: '2.25rem' }}
            />
          </div>
          <Button icon={ListFilter} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
            {tr('Filter', 'فلتر')}{active > 0 && ` (${active})`}
          </Button>
        </div>
        {filtersOpen && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr('Who to show', 'أوريك مين؟')}>
              {(a11y) => (
                <Select {...a11y} value={who} onChange={(e) => setWho(e.target.value as Who)}>
                  <option value="all">{tr('Everyone', 'كل الناس')}</option>
                  <option value="waiting">{tr('Waiting for me', 'اللي مستنييني')}</option>
                  <option value="deal">{tr('Agreed to buy or bought', 'وافقوا أو اشتروا')}</option>
                  {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS[s][locale]}</option>)}
                </Select>
              )}
            </Field>
            <Field label={tr('What they wanted', 'كانوا عايزين إيه؟')}>
              {(a11y) => (
                <Select {...a11y} value={menu} onChange={(e) => setMenu(e.target.value as typeof menu)}>
                  <option value="all">{tr('Anything', 'أي حاجة')}</option>
                  {(Object.keys(MENU_CHOICE) as MenuSelection[]).map((m) => <option key={m} value={m}>{MENU_CHOICE[m][locale]}</option>)}
                </Select>
              )}
            </Field>
          </div>
        )}
      </div>

      {matches.length === 0 ? (
        <EmptyState icon={Search} title={tr('Nobody found', 'ملقيناش حد')} action={<Button onClick={clear}>{tr('Show everyone', 'وريني كل العملاء')}</Button>}>
          {active > 0 ? tr('Try without the filter.', 'جرّب من غير فلتر.') : tr('Check the name or number.', 'راجع الاسم أو الرقم.')}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y divide-line">{matches.slice(0, limit).map((l) => <LeadRow key={l.id} lead={l} onOpen={() => onOpen(l.id)} />)}</ul>
          {matches.length > limit && (
            <div className="border-t border-line p-4">
              <Button className="w-full" onClick={() => setLimit(limit + NEXT_PAGE)}>{tr('Show more', 'وريني كمان')}</Button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
