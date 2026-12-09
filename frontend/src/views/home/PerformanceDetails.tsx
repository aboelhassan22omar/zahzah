import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ComparisonPreset, DateRange, DateRangeComparison } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { buildContentFormatComparison, buildConversionFunnel, buildOverviewComparison, getPresetDateRanges } from '../../data/analytics';
import { CHART, Delta, Field, Input, Panel, Segmented } from '../../ui';
import { PlatformFilter } from '../../ui/PlatformFilter';
import { PlatformMark } from '../../ui/PlatformMark';
import { cairoDay, cx, fmtCompact, fmtDay, fmtEgp, fmtNumber, fmtPercent, fmtWeekday } from '../../lib/format';

type Metric = 'views' | 'reach' | 'leads' | 'spend';

function PeriodControls({ value, onChange }: { value: DateRangeComparison; onChange: (v: DateRangeComparison) => void }) {
  const { tr, locale } = useOrbit();
  const today = cairoDay();
  const setDate = (period: 'periodA' | 'periodB', bound: keyof DateRange, v: string) => {
    if (!v) return;
    const next = { ...value[period], [bound]: v };
    // Keep from <= to by moving the other bound along
    if (next.from > next.to) next[bound === 'from' ? 'to' : 'from'] = v;
    onChange({ ...value, preset: 'custom', [period]: next });
  };
  const span = (r: DateRange) => `${fmtDay(r.from, locale)} – ${fmtDay(r.to, locale)}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Segmented<ComparisonPreset>
            label={tr('Period', 'الفترة')}
            value={value.preset}
            onChange={(p) => onChange(p === 'custom' ? { ...value, preset: 'custom' } : getPresetDateRanges(p))}
            options={[
              { value: 'wow', label: tr('7 days', '7 أيام') },
              { value: '14d', label: tr('14 days', '14 يوم') },
              { value: '30d', label: tr('30 days', '30 يوم') },
              { value: 'custom', label: tr('Custom', 'اختار أيام') },
            ]}
          />
          <p className="text-ink-3">
            {span(value.periodA)} <span>{tr('compared with', 'وبنقارنها بـ')}</span> {span(value.periodB)}
          </p>
        </div>
        <PlatformFilter />
      </div>
      {value.preset === 'custom' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:max-w-3xl">
          {(['periodA', 'periodB'] as const).map((period) => (
            <fieldset key={period} className="grid grid-cols-2 gap-3">
              <legend className="mb-2 font-medium">{period === 'periodA' ? tr('Show', 'اعرض') : tr('Compare with', 'قارن بـ')}</legend>
              <Field label={tr('From', 'من')}>{(a) => <Input {...a} type="date" max={today} value={value[period].from} onChange={(e) => setDate(period, 'from', e.target.value)} />}</Field>
              <Field label={tr('To', 'لحد')}>{(a) => <Input {...a} type="date" max={today} value={value[period].to} onChange={(e) => setDate(period, 'to', e.target.value)} />}</Field>
            </fieldset>
          ))}
        </div>
      )}
    </div>
  );
}

/** Everything behind "Show me the details". */
export default function PerformanceDetails() {
  const { state, tr, isAr, locale, project, platform, run } = useOrbit();
  const [comparison, setComparison] = useState<DateRangeComparison>(() => getPresetDateRanges('wow'));
  const [metric, setMetric] = useState<Metric>('views');
  const scopeId = project?.id ?? 'all';

  const data = useMemo(
    () => buildOverviewComparison(state.snapshots, state.leads, state.projects, scopeId, platform, comparison, state.campaigns),
    [state.snapshots, state.leads, state.projects, state.campaigns, scopeId, platform, comparison],
  );
  const funnel = useMemo(
    () =>
      buildConversionFunnel({
        snapshots: state.snapshots,
        leads: state.leads,
        campaigns: state.campaigns,
        range: comparison.periodA,
        projectIds: project ? [project.id] : state.projects.map((p) => p.id),
        platformFilter: platform,
      }),
    [state.snapshots, state.leads, state.campaigns, state.projects, project, comparison, platform],
  );
  const formats = useMemo(() => buildContentFormatComparison(state.posts, scopeId), [state.posts, scopeId]);

  const metrics: { id: Metric; label: string; value: string; delta: number; before: string; goodWhen: 'up' | 'neutral' }[] = [
    { id: 'views', label: tr('Views', 'المشاهدات'), value: fmtNumber(data.views.periodA, locale), delta: data.views.percentChange, before: fmtNumber(data.views.periodB, locale), goodWhen: 'up' },
    { id: 'reach', label: tr('Reach', 'ناس شافتك'), value: fmtNumber(data.reach.periodA, locale), delta: data.reach.percentChange, before: fmtNumber(data.reach.periodB, locale), goodWhen: 'up' },
    { id: 'leads', label: tr('WhatsApp leads', 'كلموك واتساب'), value: fmtNumber(data.leadsCount.periodA, locale), delta: data.leadsCount.percentChange, before: fmtNumber(data.leadsCount.periodB, locale), goodWhen: 'up' },
    { id: 'spend', label: tr('Ad spend', 'صرفت على الإعلانات'), value: fmtEgp(data.spendEgp.periodA, locale), delta: data.spendEgp.percentChange, before: fmtEgp(data.spendEgp.periodB, locale), goodWhen: 'neutral' },
  ];
  const current = metrics.find((m) => m.id === metric) ?? metrics[0];
  const keys = { views: ['viewsA', 'viewsB'], reach: ['reachA', 'reachB'], leads: ['leadsA', 'leadsB'], spend: ['spendA', 'spendB'] }[metric];
  const fmtValue = (v: number) => (metric === 'spend' ? fmtEgp(v, locale) : fmtNumber(v, locale));
  const cpl = (v: number) => (v > 0 ? fmtEgp(v, locale) : '–');
  const maxPlatform = Math.max(1, ...data.platformBreakdown.map((p) => p.views));
  const totalViews = data.platformBreakdown.reduce((s, p) => s + p.views, 0);

  return (
    <>
      <div className="space-y-4">
        <PeriodControls value={comparison} onChange={setComparison} />

        <section className="panel overflow-hidden" aria-label={tr('Trend', 'الرسم')}>
          <div role="group" aria-label={tr('Choose a metric for the chart', 'اختار الرقم اللي يظهر في الرسم')} className="grid grid-cols-2 gap-px border-b border-line bg-line lg:grid-cols-4">
            {metrics.map((m) => {
              const on = m.id === metric;
              return (
                <button key={m.id} type="button" aria-pressed={on} onClick={() => setMetric(m.id)} className={cx('min-w-0 px-5 py-4 text-start transition-colors focus-visible:outline-offset-[-2px]', on ? 'bg-raised' : 'bg-surface hover:bg-raised/60')}>
                  <span className={on ? 'text-ink' : 'text-ink-3'}>{m.label}</span>
                  <span className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
                    <span className="text-[1.375rem] font-semibold leading-tight tnum">{m.value}</span>
                    <Delta value={m.delta} goodWhen={m.goodWhen} />
                  </span>
                  <span className="mt-0.5 block text-[0.8125rem] text-ink-3 tnum">{tr(`was ${m.before}`, `كان ${m.before}`)}</span>
                </button>
              );
            })}
          </div>
          <div className="px-3 pb-3 pt-5 sm:px-5" dir="ltr">
            <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 ps-2 text-[0.8125rem] text-ink-2" dir={isAr ? 'rtl' : 'ltr'}>
              <span className="inline-flex items-center gap-2">
                <span className="h-0.5 w-4 bg-series-1" aria-hidden="true" />
                {current.label}
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-4 border-t-2 border-dashed" style={{ borderColor: CHART.ghost }} aria-hidden="true" />
                {tr('Previous period', 'الفترة اللي قبلها')}
              </span>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.trendSeries} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="dateA" tickFormatter={(d: string) => fmtDay(d, locale)} tick={CHART.tick} tickLine={false} axisLine={false} minTickGap={28} reversed={isAr} />
                  <YAxis tickFormatter={(v: number) => fmtCompact(v, locale)} tick={CHART.tick} tickLine={false} axisLine={false} width={46} orientation={isAr ? 'right' : 'left'} allowDecimals={false} />
                  <Tooltip
                    {...CHART.tooltip}
                    labelFormatter={(d) => `${fmtWeekday(String(d), locale)} ${fmtDay(String(d), locale)}`}
                    formatter={(v, name) => [fmtValue(Number(v)), name === keys[0] ? current.label : tr('Previous period', 'الفترة اللي قبلها')]}
                  />
                  <Line type="monotone" dataKey={keys[1]} stroke={CHART.ghost} strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                  <Area type="monotone" dataKey={keys[0]} stroke="var(--color-series-1)" strokeWidth={2} fill="var(--color-series-1)" fillOpacity={0.1} activeDot={{ r: 4 }} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={tr('From reach to deal', 'من أول ما شافك لحد ما اشترى')} description={tr('How many people made it to each step in this period.', 'كام واحد كمّل لكل خطوة.')}>
          <ol className="space-y-3.5">
            {funnel.map((s, i) => (
              <li key={s.id}>
                <div className="flex items-baseline justify-between gap-4">
                  <span>{isAr ? s.labelAr : s.labelEn}</span>
                  <span className="inline-flex items-baseline gap-2 tnum">
                    <span className="font-semibold">{fmtNumber(s.count, locale)}</span>
                    {i > 0 && s.conversionFromPrevPct !== null && (
                      <span className="text-[0.8125rem] text-ink-3">{tr(`${fmtPercent(s.conversionFromPrevPct)} of previous`, `${fmtPercent(s.conversionFromPrevPct)} من اللي قبلها`)}</span>
                    )}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  {/* Square-root scale: later steps are tiny next to reach */}
                  <div className="h-full rounded-full bg-series-1" style={{ width: `${s.count > 0 ? Math.max(1.5, Math.sqrt(s.shareOfTopPct / 100) * 100) : 0}%` }} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-line pt-3.5 text-ink-2">
            {tr('Cost per lead', 'العميل بيكلفك')} <span className="font-semibold text-ink tnum">{cpl(data.costPerLeadEgp.periodA)}</span>
            <span className="text-ink-3"> · {tr(`was ${cpl(data.costPerLeadEgp.periodB)}`, `كان ${cpl(data.costPerLeadEgp.periodB)}`)}</span>
          </p>
        </Panel>

        <Panel title={tr('Where views come from', 'المشاهدات جاية منين')}>
          <ul className="space-y-3.5">
            {data.platformBreakdown.map((p) => (
              <li key={p.platform}>
                <div className="flex items-baseline justify-between gap-4">
                  <PlatformMark platform={p.platform} locale={locale} withName />
                  <span className="inline-flex items-baseline gap-2 tnum">
                    <span className="font-semibold">{fmtNumber(p.views, locale)}</span>
                    <span className="text-[0.8125rem] text-ink-3">{fmtPercent(totalViews ? (p.views / totalViews) * 100 : 0, 0)}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  <div className="h-full rounded-full bg-series-1" style={{ width: `${(p.views / maxPlatform) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="font-medium">{tr('Reels against images', 'الفيديو ولا الصور؟')}</h3>
            {formats.shortVideo.publishedPosts === 0 || formats.image.publishedPosts === 0 ? (
              <p className="mt-1 text-ink-3">{tr('Shows once both formats have published posts.', 'هتظهر لما ينزلك فيديوهات وصور.')}</p>
            ) : (
              <>
                <p className="mt-1 text-ink-2">
                  {formats.viewsMultiplier >= 1
                    ? tr(`An average reel gets ${formats.viewsMultiplier}x the views of an image.`, `الفيديو بيجيب مشاهدات ${formats.viewsMultiplier} ضعف الصورة.`)
                    : tr('Images get more views than reels so far.', 'الصور بتجيب مشاهدات أكتر من الفيديو لحد دلوقتي.')}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-4">
                  {[formats.shortVideo, formats.image].map((f) => (
                    <div key={f.mediaType}>
                      <dt className="text-ink-3">{f.mediaType === 'short_video' ? tr('Reels', 'فيديو') : tr('Images', 'صور')}</dt>
                      <dd className="font-semibold tnum">{tr(`${fmtNumber(f.avgViews, locale)} views`, `${fmtNumber(f.avgViews, locale)} مشاهدة`)}</dd>
                      <dd className="text-[0.8125rem] text-ink-3 tnum">{tr(`${fmtPercent(f.avgEngagementRate)} engagement, ${f.publishedPosts} posts`, `${f.publishedPosts} بوست، ${fmtPercent(f.avgEngagementRate)} اتفاعلوا`)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </div>
        </Panel>
      </div>

      {!project && state.projects.length > 1 && (
        <Panel title={tr('By project', 'كل مشروع لوحده')} flush>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{tr('Project', 'المشروع')}</th>
                  <th className="num">{tr('Views', 'المشاهدات')}</th>
                  <th className="num">{tr('Change', 'التغيير')}</th>
                  <th className="num">{tr('Leads', 'العملاء')}</th>
                  <th className="num">{tr('Spend', 'الصرف')}</th>
                  <th className="num">{tr('Cost per lead', 'العميل بيكلفك')}</th>
                </tr>
              </thead>
              <tbody>
                {data.projectBreakdown.map((r) => (
                  <tr key={r.project.id}>
                    <td>
                      <button type="button" className="whitespace-nowrap font-medium text-accent-ink hover:underline" onClick={() => void run((repo) => repo.setActiveProject(r.project.id))}>
                        {isAr ? r.project.nameAr || r.project.name : r.project.name}
                      </button>
                    </td>
                    <td className="num">{fmtNumber(r.periodA.views, locale)}</td>
                    <td className="num"><Delta value={r.viewsChangePct} /></td>
                    <td className="num">{fmtNumber(r.periodA.leadsCount, locale)}</td>
                    <td className="num whitespace-nowrap">{fmtEgp(r.periodA.spendEgp, locale)}</td>
                    <td className="num whitespace-nowrap">{cpl(r.periodA.costPerLeadEgp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
