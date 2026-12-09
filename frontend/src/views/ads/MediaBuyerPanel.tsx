import { useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, ImagePlus, Pause, RefreshCw, Rocket, Sparkles, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import type { BuyerActionKind, MediaBuyerAction, MediaBuyerMode, Project } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { Badge, Button, EmptyState, Field, Input, Modal, Panel, Segmented } from '../../ui';
import { cairoDay, cx, fmtEgp, fmtRelative } from '../../lib/format';
import { isOpen, planMediaBuys, recentlyChanged, spentThisMonth } from './mediaBuyer';

const KIND: Record<BuyerActionKind, { icon: typeof Pause; tint: string }> = {
  scale_up: { icon: TrendingUp, tint: 'bg-good-soft text-good' },
  scale_down: { icon: TrendingDown, tint: 'bg-warn-soft text-warn' },
  pause: { icon: Pause, tint: 'bg-bad-soft text-bad' },
  boost_post: { icon: Rocket, tint: 'bg-accent-soft text-accent-ink' },
  new_creative: { icon: ImagePlus, tint: 'bg-raised text-ink-2' },
};

const MODES: { value: MediaBuyerMode; label: string }[] = [
  { value: 'off', label: 'واقف' },
  { value: 'suggest', label: 'يقترح وانت توافق' },
  { value: 'auto', label: 'شغال لوحده' },
];

const STATUS_WORD: Partial<Record<MediaBuyerAction['status'], { text: string; tone: 'good' | 'bad' | 'neutral' | 'accent' }>> = {
  applied: { text: 'اتعمل', tone: 'good' },
  approved: { text: 'بيتنفذ', tone: 'accent' },
  dismissed: { text: 'اتلغى', tone: 'neutral' },
  failed: { text: 'معرفش يعمله', tone: 'bad' },
};

/**
 * The media buyer for one project: what one customer may cost, the month's budget, and the changes it
 * wants to make. With "All projects" selected it lists every project's suggestions without the settings.
 */
export function MediaBuyerPanel() {
  const { state, project, inScope, run, isPending, projectName } = useOrbit();
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const actions = inScope(state.buyerActions);
  const open = actions.filter(isOpen);
  const history = actions.filter((a) => !isOpen(a) && a.error !== 'مبقاش لازم').slice(0, 12);
  const mode = project?.mediaBuyerMode ?? 'suggest';

  const plan = useMemo(() => {
    if (!project) return null;
    const today = cairoDay();
    return {
      ...planMediaBuys({
        project, campaigns: state.campaigns, posts: state.posts, leads: state.leads, today,
        spentThisMonthEgp: spentThisMonth(state.snapshots, project.id, today), recentlyChanged: recentlyChanged(state.buyerActions),
      }),
      spent: spentThisMonth(state.snapshots, project.id, today),
    };
  }, [project, state.campaigns, state.posts, state.leads, state.snapshots, state.buyerActions]);

  const budget = project?.adMonthlyBudgetEgp ?? 0;
  const used = plan && budget > 0 ? Math.min(100, Math.round((plan.spent / budget) * 100)) : 0;

  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-[10px] bg-accent text-on-accent" aria-hidden="true"><Sparkles className="size-4" /></span>
          الميديا باير بتاعك
        </span>
      }
      description="بيراجع إعلاناتك كل يوم ويحرّك الفلوس للإعلان اللي بيجيب عملاء."
      actions={
        <Button size="sm" icon={RefreshCw} loading={isPending('buyer-run')} onClick={() => void run((r) => r.runMediaBuyer(project?.id ?? 'all'), { key: 'buyer-run', success: 'راجعت إعلاناتك' })}>
          راجع دلوقتي
        </Button>
      }
      flush
    >
      {project && plan && (
        <div className="grid gap-4 border-b border-line px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0 space-y-3">
            <p className="text-base leading-relaxed">
              {plan.target === null
                ? 'لسه بيتعلم: محتاج إعلانات جابت 5 عملاء على الأقل، أو تكتب قيمة البيعة في إعدادات المشروع.'
                : <>العميل مينفعش يكلفك أكتر من <strong className="font-bold tnum">{fmtEgp(plan.target, 'ar')}</strong>{plan.targetFrom === 'profit' ? '، عشان كل جنيه في الإعلانات يرجعلك 3.' : '، ده المعتاد عندك.'}</>}
            </p>
            {budget > 0 ? (
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-ink-2">
                  <span>صرفت <span className="font-semibold text-ink tnum">{fmtEgp(plan.spent, 'ar')}</span> من <span className="tnum">{fmtEgp(budget, 'ar')}</span> الشهر ده</span>
                  <button type="button" onClick={() => setBudgetOpen(true)} className="font-medium text-accent-ink hover:underline">غيّر الميزانية</button>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100} aria-label="اللي اتصرف من ميزانية الشهر">
                  <div className={cx('h-full rounded-full transition-[width] duration-300', used >= 90 ? 'bg-bad' : used >= 70 ? 'bg-warn' : 'bg-accent')} style={{ width: `${used}%` }} />
                </div>
              </div>
            ) : (
              <Button size="sm" icon={Wallet} onClick={() => setBudgetOpen(true)}>حدد ميزانية الشهر</Button>
            )}
          </div>
          <Segmented
            label="الميديا باير يشتغل إزاي"
            value={mode}
            options={MODES}
            onChange={(next) => void run((r) => r.setMediaBuyer(project.id, { mode: next }), { key: 'buyer-mode', success: next === 'auto' ? 'تمام، هيشتغل لوحده من غير ما يعدي الميزانية' : next === 'off' ? 'وقفته' : 'تمام، هيقترح وانت توافق' })}
          />
        </div>
      )}
      {!project && <p className="border-b border-line px-5 py-3 text-sm text-ink-3 sm:px-6">اختار مشروع من فوق عشان تغيّر الميزانية أو طريقة الشغل.</p>}

      {mode === 'off' && project ? (
        <EmptyState icon={Pause} title="الميديا باير واقف">شغّله من فوق عشان يراجع إعلاناتك كل يوم.</EmptyState>
      ) : open.length === 0 ? (
        <EmptyState icon={Sparkles} title="كله تمام">مفيش إعلان محتاج يتغير النهارده. هيراجع تاني الساعة 6.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {open.map((a, i) => <ActionRow key={a.id} a={a} first={i === 0} showProject={!project} projectName={projectName(a.projectId)} />)}
        </ul>
      )}

      {history.length > 0 && (
        <div className="border-t border-line px-5 py-3 sm:px-6">
          <button type="button" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)} className="inline-flex items-center gap-1.5 font-medium text-ink-2 hover:text-ink">
            <ChevronDown className={cx('size-4 transition-transform', historyOpen && 'rotate-180')} aria-hidden />
            اللي عمله قبل كده
          </button>
          {historyOpen && (
            <ul className="mt-3 space-y-3 pb-2">
              {history.map((a) => {
                const word = STATUS_WORD[a.status];
                return (
                  <li key={a.id} className="flex items-start gap-3">
                    {word && <Badge tone={word.tone}>{word.text}</Badge>}
                    <div className="min-w-0">
                      <p className="line-clamp-1"><bdi>{a.title}</bdi></p>
                      <p className="text-sm text-ink-3">{fmtRelative(a.appliedAt ?? a.decidedAt ?? a.createdAt, 'ar')}{a.status === 'failed' ? ' · فيسبوك رفض التغيير، اعمله بإيدك من مدير الإعلانات' : ''}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {budgetOpen && project && <BudgetDialog project={project} onClose={() => setBudgetOpen(false)} />}
    </Panel>
  );
}

function ActionRow({ a, first, showProject, projectName }: { a: MediaBuyerAction; first: boolean; showProject: boolean; projectName: string }) {
  const { run, isPending, state } = useOrbit();
  const { icon: I, tint } = KIND[a.kind];
  const post = a.postId ? state.posts.find((p) => p.id === a.postId) : undefined;
  const approveText = a.kind === 'boost_post' ? 'هموّله' : a.kind === 'new_creative' ? 'تمام' : 'موافق';
  const done = a.kind === 'boost_post' ? 'تمام. افتح البوست على فيسبوك ودوس "ترويج" بالمبلغ ده' : a.kind === 'new_creative' ? 'تمام، جهّز صورة جديدة من البوستات' : a.kind === 'pause' ? 'وقفناه' : 'اتغيّر';
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className={cx('flex size-11 shrink-0 items-center justify-center rounded-[14px]', tint)} aria-hidden="true"><I className="size-5" /></span>
        <div className="min-w-0">
          <p className="font-semibold leading-snug"><bdi>{a.title}</bdi></p>
          <p className="mt-0.5 text-ink-2">{a.reason}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
            {a.proposedDailyEgp !== null && a.kind !== 'pause' && (
              <span className="tnum">
                {a.currentDailyEgp !== null ? <>{fmtEgp(a.currentDailyEgp, 'ar')} ← </> : null}
                <span className="font-semibold text-ink">{fmtEgp(a.proposedDailyEgp, 'ar')}</span> في اليوم
              </span>
            )}
            {a.status === 'approved' && <Badge tone="accent">بيتنفذ على فيسبوك</Badge>}
            {showProject && <span>{projectName}</span>}
            {post?.platformUrl && <a href={post.platformUrl} target="_blank" rel="noreferrer" className="font-medium text-accent-ink hover:underline">افتح البوست</a>}
          </p>
        </div>
      </div>
      {a.status === 'proposed' && (
        <div className="flex shrink-0 gap-2 ps-14 sm:ps-0">
          <Button variant="ghost" loading={isPending(`buyer-no-${a.id}`)} onClick={() => void run((r) => r.decideBuyerAction(a.id, 'dismiss'), { key: `buyer-no-${a.id}`, success: 'تمام، مش هنعمله' })}>لأ</Button>
          <Button variant={first ? 'primary' : 'secondary'} loading={isPending(`buyer-ok-${a.id}`)} onClick={() => void run((r) => r.decideBuyerAction(a.id, 'approve'), { key: `buyer-ok-${a.id}`, success: done })}>{approveText}</Button>
        </div>
      )}
    </li>
  );
}

function BudgetDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const { run, isPending } = useOrbit();
  const [value, setValue] = useState(String(project.adMonthlyBudgetEgp || ''));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = Math.max(0, Math.round(Number(value) || 0));
    if (await run((r) => r.setMediaBuyer(project.id, { monthlyBudgetEgp: n }), { key: 'buyer-budget', success: n ? `تمام، مش هيعدي ${fmtEgp(n, 'ar')} في الشهر` : 'شلنا الحد' })) onClose();
  };
  return (
    <Modal
      title="ميزانية الإعلانات في الشهر"
      description={project.nameAr || project.name}
      closeLabel="اقفل"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>رجوع</Button>
          <Button type="submit" form="buyer-budget" variant="primary" loading={isPending('buyer-budget')}>احفظ</Button>
        </>
      }
    >
      <form id="buyer-budget" onSubmit={(e) => void save(e)}>
        <Field label="أقصى مبلغ في الشهر (ج.م)" hint="الميديا باير عمره ما هيعدي الرقم ده. اكتب 0 لو مش عايز حد.">
          {(a) => <Input {...a} type="number" inputMode="numeric" min={0} step={500} dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} className="text-lg" autoFocus />}
        </Field>
      </form>
    </Modal>
  );
}
