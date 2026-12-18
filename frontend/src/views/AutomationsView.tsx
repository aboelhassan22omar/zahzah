import { useState } from 'react';
import { CircleAlert, CircleCheck, CirclePause, CircleX, ExternalLink, PlugZap } from 'lucide-react';
import type { AutomationWorkflow, WorkflowRun } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { Badge, Button, EmptyState, PageHeader, Panel, Segmented, Switch } from '../ui';
import { countAr, cx, fmtDateTime, fmtDuration, minutesSince } from '../lib/format';
import { Figure, FoldRow, More } from './growth/shared';
import { CONTENT_ENABLED } from '../app/features';

const EDITOR_URL = 'http://localhost:5678';
/** Runs on incoming messages only, so a manual run just checks the Meta connection. */
const CONNECTION_CHECKS = ['wf-03', 'wf-06'];
const PAGE = 5;

type Pair = [en: string, ar: string];
const COPY: Record<string, { name: Pair; does: Pair; when: Pair; off: Pair }> = {
  'wf-01': {
    name: ['Makes and publishes your posts', 'بيجهّز بوستاتك وينزّلها'],
    does: ['Keeps 7 days ready, and publishes only what you approved.', 'بيجهّز 7 أيام قدام، وبينزّل اللي وافقت عليه بس.'],
    when: ['Every day at 10 am, 3 pm and 8 pm', 'كل يوم 10 الصبح و3 العصر و8 بالليل'],
    off: ['Stopped. No posts go out until you turn it on.', 'وقف. مفيش بوستات هتنزل لحد ما تشغّله.'],
  },
  'wf-02': {
    name: ['Brings your numbers', 'بيجيبلك الأرقام'],
    does: ['Views, followers and what the ads cost.', 'المشاهدات والمتابعين واللي اتصرف على الإعلانات.'],
    when: ['Every 6 hours', 'كل 6 ساعات'],
    off: ['Stopped. The numbers stay old until you turn it on.', 'وقف. الأرقام هتفضل قديمة لحد ما تشغّله.'],
  },
  'wf-03': {
    name: ['Answers on WhatsApp', 'بيرد على واتساب'],
    does: ['Replies to customers, and tells you when one needs you or wants to buy.', 'بيرد على العملاء، ويقولك لو حد محتاجك أو عايز يشتري.'],
    when: ['As soon as a message comes', 'أول ما توصل رسالة'],
    off: ['Stopped. Customers get no reply until you turn it on.', 'وقف. العملاء مش هيترد عليهم لحد ما تشغّله.'],
  },
  'wf-04': {
    name: ['Answers price comments and sends your report', 'بيرد على كومنتات السعر ويبعتلك التقرير'],
    does: ['Says the price in public and sends a private message.', 'بيقول السعر قدام الناس، ويبعت رسالة خاصة.'],
    when: ['With every comment, and the report on Friday at 9 pm', 'مع كل كومنت، والتقرير الجمعة 9 بالليل'],
    off: ['Stopped. No comment replies and no report until you turn it on.', 'وقف. مفيش ردود على الكومنتات ولا تقرير لحد ما تشغّله.'],
  },
  'wf-05': {
    name: ['Runs your ads (media buyer)', 'الميديا باير: بيدير إعلاناتك'],
    does: ['Puts more money on the ads that bring cheap customers and stops the ones that waste it, inside your monthly budget.', 'بيزود الفلوس على الإعلان اللي بيجيب عملاء رخاص، ويوقف اللي بيضيع فلوس، من غير ما يعدي ميزانية الشهر.'],
    when: ['Every day at 9 am and 6 pm', 'كل يوم 9 الصبح و6 بالليل'],
    off: ['Stopped. Your ads keep running as they are, nobody watches their cost.', 'وقف. الإعلانات هتفضل شغالة زي ما هي من غير ما حد يراقب تكلفتها.'],
  },
  'wf-06': {
    name: ['Answers on Messenger and Instagram', 'بيرد على ماسنجر وإنستجرام'],
    does: ['Same seller as WhatsApp, in your page and Instagram messages.', 'نفس البياع بتاع واتساب، في رسايل الصفحة وإنستجرام.'],
    when: ['As soon as a message comes', 'أول ما توصل رسالة'],
    off: ['Stopped. Page and Instagram messages get no reply until you turn it on.', 'وقف. رسايل الصفحة وإنستجرام مش هيترد عليها لحد ما تشغّله.'],
  },
};

type Health = 'ok' | 'off' | 'trouble';
const HEALTH = {
  ok: { tone: 'good', icon: CircleCheck, en: 'Working', ar: 'شغال' },
  off: { tone: 'warn', icon: CirclePause, en: 'Stopped', ar: 'واقف' },
  trouble: { tone: 'bad', icon: CircleAlert, en: 'Has a problem', ar: 'فيه مشكلة' },
} as const;
const RESULT = {
  success: { color: 'text-good', icon: CircleCheck, en: 'Worked', ar: 'نجح' },
  warning: { color: 'text-warn', icon: CircleAlert, en: 'Worked, with a note', ar: 'فيه ملاحظة' },
  failed: { color: 'text-bad', icon: CircleX, en: 'Didn’t work', ar: 'ما نجحش' },
} as const;

/** `runs` is newest first. */
const healthOf = (w: AutomationWorkflow, runs: WorkflowRun[]): Health => (w.status !== 'active' ? 'off' : runs[0]?.status === 'failed' ? 'trouble' : 'ok');

function useText() {
  const { tr, isAr } = useOrbit();
  return (w: AutomationWorkflow) => {
    const c = COPY[w.id];
    return c
      ? { name: tr(...c.name), does: tr(...c.does), when: tr(...c.when), off: tr(...c.off) }
      : {
          name: isAr ? w.nameAr || w.name : w.name,
          does: isAr ? w.descriptionAr || w.description : w.description,
          when: isAr ? w.scheduleLabelAr || w.scheduleLabel : w.scheduleLabel,
          off: tr('Stopped', 'وقف'),
        };
  };
}

function Row({ w, runs, open, onToggle }: { w: AutomationWorkflow; runs: WorkflowRun[]; open: boolean; onToggle: () => void }) {
  const { tr, run, isPending } = useOrbit();
  const text = useText()(w);
  const health = healthOf(w, runs);
  const on = w.status === 'active';
  return (
    <FoldRow
      title={text.name}
      label={tr('Details', 'التفاصيل')}
      open={open}
      onToggle={onToggle}
      details={<Details w={w} runs={runs} health={health} />}
      trailing={
        <Switch
          checked={on}
          label={text.name}
          disabled={isPending(`toggle:${w.id}`)}
          onChange={() => void run((r) => r.toggleWorkflowStatus(w.id), { key: `toggle:${w.id}`, success: on ? text.off : tr('It’s on again', 'تمام، اشتغل تاني') })}
        />
      }
    >
      <p>{text.when}</p>
      <Badge tone={HEALTH[health].tone} icon={HEALTH[health].icon} className="mt-2 text-sm!">{tr(HEALTH[health].en, HEALTH[health].ar)}</Badge>
    </FoldRow>
  );
}

function Details({ w, runs, health }: { w: AutomationWorkflow; runs: WorkflowRun[]; health: Health }) {
  const { tr, locale, run, isPending, mode } = useOrbit();
  const text = useText()(w);
  const isCheck = CONNECTION_CHECKS.includes(w.id);
  const ranAt = Date.parse(w.lastRunAt) > 0 ? w.lastRunAt : runs[0]?.startedAt;
  const ago = ranAt ? minutesSince(ranAt) : 0;
  const took = (ms: number) => {
    if (ms >= 60_000) return fmtDuration(Math.round(ms / 60_000), locale);
    const s = Math.round(ms / 1000);
    if (s < 1) return tr('under a second', 'أقل من ثانية');
    return tr(`${s} seconds`, countAr(s, 'ثانية', 'ثانيتين', 'ثواني', 'ثانية'));
  };

  return (
    <>
      <p className="max-w-[60ch]">{text.does}</p>
      {health === 'trouble' && <p className="text-bad">{tr('It didn’t work last time. Press the button to try again.', 'آخر مرة ما نجحش. دوس على الزرار وجرّب تاني.')}</p>}
      <div>
        <Button
          variant={health === 'trouble' ? 'primary' : 'secondary'}
          loading={isPending(`run:${w.id}`)}
          disabled={health === 'off'}
          onClick={() =>
            void run((r) => r.runWorkflow(w.id), {
              key: `run:${w.id}`,
              success: isCheck ? tr('Checked. The result is in the last times.', 'اتأكدنا. النتيجة في آخر المرات.') : tr('It started', 'تمام، بدأ يشتغل'),
            })
          }
        >
          {isCheck ? tr('Check it is connected', 'اتأكد إنه متوصل') : tr('Run it now', 'شغّله دلوقتي')}
        </Button>
        {health === 'off' && <p className="mt-2 text-sm text-ink-2">{tr('Turn it on first.', 'افتحه الأول من المفتاح اللي فوق.')}</p>}
      </div>

      <dl className="divide-y divide-line border-y border-line">
        <Figure label={tr('Last time', 'آخر مرة اشتغل')}>
          {!ranAt ? (
            tr('Not yet', 'لسه')
          ) : (
            <time dateTime={ranAt} title={fmtDateTime(ranAt, locale)}>{ago < 1 ? tr('Just now', 'دلوقتي') : tr(`${fmtDuration(ago, 'en')} ago`, `من ${fmtDuration(ago, 'ar')}`)}</time>
          )}
        </Figure>
        {ranAt && w.successRate > 0 && (
          <>
            {/* Rounded down: 99.9 is not "every time". */}
            <Figure label={tr('How often it works', 'بينجح قد إيه')}>{tr(`${Math.floor(w.successRate)} of every 100 times`, `${Math.floor(w.successRate)} من كل 100 مرة`)}</Figure>
            <Figure label={tr('How long it takes', 'بياخد وقت قد إيه')}>{took(w.avgDurationMs)}</Figure>
          </>
        )}
      </dl>

      <More label={tr('Show the last times', 'وريني آخر المرات')}>
        <Runs runs={runs} took={took} />
      </More>

      <div className="text-sm text-ink-3">
        <p>
          {mode === 'local'
            ? tr('This is the trial copy: nothing is really sent or published.', 'دي نسخة تجربة: مفيش حاجة بتتبعت أو بتنزل بجد.')
            : tr('It works for all your projects. While the server is in trial mode, nothing is really sent or published.', 'شغال لكل مشاريعك. وطول ما السيرفر على وضع التجربة، مفيش حاجة بتتبعت أو بتنزل بجد.')}
        </p>
        <a href={EDITOR_URL} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-medium text-accent-ink hover:underline">
          {tr('Technical settings', 'إعدادات للفنيين')}
          <ExternalLink className="size-4" aria-hidden />
        </a>
      </div>
    </>
  );
}

function Runs({ runs, took }: { runs: WorkflowRun[]; took: (ms: number) => string }) {
  const { state, tr, locale } = useOrbit();
  const [only, setOnly] = useState<'all' | 'failed'>('all');
  const [limit, setLimit] = useState(PAGE);
  const failed = runs.filter((r) => r.status === 'failed');
  const shown = only === 'failed' ? failed : runs;
  // The run log is written by the automations in English; the owner reads one Arabic sentence instead.
  const projectAr = (name: string) =>
    /^All Active Projects/.test(name) ? 'كل المشاريع' : (state.projects.find((p) => p.name === name)?.nameAr || name);
  const runSentence = (r: WorkflowRun) => {
    if (/[؀-ۿ]/.test(r.summary)) return <bdi>{r.summary}</bdi>;
    if (/^Skipped: this automation is paused/.test(r.summary)) return 'ما اشتغلش لأنه كان واقف.';
    if (/demo|Demo/.test(r.summary) && r.status !== 'failed') return 'اشتغل تجربة: مفيش حاجة اتبعتت لفيسبوك أو واتساب.';
    if (r.status === 'failed') return 'وقف في النص. لو اتكرر، كلّم اللي ركّب السيستم.';
    if (r.status === 'warning') return 'اشتغل، بس في حاجة صغيرة محتاجة تتشاف.';
    return 'اشتغل وخلص من غير مشاكل.';
  };
  if (!runs.length) return <p className="text-ink-2">{tr('It hasn’t run yet. Each time shows up here.', 'لسه ما اشتغلش. كل مرة يشتغل هتلاقيها هنا.')}</p>;
  return (
    <div className="space-y-4">
      {failed.length > 0 && (
        <Segmented
          label={tr('Which times', 'أنهي مرات')}
          value={only}
          onChange={setOnly}
          options={[
            { value: 'all', label: tr('All', 'كلهم') },
            { value: 'failed', label: tr('Didn’t work', 'اللي ما نجحش'), count: failed.length },
          ]}
        />
      )}
      <ul className="space-y-4">
        {shown.slice(0, limit).map((r) => {
          const s = RESULT[r.status] ?? RESULT.warning;
          return (
            <li key={r.id} className="flex gap-3">
              <s.icon className={cx('mt-0.5 size-5 shrink-0', s.color)} aria-hidden />
              <div className="min-w-0">
                <p><span className="font-medium">{tr(s.en, s.ar)}</span> <time dateTime={r.startedAt} className="text-ink-2">{fmtDateTime(r.startedAt, locale)}</time></p>
                <p className="max-w-[60ch] text-ink-2 [overflow-wrap:anywhere]">{runSentence(r)}</p>
                <p className="text-sm text-ink-3">{r.projectName && <><bdi>{projectAr(r.projectName)}</bdi>{'، '}</>}{tr(`took ${took(r.durationMs)}`, `خد ${took(r.durationMs)}`)}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length > limit && <Button onClick={() => setLimit(limit + 10)}>{tr('Show more', 'وريني كمان')}</Button>}
    </div>
  );
}

export default function AutomationsView() {
  const { state, tr } = useOrbit();
  const textOf = useText();
  const sorted = [...state.workflowRuns].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const rows = state.workflows.filter((w) => CONTENT_ENABLED || w.id !== 'wf-01').map((w) => {
    const runs = sorted.filter((r) => r.workflowId === w.id);
    return { w, runs, health: healthOf(w, runs) };
  });
  const trouble = rows.filter((r) => r.health === 'trouble');
  const off = rows.filter((r) => r.health === 'off');
  // Something broken opens by itself: its button is the next thing to press.
  const [openId, setOpenId] = useState<string | null>(trouble[0]?.w.id ?? null);

  let summary = tr('Everything is working. Nothing for you to do.', 'كله شغال، مش محتاج تعمل حاجة.');
  if (trouble.length === 1) summary = tr(`One has a problem: ${textOf(trouble[0].w).name}.`, `واحد فيه مشكلة، اللي ${textOf(trouble[0].w).name}.`);
  else if (trouble.length > 1) summary = tr(`${trouble.length} have a problem.`, `${trouble.length === 2 ? 'اتنين' : trouble.length} فيهم مشكلة.`);
  else if (off.length === rows.length) summary = tr('Everything is stopped. Turn on what you need.', 'كله واقف. شغّل اللي محتاجه.');
  else if (off.length === 1) summary = tr(`One is stopped: ${textOf(off[0].w).name}. The rest is working.`, `واحد واقف، اللي ${textOf(off[0].w).name}. والباقي شغال.`);
  else if (off.length > 1) summary = tr(`${off.length} are stopped. The rest is working.`, `${off.length === 2 ? 'اتنين' : off.length} واقفين، والباقي شغال.`);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={tr('Runs by itself', 'شغال لوحده')} description={rows.length > 0 && <span role="status" className="text-base">{summary}</span>} />
      <Panel flush>
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map(({ w, runs }) => <Row key={w.id} w={w} runs={runs} open={openId === w.id} onToggle={() => setOpenId(openId === w.id ? null : w.id)} />)}
          </ul>
        ) : (
          <EmptyState icon={PlugZap} title={tr('Nothing here yet', 'لسه مفيش حاجة هنا')}>
            {tr('What works by itself shows up here once the server is set up.', 'اللي بيشتغل لوحده هيظهر هنا لما السيرفر يتجهز.')}
          </EmptyState>
        )}
      </Panel>
    </div>
  );
}
