import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarPlus, Check, ChevronDown, ChevronLeft, CircleCheck, Clock3, RefreshCw } from 'lucide-react';
import type { ContentPost } from '../../types/domain';
import { addDays } from '../../data/dates';
import { useOrbit } from '../../app/OrbitContext';
import { Button, EmptyState, Panel } from '../../ui';
import { cairoDay, countAr, cx, fmtDay, fmtWeekday } from '../../lib/format';
import { DownloadMedia, PostVisual } from './PostVisual';
import { ChangeForm, FeedPreview, PostSheet, PostWhere, postKey, ReviewBadge, RevisionLine, useWhenLine, type PostDraft } from './PostReview';
import { countPosts, isLate, isQueued, needsReview, publishedOn, sayDay, sayTime, sayWhen } from './posts';

/** Queued posts whose day has passed without going out. */
const LATE = 'late';

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  const next = { ...map };
  delete next[id];
  return next;
}

export function NextDays({ showPublished }: { showPublished: () => void }) {
  const { state, inScope, tr, locale, project, projectName, run, isPending, toast } = useOrbit();
  const whenLine = useWhenLine();
  const today = cairoDay();

  const queue = useMemo(
    () => inScope(state.posts).filter(isQueued).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor) || a.id.localeCompare(b.id)),
    [inScope, state.posts],
  );
  const pending = queue.filter(needsReview);

  const [picked, setPicked] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PostDraft>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [said, setSaid] = useState('');
  const [keys, setKeys] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  const current = pending.find((p) => p.id === picked) ?? pending[0];
  const sheet = sheetId ? queue.find((p) => p.id === sheetId) : undefined;

  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(''), 6000);
    return () => window.clearTimeout(t);
  }, [said]);

  const setDraft = (id: string, d?: PostDraft) => setDrafts((all) => (d ? { ...all, [id]: d } : without(all, id)));
  const setNote = (id: string, n?: string) => setNotes((all) => (n === undefined ? without(all, id) : { ...all, [id]: n }));

  /** The pressed button was disabled while saving and lost focus: give it back, and show the new post from its top. */
  const settle = () =>
    window.setTimeout(() => {
      const el = card.current;
      if (!el) return;
      if (el.getBoundingClientRect().top < 64) el.scrollIntoView({ block: 'start' });
      if (!document.activeElement || document.activeElement === document.body) el.querySelector<HTMLElement>('[data-approve]')?.focus({ preventScroll: true });
    }, 60);

  const approvedLine = (p: ContentPost) => (isLate(p) ? tr('Great, it goes out soon.', 'تمام، هينزل في أقرب وقت') : tr(`Great, it goes out ${sayWhen(p, locale)}.`, `تمام، هينزل ${sayWhen(p, locale)}`));

  const approve = async (p: ContentPost, fromSheet = false) => {
    const i = pending.findIndex((x) => x.id === p.id);
    const next = pending[i + 1] ?? pending.find((x) => x.id !== p.id);
    if (!(await run((r) => r.approvePost(p.id), { key: postKey(p.id) }))) return settle();
    if (fromSheet) {
      setSheetId(null);
      toast(approvedLine(p));
      return;
    }
    if (next) {
      setPicked(next.id);
      setSaid(approvedLine(p));
    } else toast(approvedLine(p));
    settle();
  };

  const regenerate = async (p: ContentPost, fromSheet = false) => {
    let ready = true;
    const ok = await run(
      async (r) => {
        const next = await r.regeneratePost(p.id, notes[p.id]?.trim() || undefined);
        ready = next.posts.find((x) => x.id === p.id)?.approvalStatus !== 'regenerating';
        return next;
      },
      { key: postKey(p.id) },
    );
    if (!ok) return;
    setNote(p.id);
    const line = ready ? tr('Changed. This is the new version.', 'اتغيّر، ودي النسخة الجديدة') : tr('We are writing it again. It comes back here.', 'بنكتبه من جديد، وهيرجعلك هنا');
    if (fromSheet) return toast(line);
    setPicked(p.id);
    setSaid(line);
    settle();
  };

  const approveDay = async (posts: ContentPost[]) => {
    const total = posts.length;
    let done = 0;
    for (const p of posts) {
      setBulk({ done, total });
      if (!(await run((r) => r.approvePost(p.id), { key: postKey(p.id) }))) break;
      done += 1;
    }
    setBulk(null);
    if (done === total) toast(tr(`Great, ${countPosts(done, tr)} will go out on time.`, `تمام، ${countPosts(done, tr)} هينزلوا في معادهم`));
    else toast(tr(`Said yes to ${done} of ${total}. Try the rest again.`, `وافقنا على ${done} من ${total}. جرّب الباقي تاني.`), 'bad');
  };

  const generating = isPending('next-day');
  const generate = async () => {
    const known = new Set(state.posts.map((p) => p.id));
    const added: ContentPost[] = [];
    const ok = await run(
      async (repo) => {
        const next = await repo.generateNextRollingDay(project?.id ?? 'all');
        added.push(...next.posts.filter((p) => isQueued(p) && !known.has(p.id)));
        return next;
      },
      { key: 'next-day' },
    );
    if (!ok) return;
    if (!added.length) {
      toast(tr('No new posts were added', 'مفيش بوستات جديدة اتضافت'), 'bad');
      return;
    }
    const d = cairoDay(added[0].scheduledFor);
    setOpenDay(d);
    const brand = projectName(added[0].projectId);
    toast(tr(`${countPosts(added.length, tr)} ready for ${brand} ${sayDay(d, locale)}`, `جهزنا ${countPosts(added.length, tr)} لـ ${brand} ${sayDay(d, locale)}`));
  };

  const step = (dir: 1 | -1) => {
    if (!current || pending.length < 2) return;
    const at = pending.indexOf(current);
    setPicked(pending[(at + dir + pending.length) % pending.length].id);
    setSaid('');
    settle();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const at = e.target as HTMLElement;
    // Holding Enter on the yes button must not approve the whole queue.
    if (e.repeat && e.key === 'Enter' && at.closest('button')) e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.altKey || at.closest('input, textarea, select, video, dialog')) return;
    // e.code: the physical key, whatever layout is active.
    if (e.code === 'KeyJ' || e.code === 'KeyK') {
      e.preventDefault();
      step(e.code === 'KeyJ' ? 1 : -1);
    } else if (e.code === 'KeyA' && !e.repeat && !bulk && current && !drafts[current.id] && !isPending(postKey(current.id))) {
      e.preventDefault();
      void approve(current);
    }
  };

  const byDay = new Map<string, ContentPost[]>();
  for (const p of queue) {
    const d = isLate(p) ? LATE : cairoDay(p.scheduledFor);
    byDay.set(d, [...(byDay.get(d) ?? []), p]);
  }
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const days = [...(byDay.has(LATE) ? [LATE] : []), ...week, ...[...byDay.keys()].filter((d) => d !== LATE && d > week[6]).sort()];
  const wentOutToday = inScope(state.posts).filter((p) => !isQueued(p) && cairoDay(publishedOn(p)) === today).length;

  const dayName = (d: string) =>
    d === LATE ? tr('Late', 'معادهم فات') : d === today ? tr('Today', 'النهارده') : d === week[1] ? tr('Tomorrow', 'بكرة') : fmtWeekday(d, locale, 'long');
  const dayState = (d: string): { text: string; tone: string; icon?: typeof Check } => {
    const posts = byDay.get(d) ?? [];
    const waiting = posts.filter(needsReview).length;
    if (waiting) return { text: tr(`${waiting} need your yes`, `${countAr(waiting, 'واحد محتاج', 'اتنين محتاجين', 'محتاجين', 'محتاجين')} موافقتك`), tone: 'text-warn', icon: Clock3 };
    if (posts.some((p) => p.approvalStatus === 'regenerating')) return { text: tr('Being rewritten', 'بيتكتب من جديد'), tone: 'text-accent-ink', icon: RefreshCw };
    if (posts.length) return { text: tr('All ready', 'كله جاهز'), tone: 'text-good', icon: Check };
    if (d === today && wentOutToday) return { text: tr('All went out', 'كله نزل'), tone: 'text-good', icon: Check };
    return { text: tr('Empty', 'فاضي'), tone: 'text-ink-3' };
  };
  const row = 'flex min-h-15 w-full items-center gap-3 px-5 py-2 text-start';

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]" onKeyDown={onKeyDown}>
      <div ref={card} className="min-w-0 scroll-mt-20">
        {current ? (
          <ReviewCard
            key={current.id}
            post={current}
            headline={whenLine(current)}
            said={said}
            note={notes[current.id]}
            setNote={(n) => setNote(current.id, n)}
            hasDraft={Boolean(drafts[current.id])}
            locked={bulk !== null}
            onApprove={() => void approve(current)}
            onRegenerate={() => void regenerate(current)}
            onLater={pending.length > 1 ? () => step(1) : undefined}
            onDetails={() => setSheetId(current.id)}
          />
        ) : (
          <Panel>
            {queue.length ? (
              <EmptyState icon={CircleCheck} title={tr('You’re done', 'خلصت، كله جاهز')}>
                {tr('When a new post needs your yes, it shows up here.', 'أول ما بوست يحتاج موافقتك هتلاقيه هنا.')}
              </EmptyState>
            ) : (
              <EmptyState
                icon={CalendarPlus}
                title={tr('No posts yet', 'مفيش بوستات جاية')}
                action={<Button variant="primary" icon={CalendarPlus} loading={generating} onClick={() => void generate()}>{tr('Prepare a day', 'جهّز أول يوم')}</Button>}
              >
                {tr('We write them, you say yes or change them.', 'إحنا بنجهزهم، وإنت توافق أو تغيّر.')}
              </EmptyState>
            )}
          </Panel>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        <Panel title={tr('The coming days', 'الأيام الجاية')} flush>
          <ul className="divide-y divide-line">
            {days.map((d) => {
              const posts = byDay.get(d) ?? [];
              const s = dayState(d);
              const open = openDay === d && posts.length > 0;
              const toApprove = posts.filter((p) => needsReview(p) && !drafts[p.id]);
              const wentOut = d === today && !posts.length && wentOutToday > 0;
              const Arrow = wentOut ? ChevronLeft : ChevronDown;
              const line = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium leading-snug">{dayName(d)}</span>
                    {d !== LATE && <span className="block text-[0.8125rem] text-ink-3 tnum">{fmtDay(d, locale)}</span>}
                  </span>
                  <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap font-medium', s.tone)}>
                    {s.icon && <s.icon className="size-4" aria-hidden />}
                    {s.text}
                  </span>
                </>
              );
              return (
                <li key={d}>
                  {posts.length || wentOut ? (
                    <button
                      type="button"
                      aria-expanded={wentOut ? undefined : open}
                      onClick={() => (wentOut ? showPublished() : setOpenDay(open ? null : d))}
                      className={cx(row, 'transition-colors hover:bg-raised focus-visible:outline-offset-[-2px]')}
                    >
                      {line}
                      <Arrow className={cx('size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180', wentOut && 'ltr:-scale-x-100')} aria-hidden />
                    </button>
                  ) : (
                    <div className={row}>
                      {line}
                      <span className="w-4 shrink-0" />
                    </div>
                  )}
                  {open && (
                    <div className="border-t border-line bg-raised pb-3">
                      <ul>
                        {posts.map((p) => (
                          <li key={p.id}>
                            <button type="button" onClick={() => setSheetId(p.id)} className="flex min-h-18 w-full items-center gap-3 px-5 py-2.5 text-start transition-colors hover:bg-hover focus-visible:outline-offset-[-2px]">
                              <PostVisual post={p} thumb />
                              <span className="min-w-0 flex-1">
                                <span className="line-clamp-1 font-medium"><bdi>{p.title}</bdi></span>
                                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-ink-2">
                                  {d === LATE ? fmtDay(cairoDay(p.scheduledFor), locale) : sayTime(p.scheduledFor, locale)}
                                  {drafts[p.id] ? <span className="text-warn">{tr('Edits not saved', 'تعديل ما اتحفظش')}</span> : <ReviewBadge post={p} />}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {toApprove.length > 1 && (
                        <div className="px-5 pt-2">
                          <Button icon={Check} loading={bulk !== null} onClick={() => void approveDay(toApprove)} className="w-full">
                            {bulk
                              ? tr(`${bulk.done + 1} of ${bulk.total}`, `${bulk.done + 1} من ${bulk.total}`)
                              : tr(`Say yes to all ${toApprove.length}`, toApprove.length === 2 ? 'وافق على الاتنين' : `وافق على الـ ${toApprove.length} كلهم`)}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {queue.length > 0 && (
            <div className="border-t border-line p-4">
              <Button icon={CalendarPlus} loading={generating} onClick={() => void generate()} className="w-full">{tr('Prepare one more day', 'جهّز يوم كمان')}</Button>
            </div>
          )}
        </Panel>
        {current && (
          <div className="hidden lg:block">
            <Button variant="ghost" aria-expanded={keys} onClick={() => setKeys(!keys)}>{tr('Use the keyboard', 'اشتغل بالكيبورد')}</Button>
            {keys && (
              <p className="px-4.5 pt-1 text-ink-2">
                {/* The Arabic letters printed on the same physical keys. */}
                {tr('A: yes. J: next post. K: the one before.', 'زرار ش: موافق. زرار ت: اللي بعده. زرار ن: اللي قبله.')}
              </p>
            )}
          </div>
        )}
      </div>

      {sheet && (
        <PostSheet
          key={sheet.id}
          post={sheet}
          draft={drafts[sheet.id]}
          setDraft={(d) => setDraft(sheet.id, d)}
          note={notes[sheet.id]}
          setNote={(n) => setNote(sheet.id, n)}
          locked={bulk !== null}
          approve={() => void approve(sheet, true)}
          regenerate={() => void regenerate(sheet, true)}
          onClose={() => setSheetId(null)}
        />
      )}
    </div>
  );
}

/** One post, one question: does it go out? */
function ReviewCard({ post, headline, said, note, setNote, hasDraft, locked, onApprove, onRegenerate, onLater, onDetails }: {
  post: ContentPost;
  headline: string;
  /** What happened to the previous post. Shown next to the buttons: a toast would cover them on a phone. */
  said: string;
  note?: string;
  setNote: (n?: string) => void;
  hasDraft: boolean;
  locked: boolean;
  onApprove: () => void;
  onRegenerate: () => void;
  onLater?: () => void;
  onDetails: () => void;
}) {
  const { tr, isPending } = useOrbit();
  const waiting = isPending(postKey(post.id));
  const big = 'h-13! flex-1 text-base! md:flex-none';
  return (
    <section aria-label={tr('Post waiting for your yes', 'بوست محتاج موافقتك')} className="panel gap-x-7 p-4 sm:p-5 md:grid md:grid-cols-[auto_minmax(0,1fr)] md:grid-rows-[auto_1fr]">
      <header className="mb-4 space-y-1.5 md:col-start-2 md:mb-6 md:pt-2">
        <h2 className="text-lg font-semibold leading-snug md:text-xl md:leading-snug">{headline}</h2>
        <p className="text-ink-2"><PostWhere post={post} /></p>
        <RevisionLine post={post} />
      </header>
      <div className="pop-in md:col-start-1 md:row-span-2 md:row-start-1">
        <FeedPreview post={post} className={cx('mx-auto', post.mediaType === 'short_video' ? 'max-w-72 md:w-72' : 'max-w-md md:w-88')} />
        <div className="mt-3 flex justify-center"><DownloadMedia post={post} /></div>
      </div>
      {note !== undefined ? (
        <ChangeForm post={post} note={note} setNote={setNote} onSubmit={onRegenerate} className="pt-5 md:col-start-2 md:pt-0" />
      ) : (
        <>
          {/* Phones: stays above the bottom bar while the post is read. */}
          <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 rounded-[20px] border border-line bg-surface px-4 py-3 shadow-float sm:-mx-5 sm:px-5 md:static md:col-start-2 md:m-0 md:border-0 md:p-0">
            <p role="status" className={cx('flex items-center gap-1.5 font-medium text-good', said && 'pb-2.5')}>
              {said && <CircleCheck className="size-4 shrink-0" aria-hidden />}
              {said}
            </p>
            <div className="flex gap-3 md:flex-col">
              {hasDraft ? (
                <Button variant="primary" onClick={onDetails} className={big}>{tr('Finish your edits', 'كمّل التعديل')}</Button>
              ) : (
                <>
                  <Button variant="primary" icon={Check} data-approve loading={waiting} disabled={locked} onClick={onApprove} className={big}>{tr('Yes, post it', 'موافق')}</Button>
                  <Button disabled={waiting || locked} onClick={() => setNote('')} className={big}>{tr('Change it', 'غيّره')}</Button>
                </>
              )}
            </div>
            <MoreActions onLater={onLater} onDetails={onDetails} className="mt-4 hidden flex-col md:flex" />
          </div>
          <MoreActions onLater={onLater} onDetails={onDetails} className="flex justify-between md:hidden" />
        </>
      )}
    </section>
  );
}

function MoreActions({ onLater, onDetails, className }: { onLater?: () => void; onDetails: () => void; className: string }) {
  const { tr } = useOrbit();
  return (
    <div className={className}>
      <Button variant="ghost" onClick={onDetails} className="max-md:px-2">{tr('Details and editing', 'التفاصيل والتعديل')}</Button>
      {onLater && <Button variant="ghost" onClick={onLater} className="max-md:px-2">{tr('Leave it for later', 'سيبه لبعدين')}</Button>}
    </div>
  );
}
