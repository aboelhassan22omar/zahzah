import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleAlert, CircleCheck, Info, Send } from 'lucide-react';
import type { Project } from '../../types/domain';
import type { WhatsAppSimulation } from '../../data/repository';
import { useOrbit } from '../../app/OrbitContext';
import { Button, Field, Input, Modal, Select, TypingDots } from '../../ui';
import { countAr } from '../../lib/format';
import { Bubble } from './Bubble';
import { HANDLED_BY, MENU_CHOICE } from './leadLabels';
import { PHONE_PATTERN } from '../projectFields';

const PHRASES = ['أهلا', 'عندي كافيه بفرع واحد، ينفع معايا؟', 'هو العميل محتاج تطبيق؟', '1', 'ايوه يلا', 'عايز أتكلم مع المدير'];

/** A test chat gets its own made-up number, so the server keeps its history apart from real customers. */
const testPhone = () => `+2010999${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`;

const seconds = (n: number) => countAr(n, 'ثانية', 'ثانيتين', 'ثواني', 'ثانية');

interface Exchange {
  text: string;
  /** null while the reply is being "typed". */
  result: WhatsAppSimulation | null;
  delaySec: number | null;
}

export function ReplyTester({ onClose }: { onClose: () => void }) {
  const { state, project: active, projectName, repo, run, isPending, toast, tr } = useOrbit();
  const [projectId, setProjectId] = useState(active?.id ?? state.projects[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const [chat, setChat] = useState<Exchange[]>([]);
  const [chatPhone, setChatPhone] = useState(testPhone);
  const exchange = chat.at(-1) ?? null;
  const setExchange = (next: Exchange | null) => setChat((all) => (next ? [...all.slice(0, -1), next] : all.slice(0, -1)));
  const restart = () => {
    cancel();
    setChat([]);
    setChatPhone(testPhone());
    setSaved(false);
    setKeeping(false);
  };
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const timer = useRef(0);
  const turn = useRef(0);

  /** Drops the reply in flight: its timer, and its request once it answers. */
  const cancel = () => {
    turn.current += 1;
    window.clearTimeout(timer.current);
  };
  useEffect(() => cancel, []);

  const project = state.projects.find((p) => p.id === projectId);
  const result = exchange?.result ?? null;

  const send = async (text: string) => {
    const body = text.trim();
    if (!body || !project) return;
    cancel();
    const mine = turn.current;
    const started = Date.now();
    setMessage('');
    setSaved(false);
    setKeeping(false);
    const history = chat
      .filter((x) => x.result)
      .flatMap((x) => [{ from: 'customer' as const, text: x.text }, { from: 'business' as const, text: x.result!.replyText }]);
    setChat((all) => [...all.filter((x) => x.result), { text: body, result: null, delaySec: null }]);
    try {
      const reply = await repo.simulateWhatsAppReply({
        project,
        messageText: body,
        customerName: name.trim() || undefined,
        fromPhone: phone.trim() || chatPhone,
        history,
      });
      if (mine !== turn.current) return;
      setExchange({ text: body, result: null, delaySec: reply.typingDelaySec });
      timer.current = window.setTimeout(
        () => setExchange({ text: body, result: reply, delaySec: reply.typingDelaySec }),
        Math.max(0, reply.typingDelaySec * 1000 - (Date.now() - started)),
      );
    } catch (e) {
      if (mine !== turn.current) return;
      setExchange(null);
      setMessage(body);
      toast(e instanceof Error ? e.message : String(e), 'bad');
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !exchange || !result) return;
    const customerName = name.trim();
    const ok = await run(
      (r) =>
        r.addSimulatedLead({
          projectId: project.id,
          adCampaignId: null,
          customerName,
          phone: phone.trim(),
          sourceAdName: tr('Reply test', 'تجربة الرد'),
          menuSelection: result.menuSelection,
          lastMessage: exchange.text,
          aiReplySummary: result.replySummary,
          handledBy: result.handledBy,
          status: result.dealReady ? 'won' : result.menuSelection === '2' ? 'demo_booked' : 'new',
          needsHuman: result.needsHuman || undefined,
          humanReason: result.humanReason,
          dealReady: result.dealReady || undefined,
          dealAlertSentTo: result.dealReady ? result.alertPhone : undefined,
        }),
      { key: 'save-test-lead', success: tr(`${customerName} added to your leads`, `ضفنا ${customerName} للعملاء`) },
    );
    if (!ok) return;
    setSaved(true);
    if (!result.needsHuman && !result.dealReady) return;
    const quote = exchange.text.slice(0, 80);
    const copy = result.needsHuman
      ? { type: 'human_handoff' as const, title: `${customerName} needs you`, titleAr: `${customerName} محتاج يكلمك` }
      : { type: 'deal_closed' as const, title: `Deal closed with ${customerName}`, titleAr: `${customerName} وافق يشتري` };
    await run((r) =>
      r.pushNotification({ ...copy, projectId: project.id, targetTab: 'whatsapp-leads', message: `Wrote: "${quote}"`, messageAr: `كتب: "${quote}"` }),
    );
  };

  return (
    <Modal
      side="end"
      title={tr('Test the auto-reply', 'جرّب الرد التلقائي')}
      description={tr('Write as a customer would. Nothing is sent to WhatsApp.', 'اكتب كأنك عميل. مفيش حاجة هتتبعت على واتساب.')}
      closeLabel={tr('Close', 'اقفل')}
      onClose={onClose}
    >
      {!project ? (
        <p className="text-ink-2">{tr('Add a project first, then test how it answers.', 'ضيف مشروع الأول، وبعدين جرّب الرد بتاعه.')}</p>
      ) : (
        <div className="space-y-6">
          {!active && (
            <Field label={tr('Project', 'المشروع')}>
              {(a11y) => (
                <Select
                  {...a11y}
                  value={projectId}
                  onChange={(e) => {
                    restart();
                    setProjectId(e.target.value);
                  }}
                >
                  {state.projects.map((p) => <option key={p.id} value={p.id}>{projectName(p.id)}</option>)}
                </Select>
              )}
            </Field>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(message);
            }}
          >
            <Field label={tr('Customer message', 'رسالة العميل')}>
              {(a11y) => (
                <div className="flex gap-2">
                  <Input {...a11y} dir="auto" value={message} onChange={(e) => setMessage(e.target.value)} placeholder={tr('Type a message', 'اكتب رسالة')} maxLength={1000} />
                  <Button type="submit" variant="primary" disabled={!message.trim()}>
                    <Send className="flip-rtl size-4" aria-hidden />
                    {tr('Send', 'ابعت')}
                  </Button>
                </div>
              )}
            </Field>
            <div role="group" aria-label={tr('Example messages', 'رسايل جاهزة')} className="mt-2.5 flex flex-wrap gap-2">
              {PHRASES.map((p) => (
                <Button key={p} size="sm" className="h-11" onClick={() => void send(p)}>
                  <bdi>{p}</bdi>
                </Button>
              ))}
            </div>
          </form>

          {chat.length > 0 && (
            <div aria-live="polite" className="space-y-4 border-t border-line pt-5">
              <div className="flex items-center justify-between">
                <p className="text-sm text-ink-3">المحادثة بتكمل زي واتساب بالظبط</p>
                <Button size="sm" variant="ghost" onClick={restart}>محادثة جديدة</Button>
              </div>
              {chat.slice(0, -1).map((x, i) => (
                <div key={i} className="space-y-3">
                  <Bubble from="customer">{x.text}</Bubble>
                  {x.result && <Bubble from="us">{x.result.replyText}</Bubble>}
                  {x.result && <SentPhotos photos={x.result.photos} />}
                </div>
              ))}
              <Bubble from="customer">{exchange!.text}</Bubble>
              {result ? (
                <>
                  <Bubble from="us" meta={tr(`Sent after typing for ${result.typingDelaySec} s`, `اتبعت بعد ${seconds(result.typingDelaySec)}، كأن حد بيكتب`)}>{result.replyText}</Bubble>
                  <SentPhotos photos={result.photos} />
                  <Routing result={result} project={project} />
                </>
              ) : (
                <div className="flex justify-end">
                  <TypingDots
                    label={
                      exchange!.delaySec === null
                        ? tr('Typing', 'بيكتب')
                        : tr(`Typing, sends after ${exchange!.delaySec} s`, `بيكتب، هيبعت بعد ${seconds(exchange!.delaySec)}`)
                    }
                  />
                </div>
              )}
            </div>
          )}

          {result && !keeping && (
            <Button className="w-full" onClick={() => setKeeping(true)}>{tr('Save as a customer', 'احفظه كعميل')}</Button>
          )}
          {result && keeping && (
            <form onSubmit={(e) => void save(e)} className="space-y-4 border-t border-line pt-5">
              <h3 className="font-semibold">{tr('Keep this as a lead', 'احفظه كعميل')}</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tr('Name', 'الاسم')}>
                  {(a11y) => <Input {...a11y} required dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />}
                </Field>
                <Field label={tr('WhatsApp number', 'رقم واتساب')}>
                  {(a11y) => (
                    <Input {...a11y} required type="tel" dir="ltr" pattern={PHONE_PATTERN} title="مثلاً 01012345678" placeholder="01012345678" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  )}
                </Field>
              </div>
              <Button type="submit" loading={isPending('save-test-lead')} disabled={saved} className="w-full">
                {saved ? tr('Saved to leads', 'اتحفظ') : tr('Save as lead', 'احفظ')}
              </Button>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}

/** What would happen behind the scenes: who gets alerted, and why. */
function Routing({ result, project }: { result: WhatsAppSimulation; project: Project }) {
  const { tr, locale } = useOrbit();
  const alerts = result.needsHuman || result.dealReady;
  const alertPhone = result.alertPhone || (result.needsHuman ? project.escalationPhone : project.dealAlertPhone);
  const I = result.needsHuman ? CircleAlert : result.dealReady ? CircleCheck : Info;
  return (
    <div className="flex gap-2.5">
      <I className={`mt-0.5 size-4 shrink-0 ${result.needsHuman ? 'text-warn' : result.dealReady ? 'text-good' : 'text-ink-3'}`} aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">
          {result.needsHuman ? tr('Needs you', 'محتاجك ترد بنفسك') : result.dealReady ? tr('Deal closed', 'وافق يشتري') : tr('No alert, the reply was enough', 'الرد ده كفاية، مش محتاجك')}
        </p>
        {result.humanReason && <p className="text-ink-2"><bdi>{result.humanReason}</bdi></p>}
        {alerts && (
          <p className="text-ink-2">
            {alertPhone ? (
              <>{tr('In a real chat, the alert goes to', 'لو عميل بجد، هننبهك على رقم')} <span dir="ltr" className="tnum text-ink">{alertPhone}</span></>
            ) : (
              tr('No alert number is set. Add one in Channels and alerts.', 'مفيش رقم للتنبيهات. ضيفه من إعدادات المشروع.')
            )}
          </p>
        )}
        <p className="mt-1 text-sm text-ink-3">
          {tr('Answered by', 'مين رد')}: {HANDLED_BY[result.handledBy][locale]} · {MENU_CHOICE[result.menuSelection][locale]}
        </p>
      </div>
    </div>
  );
}

/** Product photos from the library that went out after the text, as WhatsApp shows them. */
function SentPhotos({ photos }: { photos?: Array<{ url: string; caption: string }> }) {
  if (!photos?.length) return null;
  return (
    <ul className="ms-auto flex max-w-[min(34rem,88%)] flex-wrap justify-end gap-2" aria-label="صور اتبعتت للعميل">
      {photos.map((photo) => (
        <li key={photo.url} className="w-36 overflow-hidden rounded-panel bg-accent-soft">
          <img src={photo.url} alt={photo.caption || 'صورة منتج'} loading="lazy" className="aspect-square w-full object-cover" />
          {photo.caption && <p dir="auto" className="px-2 py-1.5 text-sm text-ink">{photo.caption}</p>}
        </li>
      ))}
    </ul>
  );
}
