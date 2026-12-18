import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, CircleCheck, Clock, Eye, MessageCircle, Wallet } from 'lucide-react';
import type { NavTab } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { buildOverviewComparison, getPresetDateRanges } from '../data/analytics';
import { Badge, Button, EmptyState, Panel, Skeleton } from '../ui';
import { PlatformMark } from '../ui/PlatformMark';
import { cairoDay, countAr, cx, fmtDuration, fmtEgp, fmtNumber, fmtTime, fmtWeekday, minutesSince } from '../lib/format';
import { CONTENT_ENABLED } from '../app/features';

const PerformanceDetails = lazy(() => import('./home/PerformanceDetails'));

interface Todo {
  key: string;
  icon: typeof Clock;
  late?: boolean;
  title: ReactNode;
  detail: ReactNode;
  go: NavTab;
  action: string;
}

/** Everything that is waiting on the owner, most urgent first. */
function useTodos(): Todo[] {
  const { state, inScope, tr, locale, project } = useOrbit();
  const leads = inScope(state.leads)
    .filter((l) => l.needsHuman)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const today = cairoDay();
  const pending = inScope(state.posts)
    .filter((p) => p.status !== 'published' && p.approvalStatus === 'pending_review' && cairoDay(p.scheduledFor) >= today)
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));

  const todos: Todo[] = leads.slice(0, 3).map((l) => {
    const wait = minutesSince(l.createdAt);
    return {
      key: l.id,
      icon: MessageCircle,
      late: wait > 15,
      title: <bdi>{l.customerName}</bdi>,
      detail: (
        <>
          <span className={cx('font-medium', wait > 15 ? 'text-bad' : 'text-warn')}>{tr(`Waiting ${fmtDuration(wait, locale)}`, `مستني بقاله ${fmtDuration(wait, locale)}`)}</span>
          {l.lastMessage && <span className="mt-0.5 line-clamp-1"><bdi>{l.lastMessage}</bdi></span>}
        </>
      ),
      go: 'whatsapp-leads',
      action: tr('Reply', 'رد عليه'),
    };
  });
  if (leads.length > 3) {
    const n = leads.length - 3;
    todos.push({
      key: 'more',
      icon: MessageCircle,
      title: tr(`${n} more waiting`, `وكمان ${countAr(n, 'عميل واحد', 'عميلين', 'عملاء', 'عميل')} في الانتظار`),
      detail: tr('The one who waited longest is first.', 'اللي مستني من بدري هتلاقيه أول واحد.'),
      go: 'whatsapp-leads',
      action: tr('See them', 'شوفهم'),
    });
  }
  if (CONTENT_ENABLED && pending.length > 0) {
    const when = pending[0].scheduledFor;
    todos.push({
      key: 'review',
      icon: CalendarDays,
      title: tr(`${pending.length} ${pending.length === 1 ? 'post needs' : 'posts need'} your OK`, `${countAr(pending.length, 'بوست واحد', 'بوستين', 'بوستات', 'بوست')} محتاجين موافقتك`.replace('واحد محتاجين', 'واحد محتاج')),
      detail: tr(
        `The first goes out ${fmtWeekday(when, locale, 'long')} at ${fmtTime(when, locale)}, only if you approve it.`,
        `أول واحد معاده ${fmtWeekday(when, locale, 'long')} ${fmtTime(when, locale)}، ومش هينزل غير لما توافق.`,
      ),
      go: 'content-monitor',
      action: tr('Review', 'راجعهم'),
    });
  }
  for (const p of CONTENT_ENABLED ? (project ? [project] : state.projects) : []) {
    const days = state.rollingBufferDaysReady[p.id] ?? 0;
    if (days >= 4) continue;
    todos.push({
      key: `buffer-${p.id}`,
      icon: Clock,
      title: tr(`${p.name} is running out of posts`, `بوستات ${p.nameAr || p.name} قربت تخلص`),
      detail: tr(`Only ${days} of 7 days are ready.`, days === 0 ? 'مفيش ولا يوم جاهز.' : `الجاهز ${countAr(days, 'يوم واحد', 'يومين', 'أيام', 'يوم')} بس من أصل 7.`),
      go: 'content-monitor',
      action: tr('Prepare more', 'جهّز تاني'),
    });
  }
  return todos;
}

function Change({ now, before }: { now: number; before: number }) {
  const { tr } = useOrbit();
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return <>{tr('Same as the week before', 'زي الأسبوع اللي قبله')}</>;
  return pct > 0 ? (
    <span className="text-good">{tr(`${pct}% more than the week before`, `أكتر من الأسبوع اللي قبله بـ ${pct}%`)}</span>
  ) : (
    <span className="text-bad">{tr(`${-pct}% less than the week before`, `أقل من الأسبوع اللي قبله بـ ${-pct}%`)}</span>
  );
}

/** The week in three plain sentences. */
function ThisWeek() {
  const { state, tr, locale, project } = useOrbit();
  const week = useMemo(
    () => buildOverviewComparison(state.snapshots, state.leads, state.projects, project?.id ?? 'all', 'all', getPresetDateRanges('wow'), state.campaigns),
    [state.snapshots, state.leads, state.projects, state.campaigns, project],
  );
  const { views, leadsCount, spendEgp, costPerLeadEgp } = week;
  const rows = [
    { icon: Eye, value: fmtNumber(views.periodA, locale), label: tr('Views on your posts', 'شافوا بوستاتك'), note: <Change now={views.periodA} before={views.periodB} /> },
    { icon: MessageCircle, value: fmtNumber(leadsCount.periodA, locale), label: tr('Customers on WhatsApp', 'كلموك على واتساب'), note: <Change now={leadsCount.periodA} before={leadsCount.periodB} /> },
    {
      icon: Wallet,
      value: fmtEgp(spendEgp.periodA, locale),
      label: tr('Spent on ads', 'صرفت على الإعلانات'),
      note: costPerLeadEgp.periodA > 0 ? tr(`${fmtEgp(costPerLeadEgp.periodA, locale)} for each customer`, `يعني العميل الواحد كلفك ${fmtEgp(costPerLeadEgp.periodA, locale)}`) : null,
    },
  ];
  return (
    <section aria-labelledby="week-title">
      <h2 id="week-title" className="mb-2 px-1 text-[1.0625rem] font-semibold">{tr('Your last 7 days', 'آخر 7 أيام')}</h2>
      <ul className="panel divide-y divide-line overflow-hidden">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-4 px-5 py-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-raised text-silver" aria-hidden="true">
              <r.icon className="size-[1.125rem]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base">{r.label}</p>
              {r.note && <p className="text-sm text-ink-3">{r.note}</p>}
            </div>
            <p className="shrink-0 font-display text-[1.375rem] font-bold text-silver tnum">{r.value}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TodayPosts() {
  const { state, inScope, tr, locale, navigate } = useOrbit();
  const today = cairoDay();
  const posts = inScope(state.posts)
    .filter((p) => cairoDay(p.publishedAt ?? p.scheduledFor) === today)
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  return (
    <Panel title={tr('Today’s posts', 'بوستات النهارده')} flush>
      {posts.length === 0 ? (
        <EmptyState title={tr('No posts today', 'مفيش بوستات النهارده')} action={<Button size="sm" onClick={() => navigate('content-monitor')}>{tr('See the coming days', 'شوف الأيام الجاية')}</Button>} />
      ) : (
        <ul className="divide-y divide-line">
          {posts.slice(0, 5).map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
              <PlatformMark platform={p.platform} locale={locale} />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1"><bdi>{p.title}</bdi></p>
                <p className="text-sm text-ink-3 tnum">{fmtTime(p.publishedAt ?? p.scheduledFor, locale)}</p>
              </div>
              {p.status === 'published' ? (
                <Badge tone="good">{tr('Published', 'نزل')}</Badge>
              ) : p.approvalStatus === 'approved' ? (
                <Badge tone="good">{tr('Ready', 'جاهز')}</Badge>
              ) : (
                <Badge tone="warn">{tr('Needs your OK', 'محتاج موافقتك')}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function OverviewView() {
  const { state, tr, navigate } = useOrbit();
  const [details, setDetails] = useState(false);
  const todos = useTodos();
  const name = state.owner.fullName.split(' ')[0];
  const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' }));
  const morning = hour >= 5 && hour < 12;

  const [now, ...after] = todos;

  return (
    <>
      <header>
        <h1 className="text-[2rem] font-bold leading-tight">
          {morning ? tr('Good morning', 'صباح الخير يا') : tr('Good evening', 'مساء الخير يا')} <bdi>{name}</bdi>
        </h1>
        <p className="mt-1.5 text-base text-ink-2">
          {todos.length === 0
            ? tr('Nothing needs you right now.', 'كله تمام، مفيش حاجة مستنياك.')
            : todos.length === 1
              ? 'عندك حاجة واحدة بس تعملها.'
              : `ابدأ بالكارت الأحمر، وبعده ${countAr(after.length, 'حاجة واحدة', 'حاجتين', 'حاجات', 'حاجة')}.`}
        </p>
      </header>

      {now ? (
        <section aria-label="أول حاجة تعملها" className="pop-in relative overflow-hidden rounded-[22px] bg-accent p-5 text-white shadow-[var(--shadow-accent)] sm:p-7">
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex min-w-0 gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-white/15" aria-hidden="true">
                <now.icon className="size-6" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-white/80">دلوقتي</p>
                <p className="mt-0.5 font-display text-[1.5rem] font-bold leading-snug">{now.title}</p>
                <div className="mt-1 text-base text-white/90 [&_*]:!text-white/90">{now.detail}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate(now.go)}
              className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-bold text-black transition-transform duration-150 hover:bg-white/90 active:scale-[0.97]"
            >
              {now.action}
              <ChevronLeft className="size-5" aria-hidden />
            </button>
          </div>
        </section>
      ) : (
        <section className="panel flex items-center gap-4 p-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-raised text-good" aria-hidden="true"><CircleCheck className="size-6" /></span>
          <div>
            <p className="font-display text-xl font-bold">{tr('You’re all done', 'خلصت كل اللي عليك')}</p>
            <p className="text-ink-2">{CONTENT_ENABLED
              ? tr('If a customer needs you or a post needs your OK, it shows up here.', 'لو عميل احتاجك أو بوست محتاج موافقتك، هيظهر هنا بالأحمر.')
              : tr('If a customer needs you, it shows up here.', 'لو عميل احتاجك، هيظهر هنا بالأحمر.')}</p>
          </div>
        </section>
      )}

      {after.length > 0 && (
        <section aria-labelledby="after-title">
          <h2 id="after-title" className="mb-2 px-1 text-[1.0625rem] font-semibold">وبعدها</h2>
          <ul className="panel divide-y divide-line overflow-hidden">
            {after.map((t) => (
              <li key={t.key}>
                <button type="button" onClick={() => navigate(t.go)} className="flex w-full items-center gap-4 px-5 py-4 text-start transition-colors hover:bg-raised focus-visible:outline-offset-[-2px]">
                  <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-[10px]', t.late ? 'bg-accent text-on-accent' : 'bg-raised text-silver')} aria-hidden="true">
                    <t.icon className="size-[1.125rem]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t.title}</span>
                    <span className="mt-0.5 block text-sm text-ink-2">{t.detail}</span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-accent-ink">{t.action}</span>
                  <ChevronLeft className="size-4 shrink-0 text-ink-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ThisWeek />
      {CONTENT_ENABLED && <TodayPosts />}

      <Button icon={ChevronDown} aria-expanded={details} onClick={() => setDetails(!details)} className={cx('w-full sm:w-auto', details && '[&_svg]:rotate-180')}>
        {details ? tr('Hide the details', 'اخفي التفاصيل') : tr('Show me the numbers in detail', 'وريني الأرقام بالتفصيل')}
      </Button>
      {details && (
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <div className="space-y-6">
            <PerformanceDetails />
          </div>
        </Suspense>
      )}
    </>
  );
}
