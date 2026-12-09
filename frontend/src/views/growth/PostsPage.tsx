import { ExternalLink } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { PLATFORM_NAME } from '../../ui/PlatformMark';
import { Button, Panel } from '../../ui';
import { cairoDay, cx, fmtDay, fmtEgp, fmtNumber } from '../../lib/format';
import { BOOST_DAYS, BOOST_MIN, findEvergreen, findWinners, REST_DAYS } from './returns';
import { Answer, CopyButton, More, type BrandPageProps } from './shared';

type Winner = ReturnType<typeof findWinners>['winners'][number];
type Repeat = ReturnType<typeof findEvergreen>[number];

export function PostsPage({ brand }: BrandPageProps) {
  const { state, tr, isAr, locale, navigate } = useOrbit();
  const { winners, best, enough } = findWinners(state.posts, state.campaigns, brand.id);
  const repeats = findEvergreen(state.posts, brand.id, cairoDay());
  const ready = repeats.filter((r) => r.ready);
  const n = (x: number) => fmtNumber(x, locale);
  const top = winners[0];

  return (
    <>
      <Answer
        note={
          ready.length > 0 ? tr('Good posts you can run again are below.', 'وتحت بوستات نجحت وينفع تعيدها دلوقتي.')
          : repeats.length > 0 ? tr(`Nothing to repeat yet. The first is ready on ${fmtDay(repeats[0].readyOn, locale)}.`, `ومفيش بوست ينفع تعيده دلوقتي. أقرب واحد يوم ${fmtDay(repeats[0].readyOn, locale)}.`)
          : undefined
        }
      >
        {top ? (
          isAr ? <>زوّد فلوس على «<bdi>{top.post.title}</bdi>». جاب {n(top.post.views)} مشاهدة لوحده، والعادي بتاعك {n(top.baseline)}.</>
          : <>Put money on “<bdi>{top.post.title}</bdi>”. It got {n(top.post.views)} views by itself; your usual is {n(top.baseline)}.</>
        ) : enough ? (
          tr('Keep your money for now. No post did much better than the rest.', 'وفّر فلوسك دلوقتي. مفيش بوست سابق الباقي بكتير.')
        ) : (
          tr('Too early to say. At least 4 published posts are needed.', 'لسه بدري. محتاجين 4 بوستات على الأقل ينزلوا من غير إعلان.')
        )}
      </Answer>

      {winners.length > 0 && (
        <Panel flush title={tr('Put money on it', 'زوّد عليه فلوس')}>
          <ul className="divide-y divide-line">
            {winners.map((w, i) => <WinnerRow key={w.post.id} w={w} first={i === 0} />)}
          </ul>
        </Panel>
      )}

      {ready.length > 0 && (
        <Panel flush title={tr('Run it again', 'أعيده دلوقتي')}>
          <RepeatRows rows={ready} />
          <div className="border-t border-line px-5 py-4">
            <p className="text-ink-2">{tr('Copy the text, then paste it into a coming post.', 'انسخ الكلام، وبعدين حطه في بوست من البوستات الجاية.')}</p>
            <Button className="mt-3" onClick={() => navigate('content-monitor')}>{tr('Go to posts', 'روح للبوستات')}</Button>
          </div>
        </Panel>
      )}

      <More label={tr('How is this decided?', 'بنختارهم إزاي؟')}>
        <Panel>
          <ul className="space-y-3 text-ink-2">
            <li>
              {tr(
                `Worth money: at least ${BOOST_MIN} times the usual views of your posts that had no money behind them.`,
                `يستاهل فلوس: مشاهداته ${BOOST_MIN} مرة أو أكتر من العادي بتاع بوستاتك اللي من غير إعلان.`,
              )}
            </li>
            {!top && enough && best && (
              <li>
                {isAr ? <>أقرب واحد دلوقتي «<bdi>{best.post.title}</bdi>»: {n(best.post.views)} مشاهدة، والعادي {n(best.baseline)}.</>
                : <>The closest now is “<bdi>{best.post.title}</bdi>”: {n(best.post.views)} views, the usual is {n(best.baseline)}.</>}
              </li>
            )}
            <li>{tr(`Worth repeating: better than your average, and ${REST_DAYS} days have passed.`, `ينفع يتعاد: أحسن من المتوسط بتاعك، وعدّى عليه ${REST_DAYS} يوم.`)}</li>
          </ul>
        </Panel>
        {repeats.length > ready.length && (
          <Panel flush title={tr('Can run again later', 'ينفع تعيدهم بعدين')}>
            <RepeatRows rows={repeats.filter((r) => !r.ready)} />
          </Panel>
        )}
      </More>
    </>
  );
}

function WinnerRow({ w, first }: { w: Winner; first: boolean }) {
  const { tr, locale } = useOrbit();
  const egp = (x: number) => fmtEgp(x, locale);
  return (
    <li className="px-5 py-5">
      <p className="text-base font-semibold [overflow-wrap:anywhere]"><bdi>{w.post.title}</bdi></p>
      <p className="mt-1.5">
        {tr(`Try ${egp(w.dailyEgp)} a day for ${BOOST_DAYS} days, ${egp(w.dailyEgp * BOOST_DAYS)} in all.`, `جرّب ${egp(w.dailyEgp)} في اليوم لمدة ${BOOST_DAYS} أيام، يعني ${egp(w.dailyEgp * BOOST_DAYS)} كلهم.`)}
      </p>
      <p className="mt-0.5 text-sm text-ink-3">
        {w.fromCampaigns ? tr('Half of what you usually spend a day, as a test.', 'ده نص اللي بتصرفه في اليوم عادةً، كتجربة.') : tr('A small amount, as a test.', 'مبلغ صغير كتجربة.')}
      </p>
      {w.post.platformUrl ? (
        <a
          href={w.post.platformUrl}
          target="_blank"
          rel="noreferrer"
          className={cx('mt-4 inline-flex h-11 items-center gap-2 rounded-control px-4.5 text-[0.9375rem] transition-colors', first ? 'bg-accent font-semibold text-on-accent hover:bg-accent-hover' : 'border border-line-strong font-medium hover:bg-hover')}
        >
          {tr(`Open it on ${PLATFORM_NAME[w.post.platform].en}`, `افتحه على ${PLATFORM_NAME[w.post.platform].ar}`)}
          <ExternalLink className="size-4" aria-hidden />
        </a>
      ) : (
        <p className="mt-3 text-ink-2">{tr(`You will find it on your ${PLATFORM_NAME[w.post.platform].en} page.`, `هتلاقيه في صفحتك على ${PLATFORM_NAME[w.post.platform].ar}.`)}</p>
      )}
    </li>
  );
}

function RepeatRows({ rows }: { rows: Repeat[] }) {
  const { tr, locale } = useOrbit();
  const n = (x: number) => fmtNumber(x, locale);
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.post.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-4.5 sm:flex-nowrap">
          <div className="min-w-0">
            <p className="font-medium [overflow-wrap:anywhere]"><bdi>{r.post.title}</bdi></p>
            <p className="mt-1 text-sm text-ink-2">
              {r.ready
                ? tr(`${n(r.post.views)} views, saved or shared ${n(r.post.saves + r.post.shares)} times`, `جاب ${n(r.post.views)} مشاهدة، واتحفظ واتشير ${n(r.post.saves + r.post.shares)} مرة`)
                : tr(`From ${fmtDay(r.readyOn, locale)}. It got ${n(r.post.views)} views.`, `من يوم ${fmtDay(r.readyOn, locale)}. جاب ${n(r.post.views)} مشاهدة.`)}
            </p>
          </div>
          <CopyButton text={[r.post.caption, r.post.hashtags.join(' ')].filter(Boolean).join('\n\n')} label={tr('Copy its text', 'انسخ كلامه')} />
        </li>
      ))}
    </ul>
  );
}
