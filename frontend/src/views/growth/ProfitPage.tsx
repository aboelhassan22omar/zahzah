import { useState } from 'react';
import { useOrbit } from '../../app/OrbitContext';
import { Field, Input, Panel, Segmented } from '../../ui';
import { cx, fmtEgp, fmtNumber } from '../../lib/format';
import { adMoney } from './returns';
import { Answer, Figure, More, SaveRow, useDraft, type BrandPageProps } from './shared';

type Period = '7' | '30';

/** The native dark track is white. Fill follows the reading direction. */
const SLIDER = cx(
  'h-11 min-w-0 flex-1 cursor-pointer appearance-none rounded-control bg-transparent',
  '[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full',
  '[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-accent-ink)_var(--fill),var(--color-line-strong)_var(--fill))]',
  'rtl:[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_left,var(--color-accent-ink)_var(--fill),var(--color-line-strong)_var(--fill))]',
  '[&::-webkit-slider-thumb]:-mt-[0.5625rem] [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent-ink',
  '[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line-strong',
  '[&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-accent-ink',
  '[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-accent-ink',
);

const dec = (n: number) => n.toFixed(1).replace(/\.0$/, '');

export function ProfitPage({ brand }: BrandPageProps) {
  const { state, tr, locale, run, isPending } = useOrbit();
  const [period, setPeriod] = useState<Period>('30');
  const [picked, setRate] = useState<number>();
  const draft = useDraft(`deal:${brand.id}`, brand.avgDealValueEgp ? String(brand.avgDealValueEgp) : '');

  const typed = Number(draft.value);
  const invalid = draft.value.trim() !== '' && !(Number.isFinite(typed) && typed >= 0);
  const m = adMoney(state, brand, Number(period), invalid ? 0 : typed, picked);
  const egp = (n: number) => fmtEgp(Math.round(n), locale);
  const span = period === '7' ? tr('the last 7 days', 'آخر 7 أيام') : tr('the last 30 days', 'آخر 30 يوم');
  const missing = !brand.avgDealValueEgp;

  const saveDeal = async () => {
    const ok = await run((x) => x.updateProjectChannels(brand.id, { avgDealValueEgp: typed }), { key: 'deal-value', success: tr('Saved', 'اتحفظ') });
    if (ok) draft.reset();
  };

  const form = (
    <div className="space-y-4">
      <Field
        label={tr('How much does one buyer pay you? (EGP)', 'العميل لما يشتري بيدفع كام؟ (ج.م)')}
        error={invalid ? tr('Enter a number, 0 or more', 'اكتب رقم، صفر أو أكتر') : undefined}
        hint={tr('An average is fine.', 'رقم تقريبي يكفي.')}
      >
        {(a) => <Input {...a} type="number" inputMode="decimal" min={0} step="any" dir="ltr" className="max-w-60 tnum" value={draft.value} onChange={(e) => draft.set(e.target.value)} />}
      </Field>
      <SaveRow primary label={tr('Save', 'احفظ')} dirty={draft.dirty} invalid={invalid || draft.value.trim() === ''} saving={isPending('deal-value')} onDiscard={draft.reset} onSave={() => void saveDeal()} />
    </div>
  );

  return (
    <>
      <div aria-live="polite">
        {m.spend <= 0 ? (
          <Answer>{tr(`You spent nothing on ads in ${span}.`, `ما صرفتش حاجة على الإعلانات في ${span}.`)}</Answer>
        ) : m.deal <= 0 ? (
          <Answer note={tr(`In ${span} you spent ${egp(m.spend)} on ads.`, `في ${span} صرفت ${egp(m.spend)} على الإعلانات.`)}>
            {tr('One number is missing to know: what a buyer pays you.', 'ناقص رقم واحد عشان تعرف: العميل بيدفعلك كام.')}
          </Answer>
        ) : (
          <Answer note={tr(`In ${span} you spent ${egp(m.spend)} and about ${egp(m.revenue)} came back.`, `في ${span} صرفت ${egp(m.spend)}، ورجعلك حوالي ${egp(m.revenue)}.`)}>
            <strong className={cx('font-semibold', m.net >= 0 ? 'text-good' : 'text-bad')}>{m.net >= 0 ? tr('Yes.', 'أيوه.') : tr('Not yet.', 'لسه لأ.')}</strong>{' '}
            {m.net >= 0
              ? tr(`The ads brought back about ${egp(m.net)} more than they cost.`, `الإعلانات رجّعت اللي صرفته وفوقه حوالي ${egp(m.net)}.`)
              : tr(`About ${egp(-m.net)} is still missing to cover the cost.`, `ناقص حوالي ${egp(-m.net)} عشان ترجّع اللي صرفته.`)}
          </Answer>
        )}
      </div>

      {missing && <Panel>{form}</Panel>}

      <More label={tr('Show me the sums', 'وريني الحسبة')} open={!missing && draft.dirty}>
        <Panel>
          <div className="space-y-7">
            <Segmented<Period>
              label={tr('Period', 'الفترة')}
              value={period}
              onChange={setPeriod}
              options={[{ value: '7', label: tr('Last 7 days', 'آخر 7 أيام') }, { value: '30', label: tr('Last 30 days', 'آخر 30 يوم') }]}
            />
            {!missing && form}
            <Field
              label={tr('Out of 100 who write to you, how many buy?', 'من كل 100 بيكلموك، كام واحد بيشتري؟')}
              hint={
                m.leads
                  ? tr(`On record: ${m.won} of ${m.leads} bought. Move it to see what changes.`, `المتسجل عندك: ${m.won} من ${m.leads} اشتروا. حرّكه وشوف الفرق.`)
                  : tr('Nobody wrote to you in this period.', 'محدش كلمك في الفترة دي.')
              }
            >
              {(a) => (
                <div className="flex items-center gap-4">
                  <input {...a} type="range" min={1} max={60} value={m.rate} onChange={(e) => setRate(Number(e.target.value))} className={SLIDER} style={{ ['--fill' as string]: `${((m.rate - 1) / 59) * 100}%` }} />
                  <output htmlFor={a.id} className="w-10 text-end text-lg font-semibold tnum">{m.rate}</output>
                </div>
              )}
            </Field>
            <dl className="divide-y divide-line border-t border-line">
              <Figure label={tr('Spent on ads', 'صرفت على الإعلانات')}>{egp(m.spend)}</Figure>
              <Figure label={tr('Wrote on WhatsApp', 'كلموك على واتساب')} note={m.costPerLead !== null ? tr(`${egp(m.costPerLead)} each, from ads or not`, `الواحد كلفك ${egp(m.costPerLead)}، من الإعلانات أو من غيرها`) : undefined}>
                {fmtNumber(m.leads, locale)}
              </Figure>
              <Figure label={tr('Will buy, about', 'اللي هيشتروا تقريباً')}>{dec(m.deals)}</Figure>
              {m.deal > 0 && <Figure label={tr('Comes back, about', 'اللي هيرجعلك تقريباً')}>{egp(m.revenue)}</Figure>}
              {m.roas !== null && <Figure label={tr(`Every ${egp(100)} brings back`, `كل ${egp(100)} بترجّع`)}>{egp(m.roas * 100)}</Figure>}
              {m.breakEvenLeads !== null && m.spend > 0 && (
                <Figure
                  label={tr('People needed to cover the cost', 'محتاج كام واحد يكلمك عشان تغطي')}
                  note={m.leads >= m.breakEvenLeads ? tr('You have them', 'وصلتلهم خلاص') : tr(`${m.breakEvenLeads - m.leads} to go`, `ناقص ${m.breakEvenLeads - m.leads}`)}
                >
                  {fmtNumber(m.breakEvenLeads, locale)}
                </Figure>
              )}
            </dl>
            <p className="text-sm text-ink-3">{tr('An estimate. Product cost, salaries and other expenses are not counted.', 'ده تقدير، ومش محسوب فيه تمن البضاعة ولا المرتبات ولا باقي المصاريف.')}</p>
          </div>
        </Panel>
      </More>
    </>
  );
}
