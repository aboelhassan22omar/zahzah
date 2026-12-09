import { useState } from 'react';
import { CircleAlert, Volume2 } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { getErrorMessage, type VoiceSynthesis } from '../../data/repository';
import { Button, Field, Panel, Select } from '../../ui';
import { countAr, fmtDay, fmtEgp, fmtNumber } from '../../lib/format';
import type { WeeklyReport } from '../../types/domain';
import { Answer, CopyButton, More, Note, richText, type BrandPageProps } from './shared';

export function ReportPage({ brand }: BrandPageProps) {
  const { state, tr, locale, run, isPending, project, openDialog } = useOrbit();
  const [picked, setPicked] = useState<string | null>(null);
  const reports = state.weeklyReports
    .filter((r) => r.projectId === brand.id)
    .sort((a, b) => b.weekEnd.localeCompare(a.weekEnd) || b.createdAt.localeCompare(a.createdAt));
  const report = reports.find((r) => r.id === picked) ?? reports[0];
  const phone = brand.weeklyDigestPhone?.trim();
  const range = (r: WeeklyReport) => tr(`${fmtDay(r.weekStart, locale)} to ${fmtDay(r.weekEnd, locale)}`, `من ${fmtDay(r.weekStart, locale)} لـ ${fmtDay(r.weekEnd, locale)}`);
  const egp = (n: number) => fmtEgp(Math.round(n), locale);

  const generate = async () => {
    const ok = await run((r) => r.generateWeeklyReport(brand.id), { key: 'weekly-report', success: tr('The report is ready', 'التقرير جاهز') });
    if (ok) setPicked(null);
  };
  const build = (
    <Button variant={report ? 'secondary' : 'primary'} loading={isPending('weekly-report')} onClick={() => void generate()}>
      {report ? tr('Make a new report now', 'جهّز تقرير جديد دلوقتي') : tr('Make the report now', 'جهّز التقرير دلوقتي')}
    </Button>
  );

  return (
    <>
      {report ? (
        <Answer
          note={
            report.totalLeads > 0 && report.totalSpendEgp > 0
              ? tr(`${egp(report.totalSpendEgp)} went to ads, so each customer cost ${egp(report.totalSpendEgp / report.totalLeads)}.`, `صرفت ${egp(report.totalSpendEgp)} على الإعلانات، يعني العميل كلفك ${egp(report.totalSpendEgp / report.totalLeads)}.`)
              : tr(`${egp(report.totalSpendEgp)} went to ads.`, `صرفت ${egp(report.totalSpendEgp)} على الإعلانات.`)
          }
        >
          {tr(
            `${range(report)}: ${fmtNumber(report.totalLeads, locale)} ${report.totalLeads === 1 ? 'customer' : 'customers'} wrote to you and your posts got ${fmtNumber(report.totalViews, locale)} views.`,
            `${range(report)}: ${report.totalLeads === 0 ? 'محدش كلمك' : `كلمك ${countAr(report.totalLeads, 'عميل واحد', 'عميلين', 'عملاء', 'عميل')}`}، وبوستاتك جابت ${fmtNumber(report.totalViews, locale)} مشاهدة.`,
          )}
        </Answer>
      ) : (
        <Answer>{tr('No report yet. It sums up your last 7 days in a few lines.', 'لسه مفيش تقرير. بيقولك آخر 7 أيام مشيوا إزاي في كام سطر.')}</Answer>
      )}

      {report ? <ReportBody key={`${report.id}:${report.createdAt}`} brand={brand} report={report} /> : build}

      <Panel title={tr('Every Friday at 9 pm', 'كل جمعة الساعة 9 بالليل')}>
        <p>
          {phone ? (
            <>{tr('It reaches you on WhatsApp at ', 'بيوصلك لوحده على واتساب، على ')}<bdi dir="ltr" className="whitespace-nowrap font-medium tnum">{phone}</bdi></>
          ) : (
            <span className="text-warn">{tr('It isn’t sent: there is no phone number.', 'مش بيتبعت، عشان مفيش رقم موبايل.')}</span>
          )}
        </p>
        {project ? (
          <Button className="mt-4" onClick={() => openDialog('channels')}>{phone ? tr('Change the number', 'غيّر الرقم') : tr('Add a number', 'ضيف رقم')}</Button>
        ) : (
          !phone && <p className="mt-1 text-ink-2">{tr('Choose the project at the top of the screen, then add it.', 'اختار المشروع من فوق خالص، وبعدين ضيفه.')}</p>
        )}
      </Panel>

      {report && (
        <More label={tr('Other reports', 'تقارير تانية')}>
          <Panel>
            <div className="space-y-5">
              {reports.length > 1 && (
                <Field label={tr('Open an older one', 'افتح تقرير قديم')}>
                  {(a) => (
                    <Select {...a} className="max-w-80" value={report.id} onChange={(e) => setPicked(e.target.value)}>
                      {reports.map((r) => <option key={r.id} value={r.id}>{range(r)}</option>)}
                    </Select>
                  )}
                </Field>
              )}
              {build}
            </div>
          </Panel>
        </More>
      )}
    </>
  );
}

function ReportBody({ brand, report }: BrandPageProps & { report: WeeklyReport }) {
  const { tr, isAr, locale, repo, toast } = useOrbit();
  const [voice, setVoice] = useState<VoiceSynthesis | null>(null);
  const [busy, setBusy] = useState(false);
  const text = isAr ? report.summaryAr || report.summaryEn : report.summaryEn || report.summaryAr;
  const script = report.voiceScriptAr.trim();

  const speak = async () => {
    setBusy(true);
    try {
      setVoice(await repo.synthesizeVoice({ project: brand, text: report.voiceScriptAr }));
    } catch (err) {
      toast(getErrorMessage(err, locale), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div aria-live="polite">
        {voice?.url ? (
          <audio controls autoPlay preload="metadata" src={voice.url} className="w-full" aria-label={tr('The report, spoken', 'التقرير بالصوت')} />
        ) : voice ? (
          <div className="space-y-3">
            <Note icon={CircleAlert} tone="warn">{tr('Voice isn’t set up on the server yet. This is what it says:', 'الصوت لسه مش متركّب على السيرفر. ده الكلام اللي كان هيتقال:')}</Note>
            <p dir="rtl" lang="ar" className="max-w-[60ch] leading-relaxed [overflow-wrap:anywhere]">{script}</p>
          </div>
        ) : (
          script && (
            <Button variant="primary" icon={Volume2} loading={busy} onClick={() => void speak()}>
              {busy ? tr('Getting the voice ready', 'الصوت بيتجهز') : tr('Listen to it', 'اسمعه')}
            </Button>
          )
        )}
      </div>
      <More label={tr('Read the whole report', 'اقرا التقرير كله')}>
        <Panel>
          <div dir="auto" className="whitespace-pre-line leading-relaxed [overflow-wrap:anywhere]">{richText(text)}</div>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
            <CopyButton text={text} label={tr('Copy it', 'انسخه')} />
            <p className="text-sm text-ink-2">
              {report.sentAt ? (
                <>{tr(`Sent to you on ${fmtDay(report.sentAt, locale)}`, `اتبعتلك يوم ${fmtDay(report.sentAt, locale)}`)}{report.sentToPhone && <> {tr('to', 'على')} <bdi dir="ltr" className="tnum">{report.sentToPhone}</bdi></>}</>
              ) : (
                tr('Not sent on WhatsApp', 'ما اتبعتش على واتساب')
              )}
            </p>
          </div>
        </Panel>
      </More>
    </>
  );
}
