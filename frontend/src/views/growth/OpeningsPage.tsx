import { Info } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { getHookInsights, type HookPatternInsight } from '../../data/intelData';
import { Badge, EmptyState, Panel, type Tone } from '../../ui';
import { fmtDay, fmtNumber } from '../../lib/format';
import { Answer, More, Note, type BrandPageProps } from './shared';

const STATUS: Record<HookPatternInsight['status'], { tone: Tone; en: string; ar: string }> = {
  auto_applied: { tone: 'good', en: 'In use', ar: 'بنستخدمها' },
  testing: { tone: 'accent', en: 'Being tried', ar: 'بنجربها' },
  retired: { tone: 'neutral', en: 'Stopped', ar: 'وقفناها' },
};

/** "0-3s Hook: Waiter weaving..." becomes "Waiter weaving..." */
const openingOf = (scene: string) =>
  scene.replace(/^\s*\d+\s*[-–]\s*\d+\s*(s|ث|ثواني|ثانية)?\s*[:،]?\s*/i, '').replace(/^(hook|هوك)\s*:\s*/i, '').trim();

export function OpeningsPage({ brand }: BrandPageProps) {
  const { state, tr, isAr, locale } = useOrbit();
  const examples = getHookInsights(brand).sort((a, b) => b.multiplier - a.multiplier);
  // The stored text can end with a claim such as "(+3.1x views)": the figures below come with their source instead.
  const best = brand.autoLearnedBestHook?.replace(/\s*\(\+?[\d.]+\s*[x×][^)]*\)\s*$/i, '').trim();
  const videos = state.posts
    .filter((p) => p.projectId === brand.id && p.status === 'published' && p.mediaType === 'short_video' && p.views > 0)
    .sort((a, b) => b.views - a.views);
  const n = (x: number) => fmtNumber(x, locale);

  return (
    <>
      {best ? (
        <Answer note={tr('Your new videos start this way by themselves. You don’t have to choose anything.', 'فيديوهاتك الجديدة بتبدأ كده لوحدها. مش محتاج تختار حاجة.')}>
          {isAr ? <>ابدأ بـ: «<bdi>{best}</bdi>»</> : <>Start with: “<bdi>{best}</bdi>”</>}
        </Answer>
      ) : (
        <Answer note={tr('You don’t have to choose anything. The best one is used by itself.', 'مش محتاج تختار حاجة. أحسن واحدة هتتستخدم لوحدها.')}>
          {tr('Not known yet. Your new videos are trying different starts.', 'لسه مش باين. فيديوهاتك الجديدة بتجرب بدايات مختلفة.')}
        </Answer>
      )}

      <More label={tr('How did my videos start?', 'فيديوهاتي بدأت إزاي؟')}>
        <Panel flush title={tr('Your videos, most watched first', 'فيديوهاتك، الأكتر مشاهدة الأول')}>
          {videos.length === 0 ? (
            <EmptyState title={tr('No videos published yet', 'لسه مفيش فيديو نزل')}>
              {tr('Each video shows up here with how it started and its views.', 'كل فيديو ينزل هتلاقيه هنا، بدأ إزاي وجاب كام مشاهدة.')}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {videos.slice(0, 8).map((v) => (
                <li key={v.id} className="flex items-start justify-between gap-5 px-5 py-4">
                  <div className="min-w-0">
                    <p className="[overflow-wrap:anywhere]"><bdi>{(v.videoScenes?.[0] && openingOf(v.videoScenes[0])) || v.title}</bdi></p>
                    <p className="mt-0.5 text-sm text-ink-3">{tr('Published', 'نزل')} {fmtDay(v.publishedAt ?? v.scheduledFor, locale)}</p>
                  </div>
                  <p className="shrink-0 text-end">
                    <span className="block font-semibold tnum">{n(v.views)}</span>
                    <span className="text-sm text-ink-3">{tr('views', 'مشاهدة')}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {examples.length > 0 && (
          <Panel flush title={tr('Examples of starts', 'أمثلة لبدايات')} className="overflow-hidden">
            <div className="border-b border-line bg-warn-soft px-5 py-3.5">
              <Note icon={Info} tone="warn">
                {tr('Example figures, not from your account. They go when you have enough videos.', 'أرقام للتوضيح، مش من حسابك. هتختفي لما يبقى عندك فيديوهات كفاية.')}
              </Note>
            </div>
            <ul className="divide-y divide-line">
              {examples.map((h) => (
                <li key={h.id} className="flex items-start justify-between gap-5 px-5 py-4">
                  <div className="min-w-0">
                    <p className="[overflow-wrap:anywhere]"><bdi>{isAr ? h.patternAr : h.pattern}</bdi></p>
                    <p className="mt-0.5 text-sm text-ink-3">
                      {tr(
                        `Example: ${n(h.avgViews)} views a video, ${h.retention3sPct} of 100 people kept watching`,
                        `مثال: ${n(h.avgViews)} مشاهدة للفيديو، و${h.retention3sPct} من كل 100 كمّلوا فرجة`,
                      )}
                    </p>
                  </div>
                  <Badge tone={STATUS[h.status].tone}>{tr(STATUS[h.status].en, STATUS[h.status].ar)}</Badge>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </More>
    </>
  );
}
