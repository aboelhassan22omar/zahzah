import { useEffect, useState } from 'react';
import { ExternalLink, FileSpreadsheet, Mail, Search } from 'lucide-react';
import { apiRequest, getErrorMessage } from '../../data/apiClient';
import { Badge, Button, Panel, Switch } from '../../ui';
import type { BrandPageProps } from './shared';

interface Brief {
  market: string;
  marketNameAr: string;
  createdAt: string;
  observations: number;
  verified: number;
  hooks: string[];
  formats: string[];
  offers: string[];
  pricingGaps: string[];
  ideas: string[];
  manualChecks: Array<{ label: string; url: string }>;
  sources: Array<{ url: string; title: string; verified: boolean }>;
}
interface Delivery { key: string; kind: string; status: 'sent' | 'no_sender' | 'failed' | 'sending'; subject: string; lastAttemptAt: string; reasonAr?: string; messageId?: string }
interface Overview {
  workspace: { slug: string; label: string };
  switches: Record<string, boolean>;
  providers: { tavily: { configured: boolean; cap: number; usage: { used: number; cap: number } | null }; email: { configured: boolean; to: string | null } };
  catalogSource: string;
  scout: { briefs: Brief[] };
  ads: AdsReport | null;
  deliveries: Delivery[];
}
interface AdsReport {
  meta: { spendEgp: number; metaPurchases: number | null };
  orders: { total: number; delivered: number; cancelled: number; returned: number; codShare: number | null; fromMetaDelivered: number };
  attribution: { noteAr: string };
  roas: { meta: number | null; verifiedDelivered: number | null };
  deliveredOrderCacEgp: number | null;
  contribution: { noteAr: string };
  evidence: { noteAr: string };
  testPlan: { tests: Array<{ name: string; creative: string; budgetEgp: number; dailyCapEgp: number }>; reserveEgp: number; durationDays: number; rules: { hold: string; stop: string; scale: string }; noteAr: string };
  warnings: string[];
}

const STATUS: Record<Delivery['status'], { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }> = {
  sent: { label: 'اتبعت', tone: 'good' },
  no_sender: { label: 'متبعتش: مفيش إيميل متظبط', tone: 'warn' },
  failed: { label: 'فشل', tone: 'bad' },
  sending: { label: 'بيتبعت', tone: 'neutral' },
};
const JOB_AR: Record<string, string> = { workspace: 'كل حاجة', scout: 'البحث عن المنافسين', ads: 'تقرير الإعلانات', report: 'التقرير اليومي' };
const readFile = (f: File) => f.text();

/** Read-only insights (backend/src/insights): daily report e-mail, competitor scout, ads report from CSV files. */
export function InsightsPage({ brand }: BrandPageProps) {
  const ws = brand.slug;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<{ meta?: File; orders?: File }>({});
  const base = `/api/insights/${encodeURIComponent(ws)}`;

  const load = () => apiRequest<Overview>('GET', base).then(setData, (e) => setError(getErrorMessage(e, 'ar')));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws]);

  const act = async (key: string, work: () => Promise<string>) => {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      setMessage(await work());
      await load();
    } catch (e) {
      setError(getErrorMessage(e, 'ar'));
    } finally {
      setBusy(null);
    }
  };

  if (import.meta.env.VITE_DEMO_MODE === 'true') return <p className="text-ink-2">الجزء ده محتاج السيرفر، ومش شغال في وضع العينة.</p>;
  if (!data) return error ? <p className="text-ink-2">{error}</p> : null;

  const lastDaily = data.deliveries.find((d) => d.key.startsWith('daily:'));
  const usage = data.providers.tavily.usage;

  return (
    <div className="space-y-6">
      {(message || error) && <p className={error ? 'text-bad' : 'text-ink-2'}>{error || message}</p>}

      <Panel
        title="التقرير اليومي (7:30 مساءً)"
        description={data.providers.email.configured ? `بيتبعت لـ ${data.providers.email.to}. فيه أرقام بس، من غير بيانات عملاء.` : 'مفيش إيميل متظبط لسه (SMTP_URL و REPORT_EMAIL_TO)، فالتقرير بيتحفظ هنا بس ومش بيتبعت.'}
        actions={
          <Button icon={Mail} loading={busy === 'test'} onClick={() => void act('test', async () => {
            const r = await apiRequest<{ delivery: Delivery }>('POST', `${base}/report/test`, {});
            return r.delivery.status === 'sent' ? 'التقرير التجريبي اتبعت.' : r.delivery.reasonAr ?? 'التقرير التجريبي متبعتش.';
          })}>
            ابعت تقرير تجريبي
          </Button>
        }
      >
        {lastDaily ? (
          <p className="flex flex-wrap items-center gap-2">
            آخر تقرير: {lastDaily.subject} <Badge tone={STATUS[lastDaily.status].tone}>{STATUS[lastDaily.status].label}</Badge>
          </p>
        ) : (
          <p className="text-ink-2">لسه مفيش تقرير يومي اتعمل.</p>
        )}
      </Panel>

      <Panel
        title="المنافسين في مصر والسعودية"
        description={
          data.providers.tavily.configured
            ? `بحث مجاني (Tavily) مرة في الأسبوع. الرصيد المجاني الشهر ده: ${usage ? `${usage.used} من ${usage.cap}` : `0 من ${data.providers.tavily.cap}`}. لما يخلص بيقف لوحده.`
            : 'محتاج مفتاح Tavily المجاني (TAVILY_API_KEY) عشان يدوّر.'
        }
        actions={
          <Button icon={Search} loading={busy === 'scout'} disabled={!data.providers.tavily.configured} onClick={() => void act('scout', async () => (await apiRequest<{ messageAr: string }>('POST', `${base}/scout/run`, {})).messageAr)}>
            دوّر دلوقتي
          </Button>
        }
      >
        {data.scout.briefs.length === 0 ? (
          <p className="text-ink-2">لسه مدورناش.</p>
        ) : (
          <div className="space-y-6">
            {latestPerMarket(data.scout.briefs).map((b) => (
              <section key={b.market} className="space-y-2">
                <h3 className="font-semibold">
                  {b.marketNameAr} <span className="text-sm font-normal text-ink-3">· {b.verified} مصدر متأكد منه من {b.observations}</span>
                </h3>
                <List title="الأسعار" items={b.pricingGaps} />
                <List title="بيعملوا إيه" items={[...b.hooks, ...b.formats]} />
                {b.offers.length > 0 && <List title="عروضهم (للفهم مش للنسخ)" items={b.offers} />}
                <List title="3 أفكار لينا من منتجاتنا" items={b.ideas} />
                <div className="flex flex-wrap gap-3 text-sm">
                  {b.manualChecks.map((m) => (
                    <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-accent hover:underline">
                      <ExternalLink className="size-4" aria-hidden />
                      {m.label}
                    </a>
                  ))}
                </div>
                {b.sources.length > 0 && (
                  <details className="text-sm text-ink-2">
                    <summary className="cursor-pointer">المصادر ({b.sources.length})</summary>
                    <ul className="mt-2 space-y-1">
                      {b.sources.map((s) => (
                        <li key={s.url}>
                          <a href={s.url} target="_blank" rel="noreferrer" className="hover:underline" dir="auto">{s.title || s.url}</a>
                          {!s.verified && <span className="text-ink-3"> · مش متأكدين منه</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="الإعلانات بتكسب؟ (من ملفات بس)" description="ارفع ملف إعلانات ميتا (CSV من Ads Manager) وملف طلبات المتجر (CSV). زهزه بيقرا بس: مبيشغلش ولا بيعدل أي إعلان.">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            ملف ميتا
            <input type="file" accept=".csv,text/csv" className="mt-1 block text-sm" onChange={(e) => setFiles((f) => ({ ...f, meta: e.target.files?.[0] }))} />
          </label>
          <label className="text-sm">
            ملف الطلبات
            <input type="file" accept=".csv,text/csv" className="mt-1 block text-sm" onChange={(e) => setFiles((f) => ({ ...f, orders: e.target.files?.[0] }))} />
          </label>
          <Button icon={FileSpreadsheet} loading={busy === 'ads'} disabled={!files.meta || !files.orders} onClick={() => void act('ads', async () => {
            await apiRequest('POST', `${base}/ads/report`, { metaCsv: await readFile(files.meta!), ordersCsv: await readFile(files.orders!) });
            return 'التقرير جاهز تحت.';
          })}>
            احسب
          </Button>
        </div>
        {data.ads && <AdsSummary r={data.ads} />}
      </Panel>

      <Panel title="إيقاف" description="توقف أي جزء في أي وقت. الإيقاف بيتسجل باسمك.">
        <ul className="divide-y divide-line">
          {Object.entries(data.switches).map(([k, paused]) => (
            <li key={k} className="flex items-center justify-between py-3">
              <span>{JOB_AR[k] ?? k}{paused && <span className="text-ink-3"> · متوقف</span>}</span>
              <Switch label={`شغّل ${JOB_AR[k] ?? k}`} checked={!paused} disabled={busy === k} onChange={(on) => void act(k, async () => {
                await apiRequest('POST', `${base}/switch`, { target: k, paused: !on });
                return on ? 'اشتغل تاني.' : 'اتوقف.';
              })} />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function latestPerMarket(briefs: Brief[]): Brief[] {
  const out = new Map<string, Brief>();
  for (const b of [...briefs].sort((a, c) => c.createdAt.localeCompare(a.createdAt))) if (!out.has(b.market)) out.set(b.market, b);
  return [...out.values()];
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="text-sm font-medium text-ink-3">{title}</p>
      <ul className="list-disc space-y-1 ps-5">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </div>
  );
}

const egp = (n: number | null) => (n === null ? 'غير متاح' : `${Math.round(n).toLocaleString('en-US')} جنيه`);
const times = (n: number | null) => (n === null ? 'غير متاح' : `${n} جنيه`);

function AdsSummary({ r }: { r: AdsReport }) {
  return (
    <div className="mt-5 space-y-3">
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="صرفت" value={egp(r.meta.spendEgp)} />
        <Stat label="طلبات اتسلمت من الإعلانات" value={String(r.orders.fromMetaDelivered)} />
        <Stat label="كل جنيه إعلان رجّع (اتسلم فعلاً)" value={times(r.roas.verifiedDelivered)} />
        <Stat label="ميتا بتقول رجّع" value={times(r.roas.meta)} />
        <Stat label="الطلب المتسلم كلفك" value={egp(r.deliveredOrderCacEgp)} />
        <Stat label="اتلغى" value={String(r.orders.cancelled)} />
        <Stat label="مرتجع" value={String(r.orders.returned)} />
        <Stat label="دفع عند الاستلام" value={r.orders.codShare === null ? 'غير متاح' : `${Math.round(r.orders.codShare * 100)}%`} />
      </ul>
      {[r.attribution.noteAr, r.contribution.noteAr, r.evidence.noteAr, ...r.warnings].map((t) => <p key={t} className="text-ink-2">{t}</p>)}
      <div className="rounded-xl bg-raised p-4">
        <p className="font-semibold">لو هتجرب بـ1,000 جنيه ({r.testPlan.durationDays} أيام)</p>
        <ul className="mt-2 list-disc space-y-1 ps-5">
          {r.testPlan.tests.map((t) => <li key={t.name}>{t.name}: {t.creative} ({t.budgetEgp} جنيه، أقصى {t.dailyCapEgp} في اليوم)</li>)}
          <li>احتياطي: {r.testPlan.reserveEgp} جنيه</li>
          <li>استنى: {r.testPlan.rules.hold}</li>
          <li>وقّف: {r.testPlan.rules.stop}</li>
          <li>زوّد: {r.testPlan.rules.scale}</li>
        </ul>
        <p className="mt-2 text-sm text-ink-3">{r.testPlan.noteAr}</p>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <li className="rounded-xl bg-raised p-3">
      <p className="text-sm text-ink-3">{label}</p>
      <p className="font-semibold tnum">{value}</p>
    </li>
  );
}
