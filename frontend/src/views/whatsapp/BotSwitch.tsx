import { useEffect, useState } from 'react';
import { Bot, Check, Copy, X } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { apiRequest, getErrorMessage } from '../../data/apiClient';
import { Badge, Button, Modal, Panel, Segmented } from '../../ui';

type Mode = 'off' | 'draft' | 'live';
type Channel = 'whatsapp' | 'messenger' | 'instagram' | 'tiktok';
interface ChannelSwitch { channel: Channel; mode: Mode; supported: boolean; updatedAt: string | null }
interface BotDraft {
  id: string;
  channel: Channel;
  incoming: string;
  replyText: string;
  category: string;
  needsHuman: boolean;
  humanReason: string | null;
  status: 'waiting' | 'used' | 'dismissed';
  createdAt: string;
}
interface BotState { switches: ChannelSwitch[]; drafts: BotDraft[] }

const CHANNEL: Record<Channel, string> = { whatsapp: 'واتساب', messenger: 'ماسنجر', instagram: 'إنستجرام', tiktok: 'تيك توك' };
const MODES: { value: Mode; label: string }[] = [
  { value: 'off', label: 'مقفول' },
  { value: 'draft', label: 'يحضّر بس' },
  { value: 'live', label: 'يرد لوحده' },
];
const FIRST = 5;

/**
 * The bot's switch per channel (backend: claude/replyMode.ts). "يحضّر بس" (draft, the default) prepares the
 * reply and sends nothing; the owner copies it or answers himself. Live asks once before it starts.
 */
export function BotSwitch() {
  const { project } = useOrbit();
  const [state, setState] = useState<BotState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Channel | null>(null);
  const [all, setAll] = useState(false);
  const id = project?.id;

  useEffect(() => {
    if (!id) return;
    let stale = false;
    apiRequest<BotState>('GET', `/api/projects/${encodeURIComponent(id)}/bot`).then(
      (s) => !stale && setState(s),
      (e) => !stale && setError(getErrorMessage(e, 'ar'))
    );
    return () => {
      stale = true;
    };
  }, [id]);

  // The sample-data mode has no server behind it.
  if (!id || import.meta.env.VITE_DEMO_MODE === 'true') return null;

  const change = async (channel: Channel, mode: Mode, confirmed = false) => {
    if (mode === 'live' && !confirmed) {
      setConfirm(channel);
      return;
    }
    setBusy(channel);
    setError('');
    try {
      const r = await apiRequest<{ switches: ChannelSwitch[] }>('POST', `/api/projects/${encodeURIComponent(id)}/bot/switch`, { channel, mode, confirm: confirmed });
      setState((s) => (s ? { ...s, switches: r.switches } : s));
    } catch (e) {
      setError(getErrorMessage(e, 'ar'));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  const mark = async (draft: BotDraft, status: 'used' | 'dismissed') => {
    setBusy(draft.id);
    try {
      const r = await apiRequest<{ drafts: BotDraft[] }>('POST', `/api/projects/${encodeURIComponent(id)}/bot/drafts/${draft.id}`, { status });
      setState((s) => (s ? { ...s, drafts: r.drafts } : s));
    } catch (e) {
      setError(getErrorMessage(e, 'ar'));
    } finally {
      setBusy(null);
    }
  };

  const waiting = (state?.drafts ?? []).filter((d) => d.status === 'waiting');
  const shown = all ? waiting : waiting.slice(0, FIRST);

  return (
    <Panel
      flush
      className="mb-6"
      title={
        <span className="flex items-center gap-2">
          <Bot className="size-5" aria-hidden />
          البوت
        </span>
      }
      description="«يحضّر بس» يكتب الرد ويستناك، ومبيبعتش حاجة للعميلة. لما تطمن للردود، حوّل القناة لـ«يرد لوحده». الشكاوي والفلوس والطلبات القديمة بتجيلك إنت دايماً."
    >
      {error && <p className="px-5 pt-4 text-sm text-bad">{error}</p>}
      <ul className="divide-y divide-line">
        {(state?.switches ?? []).map((s) => (
          <li key={s.channel} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span className="font-medium">
              {CHANNEL[s.channel]}
              {!s.supported && <span className="ms-2 text-sm text-ink-3">تيك توك مش بيسمح بالرد على الرسايل من بره التطبيق</span>}
            </span>
            {s.supported ? (
              <Segmented label={`البوت على ${CHANNEL[s.channel]}`} options={MODES} value={s.mode} onChange={(m) => busy !== s.channel && void change(s.channel, m)} />
            ) : (
              <Badge>مقفول</Badge>
            )}
          </li>
        ))}
      </ul>

      {waiting.length > 0 && (
        <div className="border-t border-line">
          <p className="px-5 pt-4 font-semibold">ردود جاهزة مستنياك ({waiting.length})</p>
          <ul className="divide-y divide-line">
            {shown.map((d) => (
              <li key={d.id} className="space-y-2 px-5 py-4">
                <p className="text-sm text-ink-3">
                  {CHANNEL[d.channel] ?? d.channel} ·{' '}
                  {new Date(d.createdAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  {d.needsHuman && d.humanReason && <span className="text-warn"> · {d.humanReason}</span>}
                </p>
                <p className="text-ink-2">«{d.incoming}»</p>
                <p className="rounded-xl bg-raised px-4 py-3 whitespace-pre-line">{d.replyText}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    icon={Copy}
                    disabled={busy === d.id}
                    onClick={() => {
                      void navigator.clipboard?.writeText(d.replyText);
                      void mark(d, 'used');
                    }}
                  >
                    انسخ الرد
                  </Button>
                  <Button size="sm" variant="ghost" icon={X} disabled={busy === d.id} onClick={() => void mark(d, 'dismissed')}>
                    مش محتاجه
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {waiting.length > shown.length && (
            <div className="border-t border-line p-4">
              <Button className="w-full" onClick={() => setAll(true)}>وريني الباقي ({waiting.length - shown.length})</Button>
            </div>
          )}
        </div>
      )}

      {confirm && (
        <Modal
          title={`البوت يرد لوحده على ${CHANNEL[confirm]}؟`}
          description="من اللحظة دي هيرد على العملاء من غير ما يستناك: الأسعار والألوان والشحن والصور الحقيقية من الكتالوج بس. الشكاوي والفلوس والإلغاء والبيانات الخاصة هتفضل تجيلك إنت. تقدر ترجعه «يحضّر بس» في أي وقت."
          onClose={() => setConfirm(null)}
          closeLabel="اقفل"
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>لأ، خليه يحضّر بس</Button>
              <Button variant="primary" icon={Check} loading={busy === confirm} onClick={() => void change(confirm, 'live', true)}>أيوه، يرد لوحده</Button>
            </>
          }
        >
          <p className="text-ink-2">جرّب الأول من زرار «جرّب الرد التلقائي» فوق لو لسه مش متأكد.</p>
        </Modal>
      )}
    </Panel>
  );
}
