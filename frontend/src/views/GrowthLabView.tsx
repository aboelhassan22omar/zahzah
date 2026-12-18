import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ArrowRight, ChevronRight, Lightbulb } from 'lucide-react';
import { useOrbit } from '../app/OrbitContext';
import type { Project } from '../types/domain';
import { cairoDay, countAr, cx } from '../lib/format';
import { Button, EmptyState, PageHeader, Panel, Select } from '../ui';
import { CommentsPage } from './growth/CommentsPage';
import { CompetitorsPage } from './growth/CompetitorsPage';
import { OpeningsPage } from './growth/OpeningsPage';
import { PostsPage } from './growth/PostsPage';
import { ProfitPage } from './growth/ProfitPage';
import { ReportPage } from './growth/ReportPage';
import { adMoney, findEvergreen, findWinners } from './growth/returns';
import { SeasonsPage } from './growth/SeasonsPage';
import { daysBetween, upcomingSeasons } from './growth/seasons';
import { inDays, type BrandPageProps } from './growth/shared';
import { VoicePage } from './growth/VoicePage';
import { InsightsPage } from './growth/InsightsPage';
import { CONTENT_ENABLED } from '../app/features';

const IDEAS = {
  profit: { en: 'Are the ads making me money?', ar: 'بكسب من الإعلانات ولا لأ؟', Page: ProfitPage },
  posts: { en: 'Which post should I pay for or repeat?', ar: 'أنهي بوست أزوّد عليه فلوس أو أعيده؟', Page: PostsPage },
  openings: { en: 'How should my videos start?', ar: 'الفيديو يبدأ إزاي عشان يتشاف؟', Page: OpeningsPage },
  report: { en: 'How did the week go?', ar: 'الأسبوع مشي إزاي؟', Page: ReportPage },
  competitors: { en: 'What are my competitors doing?', ar: 'المنافسين بيعملوا إيه؟', Page: CompetitorsPage },
  seasons: { en: 'Which seasons are coming?', ar: 'إيه المواسم الجاية؟', Page: SeasonsPage },
  comments: { en: 'How do I answer comments?', ar: 'أرد على الكومنتات إزاي؟', Page: CommentsPage },
  voice: { en: 'How should Zahzah talk for me?', ar: 'زهزه يتكلم باسمي إزاي؟', Page: VoicePage },
  daily: { en: 'Daily report, market and ad files', ar: 'تقريري اليومي، السوق، وملفات الإعلانات', Page: InsightsPage },
} satisfies Record<string, { en: string; ar: string; Page: ComponentType<BrandPageProps> }>;
type Idea = keyof typeof IDEAS;

const GROUPS: { en: string; ar: string; ideas: Idea[] }[] = [
  CONTENT_ENABLED
    ? { en: 'Your money and posts', ar: 'فلوسك وبوستاتك', ideas: ['profit', 'posts', 'openings', 'report'] }
    : { en: 'Your money', ar: 'فلوسك', ideas: ['profit', 'report'] },
  { en: 'Customers and the market', ar: 'العملاء والسوق', ideas: ['daily', 'competitors', 'seasons', 'comments', 'voice'] },
];

/** App remounts views when the project changes: the picked project and the row to return to should not reset. */
const last: { brandId: string | null; idea: Idea | null } = { brandId: null, idea: null };

/** The open page lives in the browser history, so the phone's own back button returns to the list. */
const ideaInHistory = (): Idea | null => {
  const idea = (window.history.state as { idea?: string } | null)?.idea;
  return idea && idea in IDEAS ? (idea as Idea) : null;
};

/** The short answer under each question. */
function useHints(brand: Project): Record<Idea, { text: string; todo?: boolean }> {
  const { state, tr, isAr } = useOrbit();
  const today = cairoDay();
  const money = adMoney(state, brand, 30);
  const rivals = state.competitors.filter((c) => c.projectId === brand.id).length;
  const boost = findWinners(state.posts, state.campaigns, brand.id).winners.length > 0;
  const repeat = findEvergreen(state.posts, brand.id, today).some((r) => r.ready);
  const season = upcomingSeasons(today).find((s) => !s.weekly);
  return {
    profit:
      money.spend <= 0 ? { text: tr('No ad spend this month', 'مفيش فلوس اتصرفت الشهر ده') }
      : money.deal <= 0 ? { text: tr('One number is missing', 'ناقص رقم واحد منك'), todo: true }
      : { text: money.net >= 0 ? tr('Yes, so far', 'أيوه، لحد دلوقتي') : tr('Not yet', 'لسه لأ') },
    posts: {
      text: boost ? tr('One is worth paying for', 'فيه بوست يستاهل') : repeat ? tr('Some are ready to repeat', 'فيه بوستات ينفع تعيدها') : tr('Nothing right now', 'مفيش حاجة دلوقتي'),
    },
    openings: { text: tr('It learns this by itself', 'بيتعلمها لوحده') },
    report: { text: tr('A report every Friday at 9 pm', 'تقرير كل جمعة الساعة 9 بالليل') },
    competitors: rivals
      ? { text: tr(`Watching ${rivals}`, `متابعين ${countAr(rivals, 'منافس واحد', 'اتنين', 'منافسين', 'منافس')}`) }
      : { text: tr('Add the first one', 'ضيف أول واحد'), todo: true },
    seasons: { text: season ? `${isAr ? season.titleAr : season.title}${isAr ? '، ' : ', '}${inDays(daysBetween(today, season.start), tr)}` : '' },
    comments: brand.publicPriceSummary?.trim()
      ? { text: tr('Price questions are answered for you', 'اللي يسأل عن السعر بيترد عليه لوحده') }
      : { text: tr('Your prices are missing', 'لسه ما كتبتش أسعارك'), todo: true },
    daily: { text: tr('Every day at 7:30 pm', 'كل يوم الساعة 7:30 بالليل') },
    voice: brand.brandVoiceRules?.trim() ? { text: tr('Follows your rules', 'ماشي على القواعد اللي كتبتها') } : { text: tr('No rules yet', 'لسه ما كتبتش قواعد'), todo: true },
  };
}

function IdeaList({ brand, onOpen }: BrandPageProps & { onOpen: (idea: Idea) => void }) {
  const { tr } = useOrbit();
  const hints = useHints(brand);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {GROUPS.map((g) => (
        <Panel key={g.en} flush title={tr(g.en, g.ar)} className="overflow-hidden">
          <ul className="divide-y divide-line">
            {g.ideas.map((id) => (
              <li key={id}>
                <button id={`idea-${id}`} type="button" onClick={() => onOpen(id)} className="flex min-h-19 w-full items-center gap-4 px-5 py-3.5 text-start transition-colors hover:bg-hover focus-visible:outline-offset-[-2px]">
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold leading-snug">{tr(IDEAS[id].en, IDEAS[id].ar)}</span>
                    <span className={cx('mt-0.5 block text-sm', hints[id].todo ? 'text-warn' : 'text-ink-2')}>{hints[id].text}</span>
                  </span>
                  <ChevronRight className="flip-rtl size-5 shrink-0 text-ink-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}

export default function GrowthLabView() {
  const { state, project, projectName, tr, openDialog } = useOrbit();
  const [idea, setIdea] = useState<Idea | null>(ideaInHistory);
  const [brandId, setBrandId] = useState(last.brandId);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const brand = project ?? state.projects.find((p) => p.id === brandId) ?? state.projects[0];

  useEffect(() => {
    const sync = () => {
      moved.current = true;
      setIdea(ideaInHistory());
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    if (!moved.current) return;
    if (idea) {
      last.idea = idea;
      window.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    } else document.getElementById(`idea-${last.idea}`)?.focus();
  }, [idea]);

  const open = (next: Idea) => {
    moved.current = true;
    window.history.pushState({ idea: next }, '');
    setIdea(next);
  };

  const picker = !project && brand && state.projects.length > 1 && (
    <Select
      aria-label={tr('Project', 'المشروع')}
      className="w-auto! max-w-full"
      value={brand.id}
      onChange={(e) => {
        last.brandId = e.target.value;
        setBrandId(e.target.value);
      }}
    >
      {state.projects.map((p) => <option key={p.id} value={p.id}>{projectName(p.id)}</option>)}
    </Select>
  );

  if (!brand) {
    return (
      <>
        <PageHeader title={tr('Ideas', 'أفكار تكبّرك')} />
        <Panel flush>
          <EmptyState icon={Lightbulb} title={tr('Add a project first', 'ضيف مشروعك الأول')} action={<Button variant="primary" onClick={() => openDialog('add-project')}>{tr('Add project', 'ضيف مشروع')}</Button>}>
            {tr('Then the answers about your work show up here.', 'وبعدها هتلاقي هنا إجابات عن شغلك.')}
          </EmptyState>
        </Panel>
      </>
    );
  }

  if (!idea) {
    return (
      <>
        <PageHeader title={tr('Ideas', 'أفكار تكبّرك')} description="اختار سؤال وهنرد عليك بالأرقام بتاعتك." actions={picker} />
        <IdeaList brand={brand} onOpen={open} />
      </>
    );
  }

  const { en, ar, Page } = IDEAS[idea];
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <div className="-ms-3 mb-2 flex items-center justify-between gap-3">
          <Button variant="ghost" onClick={() => window.history.back()} className="px-3! [&_svg]:rotate-180 rtl:[&_svg]:rotate-0" icon={ArrowRight}>
            {tr('Back', 'رجوع')}
          </Button>
          {picker}
        </div>
        <h1 ref={heading} tabIndex={-1} className="text-[1.625rem] font-bold leading-snug outline-none">{tr(en, ar)}</h1>
      </div>
      <Page key={`${idea}:${brand.id}`} brand={brand} />
    </div>
  );
}
