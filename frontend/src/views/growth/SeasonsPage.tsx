import { useOrbit } from '../../app/OrbitContext';
import { addDays } from '../../data/dates';
import { Panel } from '../../ui';
import { cairoDay, countAr, cx, fmtDay, fmtWeekday } from '../../lib/format';
import { daysBetween, LEAD_DAYS, upcomingSeasons, type Season } from './seasons';
import { Answer, inDays, More, type BrandPageProps } from './shared';

export function SeasonsPage({ brand }: BrandPageProps) {
  const { state, tr, isAr, locale } = useOrbit();
  const today = cairoDay();
  const seasons = upcomingSeasons(today);
  const next = seasons.find((s) => !s.weekly);
  const queued = state.posts.filter((p) => p.projectId === brand.id && p.status !== 'published').map((p) => cairoDay(p.scheduledFor));
  const countFor = (s: Season) => queued.filter((d) => d >= today && d >= s.start && d <= s.end).length;
  const makeOn = next && addDays(next.start, -LEAD_DAYS);

  return (
    <>
      {next && makeOn && (
        <Answer
          note={
            makeOn > today
              ? tr(`Its posts start being made on ${fmtDay(makeOn, locale)}. Nothing for you to do.`, `بوستاته هتبدأ تتجهز يوم ${fmtDay(makeOn, locale)}. مش محتاج تعمل حاجة.`)
              : tr('Its posts are being made now.', 'بوستاته بتتجهز دلوقتي.')
          }
        >
          {isAr ? `أقرب موسم: ${next.titleAr}، ${inDays(daysBetween(today, next.start), tr)}.` : `The next one is ${next.title}, ${inDays(daysBetween(today, next.start), tr)}.`}
        </Answer>
      )}
      <Panel flush>
        <ul className="divide-y divide-line">
          {seasons.slice(0, 3).map((s) => <SeasonRow key={s.id} season={s} today={today} queued={countFor(s)} />)}
        </ul>
      </Panel>
      <More label={tr('Show me the whole year', 'وريني السنة كلها')}>
        <Panel flush>
          <ul className="divide-y divide-line">
            {seasons.slice(3).map((s) => <SeasonRow key={s.id} season={s} today={today} queued={countFor(s)} />)}
          </ul>
        </Panel>
        <p className="text-sm text-ink-3">{tr('Football match nights are not here: no match schedule is connected.', 'ليالي ماتشات الكورة مش هنا، عشان مفيش جدول ماتشات متوصل.')}</p>
      </More>
    </>
  );
}

function SeasonRow({ season: s, today, queued }: { season: Season; today: string; queued: number }) {
  const { tr, isAr, locale } = useOrbit();
  const days = daysBetween(today, s.start);
  const soon = days <= LEAD_DAYS;
  return (
    <li className="px-5 py-4.5">
      <h2 className="text-base font-semibold">{isAr ? s.titleAr : s.title}</h2>
      <p className="mt-0.5 font-medium">
        {s.weekly ? tr('Every week', 'كل أسبوع') : `${fmtWeekday(s.start, locale, 'long')} ${fmtDay(s.start, locale)}`}
        {isAr ? '، ' : ', '}
        {inDays(days, tr)}
        {s.approximate && <span className="font-normal text-ink-3"> {tr('(may move by a day)', '(ممكن يفرق يوم)')}</span>}
      </p>
      <p className="mt-1.5 max-w-[60ch] text-ink-2">{isAr ? s.themeAr : s.theme}</p>
      <p className="mt-1 text-sm text-ink-3">{tr('Made for you: ', 'هيتجهزلك: ')}{isAr ? s.outputAr : s.output}</p>
      {soon && (
        <p className={cx('mt-1 text-sm', queued ? 'text-good' : 'text-warn')}>
          {queued
            ? tr(`${queued} ${queued === 1 ? 'post is' : 'posts are'} lined up for these days`, `${countAr(queued, 'بوست واحد جاهز', 'بوستين جاهزين', 'بوستات جاهزة', 'بوست جاهز')} للأيام دي`)
            : tr('No posts for these days yet', 'لسه مفيش بوستات للأيام دي')}
        </p>
      )}
    </li>
  );
}
