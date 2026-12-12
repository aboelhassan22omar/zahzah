import { useMemo, useState } from 'react';
import { ChevronLeft, ExternalLink, Images, SlidersHorizontal } from 'lucide-react';
import type { ContentPost, MediaType, PlatformFilter } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { Button, EmptyState, Field, Modal, Panel, Select } from '../../ui';
import { PLATFORM_NAME } from '../../ui/PlatformMark';
import { cairoDay, cx, fmtNumber } from '../../lib/format';
import { DownloadMedia, PostVisual } from './PostVisual';
import { PostCopy, PostWhere } from './PostReview';
import { engagementRate, isQueued, publishedOn, sayDay, seenBy } from './posts';

type Sort = 'newest' | 'views' | 'rate';
const PAGE = 10;

const ORDER: Record<Sort, (a: ContentPost, b: ContentPost) => number> = {
  newest: (a, b) => publishedOn(b).localeCompare(publishedOn(a)),
  views: (a, b) => seenBy(b) - seenBy(a),
  rate: (a, b) => engagementRate(b) - engagementRate(a),
};

/** Other published posts of the same project and kind: what "usual" means here. */
const peersOf = (post: ContentPost, posts: ContentPost[]) =>
  posts.filter((p) => p.id !== post.id && !isQueued(p) && p.projectId === post.projectId && p.mediaType === post.mediaType);

/** Percent above or below the average of the others; null when there is nothing to compare with. */
function versus(post: ContentPost, peers: ContentPost[], of: (p: ContentPost) => number): number | null {
  // A platform that does not report a figure sends 0: that is not a result.
  const known = peers.filter((p) => of(p) > 0);
  if (!known.length || of(post) <= 0) return null;
  const avg = known.reduce((s, p) => s + of(p), 0) / known.length;
  return ((of(post) - avg) / avg) * 100;
}

/** Smaller swings than this are noise. */
const USUAL = 10;

function Verdict({ post }: { post: ContentPost }) {
  const { state, tr } = useOrbit();
  // Accounts and plays are different things: only compare like with like.
  const diff = versus(post, peersOf(post, state.posts), (p) => (post.reach ? p.reach : p.views));
  if (diff === null) return null;
  if (diff > USUAL) return <span className="font-medium text-good">{tr('Better than usual', 'أحسن من المعتاد')}</span>;
  if (diff < -USUAL) return <span className="font-medium text-bad">{tr('Less than usual', 'أقل من المعتاد')}</span>;
  return <span className="font-medium text-ink-2">{tr('About as usual', 'زي المعتاد')}</span>;
}

function Seen({ post }: { post: ContentPost }) {
  const { tr, locale } = useOrbit();
  if (!seenBy(post)) return <span className="text-ink-2">{tr('No numbers yet', 'الأرقام لسه ما وصلتش')}</span>;
  const n = <strong className="font-semibold tnum">{fmtNumber(seenBy(post), locale)}</strong>;
  return post.reach ? <span>{tr('Seen by', 'شافه')} {n} {tr('people', 'شخص')}</span> : <span>{tr('Watched', 'اتشاف')} {n} {tr('times', 'مرة')}</span>;
}

export function Published({ showQueue }: { showQueue: () => void }) {
  const { state, inScope, platform, setPlatform, tr, locale } = useOrbit();
  const [sort, setSort] = useState<Sort>('newest');
  const [media, setMedia] = useState<'all' | MediaType>('all');
  const [boost, setBoost] = useState<'all' | 'boosted' | 'organic'>('all');
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  // The platform choice is shared with other screens: never let it hide posts silently.
  const [filters, setFilters] = useState(platform !== 'all');

  const all = useMemo(() => inScope(state.posts).filter((p) => !isQueued(p)), [inScope, state.posts]);
  const rows = useMemo(
    () =>
      all
        .filter((p) => (platform === 'all' || p.platform === platform) && (media === 'all' || p.mediaType === media) && (boost === 'all' || p.isBoosted === (boost === 'boosted')))
        .sort(ORDER[sort]),
    [all, platform, media, boost, sort],
  );
  const opened = openId ? state.posts.find((p) => p.id === openId) : undefined;

  if (!all.length) {
    return (
      <Panel>
        <EmptyState icon={Images} title={tr('Nothing published yet', 'لسه مفيش حاجة نزلت')} action={<Button onClick={showQueue}>{tr('See what is coming', 'شوف اللي جاي')}</Button>}>
          {tr('When a post goes out, you see here how many people saw it.', 'أول ما بوست ينزل، هتشوف هنا كام واحد شافه.')}
        </EmptyState>
      </Panel>
    );
  }

  return (
    <>
      <div>
        <Button icon={SlidersHorizontal} aria-expanded={filters} onClick={() => setFilters(!filters)}>{filters ? tr('Hide the filter', 'اقفل الفلتر') : tr('Filter and sort', 'فلتر وترتيب')}</Button>
        {filters && (
          <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={tr('Show first', 'مين الأول')}>
              {(a) => (
                <Select {...a} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="newest">{tr('The newest', 'الأجدد')}</option>
                  <option value="views">{tr('Seen the most', 'أكتر واحد اتشاف')}</option>
                  <option value="rate">{tr('People reacted the most', 'أكتر واحد اتفاعلوا معاه')}</option>
                </Select>
              )}
            </Field>
            <Field label={tr('Where', 'نزل فين')}>
              {(a) => (
                <Select {...a} value={platform} onChange={(e) => setPlatform(e.target.value as PlatformFilter)}>
                  <option value="all">{tr('Everywhere', 'كل الأماكن')}</option>
                  {(['facebook', 'instagram', 'tiktok'] as const).map((p) => <option key={p} value={p}>{PLATFORM_NAME[p][locale]}</option>)}
                </Select>
              )}
            </Field>
            <Field label={tr('Kind', 'النوع')}>
              {(a) => (
                <Select {...a} value={media} onChange={(e) => setMedia(e.target.value as typeof media)}>
                  <option value="all">{tr('Pictures and videos', 'صور وفيديوهات')}</option>
                  <option value="image">{tr('Pictures', 'صور بس')}</option>
                  <option value="short_video">{tr('Videos', 'فيديوهات بس')}</option>
                </Select>
              )}
            </Field>
            <Field label={tr('Paid ad', 'الإعلان')}>
              {(a) => (
                <Select {...a} value={boost} onChange={(e) => setBoost(e.target.value as typeof boost)}>
                  <option value="all">{tr('With or without an ad', 'عليه إعلان أو لأ')}</option>
                  <option value="boosted">{tr('With an ad', 'عليه إعلان')}</option>
                  <option value="organic">{tr('Without an ad', 'من غير إعلان')}</option>
                </Select>
              )}
            </Field>
          </div>
        )}
      </div>

      <Panel flush>
        {!rows.length ? (
          <EmptyState
            title={tr('No posts like that', 'مفيش بوستات بالشكل ده')}
            action={<Button onClick={() => { setPlatform('all'); setMedia('all'); setBoost('all'); }}>{tr('Show them all', 'وريني الكل')}</Button>}
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.slice(0, limit).map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpenId(p.id)} className="flex w-full items-center gap-4 px-4 py-3.5 text-start transition-colors hover:bg-raised focus-visible:outline-offset-[-2px] sm:px-5">
                  <PostVisual post={p} thumb className="h-20! w-16! rounded-lg!" />
                  <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-6">
                    <span className="block min-w-0 sm:flex-1">
                      <span className="line-clamp-2 text-base font-medium leading-snug sm:line-clamp-1"><bdi>{p.title}</bdi></span>
                      <span className="mt-0.5 block text-ink-3">{tr('Went out', 'نزل')} {sayDay(cairoDay(publishedOn(p)), locale)}</span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-3 sm:mt-0 sm:w-44 sm:flex-col">
                      <Seen post={p} />
                      <Verdict post={p} />
                    </span>
                  </span>
                  <ChevronLeft className="size-5 shrink-0 text-ink-3 ltr:-scale-x-100 max-sm:hidden" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {rows.length > limit && (
          <div className="border-t border-line p-4">
            <Button onClick={() => setLimit(limit + PAGE)} className="w-full">{tr('Show me more', 'وريني كمان')}</Button>
          </div>
        )}
      </Panel>
      {opened && <Results post={opened} onClose={() => setOpenId(null)} />}
    </>
  );
}

function Results({ post, onClose }: { post: ContentPost; onClose: () => void }) {
  const { state, tr, locale, projectName } = useOrbit();
  const [copy, setCopy] = useState(false);
  const peers = peersOf(post, state.posts);
  const brand = projectName(post.projectId);
  const video = post.mediaType === 'short_video';
  const metrics: { label: string; of: (p: ContentPost) => number }[] = [
    { label: tr('People who saw it', 'كام شخص شافه'), of: (p) => p.reach },
    { label: tr('Times it was seen', 'اتشاف كام مرة'), of: (p) => p.views },
    { label: tr('Likes', 'لايكات'), of: (p) => p.likes },
    { label: tr('Comments', 'كومنتات'), of: (p) => p.comments },
    { label: tr('Shared it', 'عملوا شير'), of: (p) => p.shares },
    { label: tr('Saved it for later', 'حفظوه عندهم'), of: (p) => p.saves },
    { label: tr('Tapped the link', 'داسوا على اللينك'), of: (p) => p.clicks },
    { label: tr('Reacted, out of every 100 people', 'اتفاعلوا، من كل 100 شافوه'), of: engagementRate },
  ];

  return (
    <Modal
      side="end"
      width="max-w-xl"
      title={post.title}
      description={<>{tr('Went out', 'نزل')} {sayDay(cairoDay(publishedOn(post)), locale)}</>}
      closeLabel={tr('Close', 'اقفل')}
      onClose={onClose}
      footer={post.platformUrl && (
        <a
          href={post.platformUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-line-strong px-4.5 text-[0.9375rem] font-medium transition-colors hover:bg-hover max-sm:w-full"
        >
          {tr(`Open it on ${PLATFORM_NAME[post.platform].en}`, `افتحه على ${PLATFORM_NAME[post.platform].ar}`)}
          <ExternalLink className="size-4" aria-hidden />
        </a>
      )}
    >
      <div className="flex items-center gap-5">
        <div className="w-32 shrink-0">
          <PostVisual post={post} className="rounded-control" />
        </div>
        <div className="min-w-0 space-y-1.5">
          <p className="text-lg leading-snug"><Seen post={post} /></p>
          <p className="text-base"><Verdict post={post} /></p>
          <p className="text-ink-2"><PostWhere post={post} /></p>
          {post.isBoosted && <p className="text-ink-2">{tr('It has a paid ad', 'عليه إعلان')}</p>}
          <DownloadMedia post={post} className="mt-1 h-10! px-4!" />
        </div>
      </div>

      <dl className="mt-6 divide-y divide-line border-y border-line">
        {metrics.map((m) => {
          const value = m.of(post);
          const diff = versus(post, peers, m.of);
          const pct = Math.round(Math.abs(diff ?? 0));
          return (
            <div key={m.label} className="flex min-h-12 items-center gap-3 py-2">
              <dt className="min-w-0 flex-1 text-ink-2">{m.label}</dt>
              <dd className="text-base font-semibold tnum">{m.of === engagementRate ? Number(value.toFixed(1)) : fmtNumber(value, locale)}</dd>
              {peers.length > 0 && (
                <dd className={cx('w-24 shrink-0 text-end text-[0.8125rem]', diff === null || pct <= USUAL ? 'text-ink-3' : diff > 0 ? 'text-good' : 'text-bad')}>
                  {diff === null ? '' : pct <= USUAL ? tr('as usual', 'زي المعتاد') : diff > 0 ? tr(`${pct}% more`, `أكتر بـ ${pct}%`) : tr(`${pct}% less`, `أقل بـ ${pct}%`)}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      <p className="mt-3 text-[0.8125rem] text-ink-3">
        {peers.length
          ? tr(`“Usual” is the average of the other ${video ? 'videos' : 'pictures'} from ${brand}.`, `المعتاد يعني متوسط ${video ? 'الفيديوهات' : 'الصور'} التانية بتاعة ${brand}.`)
          : tr(`Nothing else like it from ${brand} to compare with yet.`, `لسه مفيش حاجة زيه عند ${brand} نقارنه بيها.`)}
      </p>

      <Button aria-expanded={copy} onClick={() => setCopy(!copy)} className="mt-5 w-full">{copy ? tr('Hide the text', 'اخفي الكلام') : tr('Show me the text', 'وريني الكلام اللي نزل')}</Button>
      {copy && <div className="pt-5"><PostCopy post={post} /></div>}
    </Modal>
  );
}
