import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Clock3, LoaderCircle, PencilLine, RefreshCw } from 'lucide-react';
import type { ContentPost } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { PLATFORM_NAME, PlatformMark } from '../../ui/PlatformMark';
import { Badge, Button, Field, Input, Modal, Textarea } from '../../ui';
import { cx } from '../../lib/format';
import { DownloadMedia, PostVisual } from './PostVisual';
import { brandMark } from './brandPalette';
import { formatName, isLate, isQueued, parseHashtags, parseScene, sayWhen, type Tr } from './posts';

export interface PostDraft {
  title: string;
  caption: string;
  hashtags: string;
  ctaText: string;
}

/** Pending key shared by everything that changes one post. */
export const postKey = (id: string) => `post:${id}`;

const draftOf = (p: ContentPost): PostDraft => ({ title: p.title, caption: p.caption, hashtags: p.hashtags.join(' '), ctaText: p.ctaText });

export function ReviewBadge({ post }: { post: ContentPost }) {
  const { tr } = useOrbit();
  if (!isQueued(post)) return <Badge tone="good" icon={Check}>{tr('Published', 'نزل')}</Badge>;
  if (post.approvalStatus === 'approved') return <Badge tone="good" icon={Check}>{tr('Ready', 'جاهز')}</Badge>;
  if (post.approvalStatus === 'regenerating') return <Badge tone="accent" icon={RefreshCw}>{tr('Being rewritten', 'بيتكتب من جديد')}</Badge>;
  return <Badge tone="warn" icon={Clock3}>{tr('Needs your OK', 'محتاج موافقتك')}</Badge>;
}

/** "فيديو على إنستجرام", plus the project when several are shown. */
export function PostWhere({ post }: { post: ContentPost }) {
  const { tr, project, projectName, locale } = useOrbit();
  const name = PLATFORM_NAME[post.platform];
  return (
    <span className="inline-flex items-center gap-x-2">
      <span aria-hidden="true" className="inline-flex"><PlatformMark platform={post.platform} locale={locale} className="text-ink-3" /></span>
      <span>
        {formatName(post.mediaType, tr)} {tr(`on ${name.en}`, `على ${name.ar}`)}
        {!project && tr(` for ${projectName(post.projectId)}`, `، ${projectName(post.projectId)}`)}
      </span>
    </span>
  );
}

export function useWhenLine() {
  const { tr, locale } = useOrbit();
  return (p: ContentPost) => {
    if (p.approvalStatus === 'approved') return isLate(p) ? tr('Its time passed. It goes out soon.', 'معاده فات، وهينزل في أقرب وقت') : tr(`Goes out ${sayWhen(p, locale)}`, `هينزل ${sayWhen(p, locale)}`);
    return isLate(p) ? tr('Its time passed. Say yes and it goes out soon.', 'معاده فات. لو وافقت هينزل في أقرب وقت') : tr(`If you say yes, it goes out ${sayWhen(p, locale)}`, `لو وافقت، هينزل ${sayWhen(p, locale)}`);
  };
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-1 text-sm font-semibold text-ink-2">{title}</h3>
      {children}
    </div>
  );
}

/** Trade words the generator may leave in a scene label. */
function sceneLabel(label: string, tr: Tr): string {
  if (/^(hook|هوك)$/i.test(label)) return tr('Opening', 'البداية');
  if (/^cta$/i.test(label)) return tr('Ending', 'النهاية');
  return label;
}

/** The written parts of a post, read-only. */
export function PostCopy({ post }: { post: ContentPost }) {
  const { tr } = useOrbit();
  return (
    <div className="min-w-0 space-y-6">
      <Part title={tr('Text', 'الكلام')}>
        {/* plaintext: Arabic and English paragraphs each get their own direction */}
        <p className="max-w-[65ch] whitespace-pre-line [unicode-bidi:plaintext] text-base leading-relaxed [overflow-wrap:anywhere]">{post.caption}</p>
      </Part>
      {post.ctaText && (
        <Part title={tr('What it asks people to do', 'بيطلب من الناس إيه')}>
          <p className="text-base [overflow-wrap:anywhere]"><bdi>{post.ctaText}</bdi></p>
        </Part>
      )}
      {post.hashtags.length > 0 && (
        <Part title={tr('Hashtags', 'الهاشتاجات')}>
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-accent-ink">
            {post.hashtags.map((t) => <li key={t} className="[overflow-wrap:anywhere]"><bdi>{t}</bdi></li>)}
          </ul>
        </Part>
      )}
      {!!post.videoScenes?.length && (
        <Part title={post.videoDurationSec ? tr(`What happens in the video (${post.videoDurationSec} seconds)`, `الفيديو فيه إيه (${post.videoDurationSec} ثانية)`) : tr('What happens in the video', 'الفيديو فيه إيه')}>
          <ol className="divide-y divide-line">
            {post.videoScenes.map(parseScene).map((s, i) => (
              <li key={i} className="flex gap-3 py-3 first:pt-1">
                <span className="w-5 shrink-0 font-semibold text-ink-3 tnum">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  {s.label && <span className="block font-medium"><bdi>{sceneLabel(s.label, tr)}</bdi></span>}
                  <span className="block text-ink-2 [overflow-wrap:anywhere]"><bdi>{s.text}</bdi></span>
                  {s.time && <span className="block text-[0.8125rem] text-ink-3 tnum">{tr(`Seconds ${s.time}`, `من ثانية ${s.time.replace('–', ' لـ ')}`)}</span>}
                </span>
              </li>
            ))}
          </ol>
        </Part>
      )}
      {post.visualStyle && (
        <Part title={tr('Look of the design', 'شكل التصميم')}>
          <p className="text-ink-2"><bdi>{post.visualStyle.replace(/\s*•\s*/g, '، ')}</bdi></p>
        </Part>
      )}
    </div>
  );
}

/** The post the way people will meet it: account line, picture, text. */
export function FeedPreview({ post, className }: { post: ContentPost; className?: string }) {
  const { state, tr, projectName } = useOrbit();
  const [whole, setWhole] = useState(false);
  const project = state.projects.find((p) => p.id === post.projectId);
  const name = projectName(post.projectId);
  const long = post.caption.length > 110 || post.caption.split('\n').length > 3;
  return (
    <div className={cx('w-full overflow-hidden rounded-control border border-line bg-surface', className)}>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full font-semibold" style={brandMark(project?.brandColor ?? '')} aria-hidden="true">
          {[...name][0]}
        </span>
        <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
      </div>
      <PostVisual post={post} />
      <div className="px-3.5 py-3">
        <p className={cx('whitespace-pre-line [unicode-bidi:plaintext] leading-relaxed [overflow-wrap:anywhere]', long && !whole && 'line-clamp-3')}>{post.caption}</p>
        {long && (
          <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)} className="-mb-2 inline-flex min-h-11 items-center font-medium text-accent-ink hover:underline">
            {whole ? tr('Show less', 'اقفل الكلام') : tr('Read the rest', 'كمّل قراية')}
          </button>
        )}
      </div>
    </div>
  );
}

/** "غيّره": one plain question. The note is optional. */
export function ChangeForm({ post, note, setNote, onSubmit, className }: {
  post: ContentPost; note: string; setNote: (n?: string) => void; onSubmit: () => void; className?: string;
}) {
  const { tr, isPending } = useOrbit();
  const busy = isPending(postKey(post.id));
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector('textarea')?.focus({ preventScroll: true });
    form.current?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <form
      ref={form}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      <Field label={tr('What should we change?', 'عايز تغيّر فيه إيه؟')} hint={tr('Or leave it empty and we try a different idea.', 'أو سيبها فاضية ونجرب فكرة تانية.')}>
        {(a) => (
          <Textarea {...a} rows={3} dir="auto" value={note} disabled={busy} maxLength={500} placeholder={tr('Like: start with the price', 'مثلاً: ابدأ بالسعر')} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
      <div className="mt-4 flex gap-2">
        <Button type="submit" variant="primary" loading={busy} className="h-13! flex-1 text-base!">
          {busy ? tr('Writing it again', 'بنكتبه من جديد') : tr('Write it again', 'اكتبه من جديد')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setNote()} className="h-13!">{tr('Back', 'رجوع')}</Button>
      </div>
    </form>
  );
}

/** A rewritten post says what was asked; one that could not go out says why. */
export function RevisionLine({ post }: { post: ContentPost }) {
  const { tr } = useOrbit();
  if (!post.revisionNote || post.approvalStatus !== 'pending_review') return null;
  // The text the server stores when no note was written.
  if (/^(Fresh AI|Regenerated)/i.test(post.revisionNote)) return <p className="text-ink-2">{tr('This is a new version.', 'دي نسخة جديدة.')}</p>;
  return (
    <p className="text-ink-2">
      {post.status === 'draft' ? tr('Note: ', 'ملحوظة: ') : tr('New version. You asked: ', 'دي نسخة جديدة. إنت طلبت: ')}
      <bdi className="font-medium text-ink [overflow-wrap:anywhere]">{post.revisionNote}</bdi>
    </p>
  );
}

/** Everything about one queued post, with editing. */
export function PostSheet({ post, draft, setDraft, note, setNote, locked, approve, regenerate, onClose }: {
  post: ContentPost;
  draft?: PostDraft;
  setDraft: (d?: PostDraft) => void;
  /** Defined while the "change it" question is open. */
  note?: string;
  setNote: (n?: string) => void;
  locked: boolean;
  approve: () => void;
  regenerate: () => void;
  onClose: () => void;
}) {
  const { tr, run, isPending } = useOrbit();
  const whenLine = useWhenLine();
  const [tried, setTried] = useState(false);
  const waiting = isPending(postKey(post.id));
  const rewriting = post.approvalStatus === 'regenerating';
  const busy = waiting || locked || rewriting;
  const edit = (patch: Partial<PostDraft>) => draft && setDraft({ ...draft, ...patch });
  const missing = (v: string) => (tried && !v.trim() ? tr('Write something here first', 'لازم تكتب حاجة هنا') : undefined);

  const save = async () => {
    if (!draft || busy) return;
    setTried(true);
    if (!draft.title.trim() || !draft.caption.trim()) return;
    const patch = { title: draft.title.trim(), caption: draft.caption.trim(), ctaText: draft.ctaText.trim(), hashtags: parseHashtags(draft.hashtags) };
    if (await run((r) => r.updatePostDetails(post.id, patch), { key: postKey(post.id), success: tr('Saved', 'اتحفظ') })) {
      setDraft();
      setTried(false);
    }
  };

  const footer = draft ? (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => { setDraft(); setTried(false); }}>{tr('Undo my edits', 'الغي التعديل')}</Button>
      <Button variant="primary" loading={waiting} disabled={locked} onClick={() => void save()} className="max-sm:flex-1">{tr('Save', 'احفظ')}</Button>
    </>
  ) : note !== undefined ? undefined : (
    <>
      <Button icon={PencilLine} disabled={busy} onClick={() => setDraft(draftOf(post))} className="max-sm:flex-1">{tr('Edit the text', 'عدّل الكلام')}</Button>
      <Button icon={RefreshCw} disabled={busy} onClick={() => setNote('')} className="max-sm:flex-1">{tr('Change it', 'غيّره')}</Button>
      {post.approvalStatus !== 'approved' && (
        <Button variant="primary" icon={Check} loading={waiting} disabled={busy} onClick={approve} className="max-sm:order-first max-sm:w-full">{tr('Yes, post it', 'موافق')}</Button>
      )}
    </>
  );

  return (
    <Modal side="end" width="max-w-xl" title={draft ? tr('Edit the text', 'عدّل الكلام') : post.title} description={whenLine(post)} closeLabel={tr('Close', 'اقفل')} onClose={onClose} footer={footer}>
      {draft ? (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label={tr('Text', 'الكلام')} error={missing(draft.caption)}>
            {(a) => <Textarea {...a} autoFocus dir="auto" rows={9} value={draft.caption} onChange={(e) => edit({ caption: e.target.value })} />}
          </Field>
          <Field label={tr('What it asks people to do', 'بيطلب من الناس إيه')} hint={tr('Like: message us on WhatsApp', 'مثلاً: كلمنا على واتساب')}>
            {(a) => <Input {...a} dir="auto" value={draft.ctaText} onChange={(e) => edit({ ctaText: e.target.value })} />}
          </Field>
          <Field label={tr('Hashtags', 'الهاشتاجات')} hint={tr('Leave a space between them.', 'سيب مسافة بين كل واحد والتاني.')}>
            {(a) => <Textarea {...a} dir="auto" rows={2} className="min-h-16" value={draft.hashtags} onChange={(e) => edit({ hashtags: e.target.value })} />}
          </Field>
          <Field label={tr('Name', 'اسم البوست')} hint={tr('Only you see it.', 'محدش بيشوفه غيرك.')} error={missing(draft.title)}>
            {(a) => <Input {...a} dir="auto" value={draft.title} onChange={(e) => edit({ title: e.target.value })} />}
          </Field>
          {/* Lets Enter submit; the visible button is in the footer. */}
          <button type="submit" hidden />
        </form>
      ) : note !== undefined ? (
        <ChangeForm post={post} note={note} setNote={setNote} onSubmit={regenerate} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-ink-2">
            <PostWhere post={post} />
            <ReviewBadge post={post} />
          </div>
          {rewriting && (
            <p role="status" className="flex items-center gap-2 text-accent-ink">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {tr('We are writing it again. It comes back for your yes.', 'بنكتبه من جديد، وهيرجعلك توافق عليه.')}
            </p>
          )}
          <RevisionLine post={post} />
          <PostVisual post={post} className={cx('mx-auto rounded-control', post.mediaType === 'short_video' ? 'max-w-56' : 'max-w-72')} />
          <div className="flex justify-center"><DownloadMedia post={post} /></div>
          <PostCopy post={post} />
        </div>
      )}
    </Modal>
  );
}
