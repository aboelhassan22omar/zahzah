import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, Images, ListFilter, Megaphone, Search } from 'lucide-react';
import type { AdObjective, AdStatus, ContentPost, PaidAdCampaign, PlatformFilter } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { MediaBuyerPanel } from './ads/MediaBuyerPanel';
import { DownloadMedia, PostVisual } from './content/PostVisual';
import { Button, EmptyState, Field, Modal, PageHeader, Panel, Select, Textarea, type Tone } from '../ui';
import { PLATFORM_NAME, PlatformMark } from '../ui/PlatformMark';
import { countAr, cx, fmtDay, fmtEgp, fmtNumber } from '../lib/format';

type Label = { en: string; ar: string };
const STATUS: Record<AdStatus, Label> = {
  active: { en: 'Running now', ar: 'شغال دلوقتي' },
  paused: { en: 'Paused', ar: 'واقف' },
  completed: { en: 'Finished', ar: 'خلص' },
};
const GOAL: Record<AdObjective, Label> = {
  whatsapp_leads: { en: 'Bring customers on WhatsApp', ar: 'يجيبلك عملاء على واتساب' },
  reach: { en: 'Get more people to see you', ar: 'ناس أكتر تشوفك' },
  engagement: { en: 'Get likes and comments', ar: 'الناس تعمل لايك وتعلق' },
  traffic: { en: 'Bring people to your page', ar: 'الناس تدخل صفحتك' },
};

const sum = (rows: PaidAdCampaign[], key: 'totalSpendEgp' | 'whatsappLeads') => rows.reduce((n, c) => n + c[key], 0);
/** null, never 0, when nobody came. */
const costEach = (rows: PaidAdCampaign[]) => {
  const customers = sum(rows, 'whatsappLeads');
  return customers > 0 ? sum(rows, 'totalSpendEgp') / customers : null;
};
/** Cheapest customer first. Ads that brought nobody go last, biggest spend first. */
const bestFirst = (a: PaidAdCampaign, b: PaidAdCampaign) => {
  const [x, y] = [costEach([a]), costEach([b])];
  return x !== null && y !== null ? x - y : x !== null ? -1 : y !== null ? 1 : b.totalSpendEgp - a.totalSpendEgp;
};

const customersAr = (n: number) => countAr(n, 'عميل واحد', 'عميلين', 'عملاء', 'عميل');
const customersEn = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'customer' : 'customers'}`;

/** Is this ad worth it? Compared with what a customer usually costs the same project. */
function useVerdict(c: PaidAdCampaign): { tone: Tone; text: string } {
  const { state, tr } = useOrbit();
  const cost = costEach([c]);
  const running = c.status === 'active';
  if (cost === null) {
    if (c.totalSpendEgp === 0) return { tone: 'neutral', text: tr('Hasn’t spent anything yet', 'لسه ما صرفش حاجة') };
    return {
      tone: c.objective === 'whatsapp_leads' ? 'warn' : 'neutral',
      text: running ? tr('No customers yet', 'لسه ما جابش عملاء') : tr('Brought no customers', 'ما جابش عملاء'),
    };
  }
  const peers = state.campaigns.filter((x) => x.projectId === c.projectId && x.whatsappLeads > 0);
  const usual = costEach(peers);
  if (peers.length < 2 || usual === null) return { tone: 'good', text: tr('Bringing customers', 'بيجيبلك عملاء') };
  if (cost <= usual * 0.9) return { tone: 'good', text: tr('Cheaper than usual', 'أرخص من المعتاد') };
  if (cost >= usual * 1.1) return { tone: 'bad', text: running ? tr('Expensive for you', 'غالي عليك') : tr('Was expensive', 'كان غالي عليك') };
  return { tone: 'neutral', text: tr('About the usual price', 'زي المعتاد') };
}
const INK: Record<Tone, string> = { neutral: 'text-ink-2', accent: 'text-accent-ink', good: 'text-good', warn: 'text-warn', bad: 'text-bad' };

export default function PaidAdsView() {
  const { state, inScope, tr, locale } = useOrbit();
  // Kept here and not shared with other screens: opening Ads must always show every ad.
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [kind, setKind] = useState<'all' | 'boosted' | 'campaign'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const all = inScope(state.campaigns);
  const rows = all
    .filter((c) => (platform === 'all' || c.platform === platform) && (kind === 'all' || c.isBoostedPost === (kind === 'boosted')))
    .sort(bestFirst);
  const running = rows.filter((c) => c.status === 'active');
  const old = rows.filter((c) => c.status !== 'active');
  const open = all.find((c) => c.id === openId);
  const active = Number(platform !== 'all') + Number(kind !== 'all');

  const list = (ads: PaidAdCampaign[]) => <ul className="divide-y divide-line">{ads.map((c) => <AdRow key={c.id} c={c} onOpen={() => setOpenId(c.id)} />)}</ul>;

  if (all.length === 0) {
    return (
      <>
        <PageHeader title={tr('Ads', 'الإعلانات')} />
        <Panel flush>
          <EmptyState icon={Megaphone} title={tr('No ads yet', 'لسه مفيش إعلانات')}>
            {tr('Your Facebook, Instagram and TikTok ads show up here.', 'إعلاناتك على فيسبوك وإنستجرام وتيك توك هتلاقيها هنا.')}
          </EmptyState>
        </Panel>
        <ReadyCreatives />
      </>
    );
  }

  return (
    <>
      <div>
        <PageHeader title={tr('Ads', 'الإعلانات')} description="صرفت كام وجابلك كام عميل. الميديا باير تحت بيظبطلك الصرف." />
        {rows.length > 0 && <Summary rows={rows} filtered={active > 0} />}
      </div>

      <MediaBuyerPanel />

      <ReadyCreatives />

      <Panel
        flush
        title={tr('Running now', 'شغالين دلوقتي')}
        actions={
          <Button variant="ghost" icon={ListFilter} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)} className="-my-2 -me-2">
            {tr('Filter', 'فلتر')}{active > 0 && ` (${active})`}
          </Button>
        }
      >
        {filtersOpen && (
          <div className="grid gap-4 border-b border-line px-4 py-4 sm:grid-cols-2 sm:px-5">
            <Field label={tr('Where is the ad?', 'الإعلان فين؟')}>
              {(a11y) => (
                <Select {...a11y} value={platform} onChange={(e) => setPlatform(e.target.value as PlatformFilter)}>
                  <option value="all">{tr('Everywhere', 'في أي مكان')}</option>
                  {(['facebook', 'instagram', 'tiktok'] as const).map((p) => <option key={p} value={p}>{PLATFORM_NAME[p][locale]}</option>)}
                </Select>
              )}
            </Field>
            <Field label={tr('What kind?', 'نوعه إيه؟')}>
              {(a11y) => (
                <Select {...a11y} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  <option value="all">{tr('Any kind', 'أي نوع')}</option>
                  <option value="campaign">{tr('Made as an ad', 'إعلان من الأول')}</option>
                  <option value="boosted">{tr('A post you paid to spread', 'بوست دفعت عشان ينتشر')}</option>
                </Select>
              )}
            </Field>
          </div>
        )}
        {running.length > 0 ? (
          list(running)
        ) : (
          <EmptyState
            icon={active > 0 ? Search : Megaphone}
            title={active > 0 ? tr('No running ads match', 'مفيش إعلان شغال بالفلتر ده') : tr('No ads running now', 'مفيش إعلانات شغالة دلوقتي')}
            action={
              active > 0 && (
                <Button
                  onClick={() => {
                    setPlatform('all');
                    setKind('all');
                  }}
                >
                  {tr('Show all ads', 'وريني كل الإعلانات')}
                </Button>
              )
            }
          />
        )}
      </Panel>

      {old.length > 0 && (
        <>
          <Button icon={ChevronDown} aria-expanded={showOld} onClick={() => setShowOld(!showOld)} className={cx('w-full sm:w-auto', showOld && '[&_svg]:rotate-180')}>
            {showOld ? tr('Hide the old ads', 'اخفي الإعلانات القديمة') : tr(`Finished or paused ads (${old.length})`, `إعلانات خلصت أو واقفة (${old.length})`)}
          </Button>
          {showOld && <Panel flush title={tr('Finished or paused', 'خلصت أو واقفة')}>{list(old)}</Panel>}
        </>
      )}

      {open && <AdDetails key={open.id} c={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** The money in two sentences. */
function Summary({ rows, filtered }: { rows: PaidAdCampaign[]; filtered: boolean }) {
  const { tr, locale } = useOrbit();
  const customers = sum(rows, 'whatsappLeads');
  const each = costEach(rows);
  const wasted = sum(rows.filter((c) => c.whatsappLeads === 0), 'totalSpendEgp');
  const bold = (text: string) => <strong className="whitespace-nowrap font-bold tnum">{text}</strong>;
  return (
    <div className="mt-2 max-w-[46rem] space-y-1 text-lg leading-relaxed">
      <p>
        {filtered ? tr('On the ads you picked you spent', 'على الإعلانات اللي اخترتها صرفت') : tr('So far you spent', 'لحد دلوقتي صرفت')} {bold(fmtEgp(sum(rows, 'totalSpendEgp'), locale))}
        {each === null ? (
          tr(', and nobody has written to you from them yet.', '، ولسه محدش كلمك منها.')
        ) : (
          <>{tr(', and it brought you', '، وجابولك')} {bold(tr(customersEn(customers), customersAr(customers)))}.</>
        )}
      </p>
      {each !== null && <p>{tr('Each customer cost you', 'يعني العميل الواحد كلفك')} {bold(fmtEgp(each, locale))}.</p>}
      {each !== null && wasted > 0 && (
        <p className="text-base text-ink-2">{tr(`${fmtEgp(wasted, locale)} of it went to ads that brought nobody.`, `منهم ${fmtEgp(wasted, locale)} على إعلانات ما جابتش حد.`)}</p>
      )}
    </div>
  );
}

function AdRow({ c, onOpen }: { c: PaidAdCampaign; onOpen: () => void }) {
  const { project, projectName, tr, locale, isAr } = useOrbit();
  const verdict = useVerdict(c);
  const spent = fmtEgp(c.totalSpendEgp, locale);
  const extra = [c.status !== 'active' && STATUS[c.status][locale], !project && projectName(c.projectId)].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-4 text-start transition-colors hover:bg-raised focus-visible:outline-offset-[-2px] sm:px-5">
        <span className="min-w-0 flex-1">
          <span className={cx('block text-base font-bold', INK[verdict.tone])}>{verdict.text}</span>
          <span dir="auto" className={cx('mt-0.5 line-clamp-2 text-base leading-[1.7]', isAr ? 'text-right' : 'text-left')}>{c.campaignName}</span>
          {c.totalSpendEgp > 0 && (
            <span className="mt-1 block text-ink-2 tnum">
              {c.whatsappLeads > 0
                ? tr(`Spent ${spent}, brought ${customersEn(c.whatsappLeads)}`, `صرف ${spent} وجابلك ${customersAr(c.whatsappLeads)}`)
                : tr(`Spent ${spent}`, `صرف ${spent}`)}
            </span>
          )}
          {extra && <span className="mt-0.5 block text-sm text-ink-3">{extra}</span>}
        </span>
        <ChevronLeft className="size-5 shrink-0 text-ink-3 ltr:-scale-x-100" aria-hidden />
      </button>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="shrink-0 text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-end font-medium tnum">{children}</dd>
    </div>
  );
}

function AdDetails({ c, onClose }: { c: PaidAdCampaign; onClose: () => void }) {
  const { projectName, tr, locale } = useOrbit();
  const verdict = useVerdict(c);
  const cost = costEach([c]);
  const from = fmtDay(c.startDate, locale);
  return (
    <Modal side="end" title={`\u2068${c.campaignName}\u2069`} description={projectName(c.projectId)} closeLabel={tr('Close', 'اقفل')} onClose={onClose}>
      <div className="space-y-6">
        <div>
          <p className={cx('text-lg font-bold', INK[verdict.tone])}>{verdict.text}</p>
          {cost !== null && <p className="text-base">{tr(`Each customer cost you ${fmtEgp(cost, locale)}.`, `العميل الواحد كلفك ${fmtEgp(cost, locale)}.`)}</p>}
        </div>
        <dl className="divide-y divide-line border-y border-line">
          <Fact label={tr('Status', 'حالته')}>{STATUS[c.status][locale]}</Fact>
          <Fact label={tr('Customers', 'جابلك')}>{tr(customersEn(c.whatsappLeads), c.whatsappLeads > 0 ? customersAr(c.whatsappLeads) : 'ولا عميل')}</Fact>
          <Fact label={tr('Spent', 'صرف')}>{fmtEgp(c.totalSpendEgp, locale)}</Fact>
          <Fact label={tr('Daily limit', 'ميزانيته في اليوم')}>{fmtEgp(c.dailyBudgetEgp, locale)}</Fact>
          <Fact label={tr('Taps on the ad', 'الناس داست عليه')}>
            {tr(`${fmtNumber(c.clicks, locale)} times`, countAr(c.clicks, 'مرة واحدة', 'مرتين', 'مرات', 'مرة'))}
            {c.clicks > 0 && <span className="block text-sm font-normal text-ink-3">{tr(`${fmtEgp(c.totalSpendEgp / c.clicks, locale, 2)} each`, `المرة بـ ${fmtEgp(c.totalSpendEgp / c.clicks, locale, 2)}`)}</span>}
          </Fact>
          <Fact label={tr('Dates', 'المدة')}>
            {c.endDate ? tr(`${from} to ${fmtDay(c.endDate, locale)}`, `من ${from} لحد ${fmtDay(c.endDate, locale)}`) : tr(`Since ${from}`, `من ${from} لحد دلوقتي`)}
          </Fact>
          <Fact label={tr('Where', 'نازل فين')}><PlatformMark platform={c.platform} locale={locale} withName /></Fact>
          <Fact label={tr('Kind', 'نوعه')}>{c.isBoostedPost ? tr('A post you paid to spread', 'بوست دفعت عشان ينتشر') : tr('Made as an ad', 'إعلان من الأول')}</Fact>
          <Fact label={tr('Meant to', 'معمول عشان')}>{GOAL[c.objective][locale]}</Fact>
        </dl>
        <Notes c={c} />
      </div>
    </Modal>
  );
}

/** Unsaved notes by ad id, so closing the details never drops typing. */
const drafts = new Map<string, string>();

function Notes({ c }: { c: PaidAdCampaign }) {
  const { run, isPending, tr } = useOrbit();
  const [draft, setDraft] = useState(() => drafts.get(c.id) ?? c.performanceNotes);
  const key = `notes:${c.id}`;
  const dirty = draft.trim() !== c.performanceNotes.trim();

  const edit = (text: string) => {
    if (text === c.performanceNotes) drafts.delete(c.id);
    else drafts.set(c.id, text);
    setDraft(text);
  };
  const save = async () => {
    const text = draft.trim();
    if (await run((r) => r.updateCampaignNotes(c.id, text), { key, success: tr('Note saved', 'اتحفظت') })) {
      drafts.delete(c.id);
      setDraft(text);
    }
  };
  return (
    <div>
      <Field label={tr('Your notes', 'ملاحظاتك')}>
        {(a11y) => (
          <Textarea {...a11y} dir="auto" rows={3} value={draft} disabled={isPending(key)} onChange={(e) => edit(e.target.value)} maxLength={2000} placeholder={tr('Anything you want to remember', 'اكتب أي حاجة عايز تفتكرها')} />
        )}
      </Field>
      {dirty && (
        <div className="mt-2 flex gap-2">
          <Button variant="primary" loading={isPending(key)} onClick={() => void save()}>{tr('Save', 'احفظ')}</Button>
          <Button variant="ghost" disabled={isPending(key)} onClick={() => edit(c.performanceNotes)}>{tr('Undo', 'رجّعها زي ما كانت')}</Button>
        </div>
      )}
    </div>
  );
}

/** Finished pictures and videos (the posts' real renders), ready to upload as an ad as they are. */
function ReadyCreatives() {
  const { state, inScope, tr } = useOrbit();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const ready = inScope(state.posts)
    .filter((p): p is ContentPost & { assetUrl: string } => Boolean(p.assetUrl))
    .sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor))
    .slice(0, 12);
  if (ready.length === 0) return null;
  const pick = ready.find((p) => p.id === shown);
  return (
    <Panel
      flush
      title={tr('Pictures and videos for ads', 'صور وفيديوهات جاهزة للإعلان')}
      actions={
        <Button variant="ghost" icon={Images} aria-expanded={open} onClick={() => setOpen(!open)} className="-my-2 -me-2">
          {open ? tr('Hide', 'اخفيها') : tr(`Show (${ready.length})`, `وريني (${ready.length})`)}
        </Button>
      }
    >
      {open && (
        <div className="space-y-4 px-4 pb-5 sm:px-5">
          <p className="text-ink-2">{tr('Download one and use it in your ad as it is.', 'نزّل اللي يعجبك واستخدمه في الإعلان زي ما هو.')}</p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {ready.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setShown(p.id === shown ? null : p.id)}
                  aria-pressed={p.id === shown}
                  aria-label={p.visualHeadline || p.title}
                  className={cx('block w-full overflow-hidden rounded-xl transition-transform active:scale-[0.97]', p.id === shown && 'ring-2 ring-accent')}
                >
                  <PostVisual post={p} thumb className="h-auto! w-full! aspect-[4/5]! rounded-xl!" />
                </button>
              </li>
            ))}
          </ul>
          {pick && (
            <div className="flex flex-col items-center gap-3 pt-2">
              <PostVisual post={pick} className={cx('rounded-control', pick.mediaType === 'short_video' ? 'max-w-56' : 'max-w-72')} />
              <DownloadMedia post={pick} />
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
