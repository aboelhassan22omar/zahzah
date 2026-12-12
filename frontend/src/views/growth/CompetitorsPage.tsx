import { useState, type FormEvent } from 'react';
import { Check, ExternalLink, Minus, Plus, Search, TriangleAlert } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { PLATFORM_NAME } from '../../ui/PlatformMark';
import { Button, Field, Input, Modal, Panel, Select, Textarea, TypingDots } from '../../ui';
import { cx, fmtDay, fmtNumber } from '../../lib/format';
import type { CompetitorProfile, CompetitorRadarState, Platform } from '../../types/domain';
import { Answer, CopyButton, FoldRow, More, Note, type BrandPageProps } from './shared';

const PLATFORMS: Platform[] = ['instagram', 'facebook', 'tiktok'];
const HOST: Record<Platform, string> = { instagram: 'instagram.com/', facebook: 'facebook.com/', tiktok: 'tiktok.com/@' };

/** Handles and bare domains become https links. Everything is forced to https, so pasted schemes are inert. */
function profileUrl(c: CompetitorProfile): string {
  const raw = c.handleOrUrl.trim().replace(/^https?:\/\//i, '');
  if (raw.includes('/') || /\.(com|net|eg|org)$/i.test(raw.replace(/^@.*/, ''))) return `https://${raw}`;
  return `https://${HOST[c.platform]}${encodeURIComponent(raw.replace(/^@/, ''))}`;
}

/** The live analysis can store the same sentence as title and detail. */
const ideaText = (title: string, detail: string) => [title, detail].filter((x, i, all) => x && all.indexOf(x) === i);

export function CompetitorsPage({ brand }: BrandPageProps) {
  const { state, tr, isAr, locale } = useOrbit();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<CompetitorProfile | null>(null);

  const pick = (en: string, ar: string) => (isAr ? ar || en : en || ar);
  const rows = state.competitors.filter((c) => c.projectId === brand.id).sort((a, b) => b.topViralVideo.views - a.topViralVideo.views);
  const top = rows[0];
  const idea = top && (top.aiUpgradeRecommendations.find((r) => r.area === 'content') ?? top.aiUpgradeRecommendations[0]);
  const views = (n: number) => fmtNumber(n, locale);
  const radar = state.competitorRadar?.find((r) => r.projectId === brand.id);

  return (
    <>
      <RadarCard brand={brand} radar={radar} />

      {!top ? (
        radar?.patterns ? null : 
        <Answer>
          {tr('Nobody found yet. Press search, or add one yourself.', 'لسه مفيش منافسين. دوّر على النت، أو ضيف واحد بنفسك.')}
        </Answer>
      ) : (
        <Answer note={idea && <>{tr('You could do this: ', 'تقدر تعمل قصاده: ')}<bdi>{pick(idea.title, idea.titleAr)}</bdi></>}>
          {top.topViralVideo.views > 0 ? (
            isAr ? <>أقوى فيديو عندهم بتاع <bdi className="font-semibold">{pick(top.name, top.nameAr)}</bdi>، جاب {views(top.topViralVideo.views)} مشاهدة.</>
            : <>The strongest video is by <bdi className="font-semibold">{top.name}</bdi>, with {views(top.topViralVideo.views)} views.</>
          ) : (
            tr('None of them has a video that stands out.', 'مفيش عند حد فيهم فيديو نجح أوي.')
          )}
        </Answer>
      )}

      {rows.length > 0 && (
        <Panel flush>
          <ul className="divide-y divide-line">
            {rows.map((c) => (
              <FoldRow
                key={c.id}
                title={<bdi>{pick(c.name, c.nameAr)}</bdi>}
                label={tr('What do I do about him?', 'أعمل إيه قصاده؟')}
                open={openId === c.id}
                onToggle={() => setOpenId(openId === c.id ? null : c.id)}
                details={<Detail competitor={c} onRemove={() => setRemoving(c)} />}
              >
                {c.topViralVideo.views > 0 ? tr(`His best video got ${views(c.topViralVideo.views)} views`, `أحسن فيديو عنده جاب ${views(c.topViralVideo.views)} مشاهدة`) : <bdi>{pick(c.category, c.categoryAr)}</bdi>}
              </FoldRow>
            ))}
          </ul>
        </Panel>
      )}

      <Button icon={Plus} onClick={() => setAdding(true)} className="max-sm:w-full">{tr('Add a competitor', 'ضيف منافس')}</Button>

      {adding && (
        <AddDialog
          brand={brand}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            setOpenId(id);
          }}
        />
      )}
      {removing && <RemoveDialog competitor={removing} name={pick(removing.name, removing.nameAr)} onClose={() => setRemoving(null)} />}
    </>
  );
}

function Detail({ competitor: c, onRemove }: { competitor: CompetitorProfile; onRemove: () => void }) {
  const { tr, isAr, locale } = useOrbit();
  const pick = (en: string, ar: string) => (isAr ? ar || en : en || ar);
  const points = (en: string[], ar: string[]) => (isAr && ar.length ? ar : en);
  const v = c.topViralVideo;
  // Things to publish first, then things to change in the offer.
  const ideas = [...c.aiUpgradeRecommendations].sort((a, b) => a.area.localeCompare(b.area));

  return (
    <>
      <section>
        <h3 className="font-semibold">{tr('Do this', 'اعمل كده')}</h3>
        {ideas.length === 0 ? (
          <p className="mt-1 text-ink-2">{tr('No ideas came out for this one.', 'مفيش أفكار طلعت من المنافس ده.')}</p>
        ) : (
          <ul className="mt-3 space-y-5">
            {ideas.map((r) => {
              const [title, ...rest] = ideaText(pick(r.title, r.titleAr), pick(r.detail, r.detailAr));
              return (
                <li key={r.title}>
                  <p className="max-w-[60ch] font-medium [overflow-wrap:anywhere]"><bdi>{title}</bdi></p>
                  {rest.map((t) => <p key={t} className="mt-0.5 max-w-[60ch] text-ink-2 [overflow-wrap:anywhere]"><bdi>{t}</bdi></p>)}
                  {r.area === 'content' && <div className="mt-2.5"><CopyButton text={[title, ...rest].join('\n')} label={tr('Copy the idea', 'انسخ الفكرة')} /></div>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {(v.title || v.views > 0) && (
        <section>
          <h3 className="font-semibold">{tr(`His best video, on ${PLATFORM_NAME[v.platform].en}`, `أحسن فيديو عنده، على ${PLATFORM_NAME[v.platform].ar}`)}</h3>
          <p className="mt-1 max-w-[60ch] [overflow-wrap:anywhere]"><bdi>{pick(v.title, v.titleAr)}</bdi></p>
          {v.url && <SafeLink href={v.url}>{tr('Watch it', 'شوفه')}</SafeLink>}
          <p className="mt-1 max-w-[60ch] text-ink-2 [overflow-wrap:anywhere]">{tr('Why it worked: ', 'نجح ليه: ')}<bdi>{pick(v.whyItWentViral, v.whyItWentViralAr)}</bdi></p>
        </section>
      )}
      <More label={tr('Compare him with me', 'قارن بيني وبينه')}>
        <div className="grid gap-6 sm:grid-cols-2">
          <PointList title={tr('What he has', 'اللي عنده')} points={points(c.whatTheyHave, c.whatTheyHaveAr)} icon={Minus} tone="text-ink-3" />
          <PointList title={tr('What you have', 'اللي عندك')} points={points(c.whatWeHave, c.whatWeHaveAr)} icon={Check} tone="text-good" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a href={profileUrl(c)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-control border border-line-strong px-4.5 text-[0.9375rem] font-medium transition-colors hover:bg-hover">
            {tr('Open his page', 'افتح صفحته')}
            <ExternalLink className="size-4" aria-hidden />
          </a>
          <Button variant="danger" onClick={onRemove}>{tr('Stop watching him', 'شيله')}</Button>
        </div>
        <p className="text-sm text-ink-3">{tr(`Looked at on ${fmtDay(c.analyzedAt, locale)}`, `آخر مرة بصينا عليه ${fmtDay(c.analyzedAt, locale)}`)}</p>
      </More>
    </>
  );
}

/** Links found on the internet: https only, opened outside the dashboard. */
function SafeLink({ href, children }: { href: string; children: string }) {
  const safe = /^https:\/\//i.test(href) ? href : null;
  if (!safe) return null;
  return (
    <a href={safe} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1.5 text-sm text-accent-ink hover:underline">
      {children}
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}

/** The competitor radar: searches the internet by itself every Saturday, or now. */
function RadarCard({ brand, radar }: BrandPageProps & { radar?: CompetitorRadarState }) {
  const { tr, locale, run, isPending } = useOrbit();
  const busy = isPending('competitor-radar');
  const p = radar?.patterns;
  const search = () =>
    void run((r) => r.runCompetitorRadar(brand.id), { key: 'competitor-radar', success: tr('Done', 'خلصنا التدوير') });

  return (
    <div className="space-y-4">
      {p ? (
        <Answer note={tr(`Searched the internet on ${fmtDay(p.updatedAt, locale)}. It searches again every Saturday by itself.`, `دورنا على النت ${fmtDay(p.updatedAt, locale)}، وبيدوّر تاني لوحده كل سبت.`)}>
          {p.summaryAr.split('\n').map((line) => <span key={line} className="block"><bdi>{line}</bdi></span>)}
        </Answer>
      ) : (
        <Answer note={tr('It looks for shops like yours on Facebook, Instagram and TikTok and their videos that worked. Every Saturday by itself.', 'بيدوّر على المحلات اللي زيك على فيسبوك وإنستجرام وتيك توك، وفيديوهاتهم اللي نجحت. كل سبت لوحده.')}>
          {radar?.status === 'running' || busy ? tr('Searching the internet now…', 'بيدوّر على النت دلوقتي…') : tr('Nothing found on the internet yet.', 'لسه مدورناش على النت.')}
        </Answer>
      )}
      {radar?.error && <Note icon={TriangleAlert} tone="warn"><bdi>{radar.error}</bdi></Note>}
      {p && (
        <More label={tr('What works for them?', 'إيه اللي شغال عندهم؟')}>
          {p.hooks.length > 0 && (
            <section>
              <h3 className="font-semibold">{tr('How their videos start', 'فيديوهاتهم بتبدأ إزاي')}</h3>
              <ul className="mt-3 space-y-4">
                {p.hooks.map((h) => (
                  <li key={h.text}>
                    <p className="max-w-[60ch] font-medium [overflow-wrap:anywhere]">«<bdi>{h.text}</bdi>»</p>
                    {h.why && <p className="mt-0.5 max-w-[60ch] text-ink-2 [overflow-wrap:anywhere]"><bdi>{h.why}</bdi></p>}
                    {h.exampleUrl && <SafeLink href={h.exampleUrl}>{tr('See an example', 'شوف مثال')}</SafeLink>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {p.ideas.length > 0 && (
            <section>
              <h3 className="font-semibold">{tr('Ideas for you', 'أفكار ليك')}</h3>
              <ul className="mt-3 space-y-4">
                {p.ideas.map((idea) => (
                  <li key={idea}>
                    <p className="max-w-[60ch] [overflow-wrap:anywhere]"><bdi>{idea}</bdi></p>
                    <div className="mt-2"><CopyButton text={idea} label={tr('Copy the idea', 'انسخ الفكرة')} /></div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <PatternList title={tr('Videos that work', 'شكل الفيديوهات اللي بتنجح')} items={p.formats.map((f) => [f.format, f.length, f.why].filter(Boolean).join('، '))} />
          <PatternList title={tr('What they talk about', 'بيتكلموا في إيه')} items={p.angles} />
          <PatternList title={tr('What customers ask in the comments', 'العملاء بيسألوا في الكومنتات عن')} items={p.commentThemes} />
          <PatternList title={tr('How they end', 'بيختموا بإيه')} items={p.closingLines} />
          <PatternList title={tr('Avoid', 'ابعد عن')} items={p.avoid} />
          {p.sources.length > 0 && <p className="text-sm text-ink-3">{tr(`From ${p.sources.length} pages found on Google.`, `من ${p.sources.length} صفحة لقيناها على جوجل.`)}</p>}
        </More>
      )}
      <Button variant="primary" icon={Search} loading={busy} onClick={search} className="max-sm:w-full">{busy ? tr('Searching, up to 2 minutes', 'بيدوّر، ممكن ياخد دقيقتين') : tr('Search now', 'دوّر دلوقتي')}</Button>
    </div>
  );
}

function PatternList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-2 list-disc space-y-1.5 ps-5 text-ink-2">
        {items.map((x) => <li key={x} className="[overflow-wrap:anywhere]"><bdi>{x}</bdi></li>)}
      </ul>
    </section>
  );
}

function PointList({ title, points, icon: I, tone }: { title: string; points: string[]; icon: typeof Check; tone: string }) {
  const { tr } = useOrbit();
  return (
    <section className="min-w-0">
      <h3 className="font-semibold">{title}</h3>
      {points.length === 0 ? (
        <p className="mt-2 text-ink-3">{tr('Nothing on record.', 'مفيش حاجة متسجلة.')}</p>
      ) : (
        <ul className="mt-2.5 space-y-2.5">
          {points.map((p) => (
            <li key={p} className="flex gap-2.5 text-ink-2">
              <I className={cx('mt-1 size-4 shrink-0', tone)} aria-hidden />
              <span className="min-w-0 [overflow-wrap:anywhere]"><bdi>{p}</bdi></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AddDialog({ brand, onClose, onAdded }: BrandPageProps & { onClose: () => void; onAdded: (id: string | null) => void }) {
  const { state, tr, locale, run, isPending } = useOrbit();
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [link, setLink] = useState('');
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const busy = isPending('competitor-add');

  const typeLink = (value: string) => {
    setLink(value);
    const known = PLATFORMS.find((p) => value.toLowerCase().includes(`${p}.com`));
    if (known) setPlatform(known);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!name.trim() || !link.trim() || busy) return;
    const before = new Set(state.competitors.map((c) => c.id));
    let added: string | null = null;
    const ok = await run(
      async (r) => {
        const next = await r.addCompetitor({ projectId: brand.id, name: name.trim(), platform, handleOrUrl: link.trim(), notes: notes.trim() || undefined });
        added = next.competitors.find((c) => !before.has(c.id))?.id ?? null;
        return next;
      },
      { key: 'competitor-add', success: tr(`${name.trim()} is added`, `${name.trim()} اتضاف`) },
    );
    if (ok) onAdded(added);
  };

  return (
    <Modal
      title={tr('Add a competitor', 'ضيف منافس')}
      closeLabel={tr('Close', 'اقفل')}
      onClose={onClose}
      footer={
        <>
          {busy && <span className="me-auto self-center"><TypingDots label={tr('Looking at him, up to a minute', 'بنبص عليه، ممكن ياخد دقيقة')} /></span>}
          <Button onClick={onClose}>{busy ? tr('Close, it goes on', 'اقفل وهو هيكمل') : tr('Never mind', 'مش دلوقتي')}</Button>
          <Button variant="primary" type="submit" form="add-competitor" loading={busy}>{tr('Add him', 'ضيفه')}</Button>
        </>
      }
    >
      <form id="add-competitor" onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <Field label={tr('His name', 'اسمه')} error={tried && !name.trim() ? tr('Write his name', 'اكتب اسمه') : undefined}>
          {(a) => <Input {...a} autoFocus required dir="auto" maxLength={120} disabled={busy} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={tr('The link to his page', 'لينك صفحته')} error={tried && !link.trim() ? tr('Paste the link or the account name', 'حط اللينك أو اسم الحساب') : undefined}>
          {(a) => <Input {...a} required dir="ltr" maxLength={300} disabled={busy} placeholder={`${HOST[platform]}...`} value={link} onChange={(e) => typeLink(e.target.value)} />}
        </Field>
        <Field label={tr('Where is he most active?', 'شغال أكتر على إيه؟')}>
          {(a) => (
            <Select {...a} disabled={busy} value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_NAME[p][locale]}</option>)}
            </Select>
          )}
        </Field>
        <More label={tr('I know something about him', 'أعرف عنه حاجة')}>
          <Field label={tr('What do you know?', 'تعرف عنه إيه؟')} hint={tr('His prices, who he sells to, what he talks about.', 'أسعاره، بيبيع لمين، بيتكلم في إيه.')}>
            {(a) => <Textarea {...a} dir="auto" maxLength={1000} disabled={busy} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
        </More>
      </form>
    </Modal>
  );
}

function RemoveDialog({ competitor, name, onClose }: { competitor: CompetitorProfile; name: string; onClose: () => void }) {
  const { tr, run, isPending } = useOrbit();
  const remove = async () => {
    const ok = await run((r) => r.removeCompetitor(competitor.id), { key: 'competitor-remove', success: tr('Removed', 'اتشال') });
    if (ok) onClose();
  };
  return (
    <Modal
      title={tr('Stop watching him?', 'تشيل المنافس ده؟')}
      closeLabel={tr('Close', 'اقفل')}
      onClose={onClose}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{tr('Keep him', 'خليه')}</Button>
          <Button variant="danger" loading={isPending('competitor-remove')} onClick={() => void remove()}>{tr('Remove him', 'شيله')}</Button>
        </>
      }
    >
      <p className="text-base text-ink-2">
        <bdi className="font-medium text-ink">{name}</bdi>{' '}
        {tr('and what we know about him are deleted. You can add him again.', 'هيتمسح هو وكل اللي عرفناه عنه. وتقدر تضيفه تاني.')}
      </p>
    </Modal>
  );
}
