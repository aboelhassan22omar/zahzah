import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { useOrbit } from '../app/OrbitContext';
import { apiRequest, getErrorMessage } from '../data/apiClient';
import { Badge, Button } from '../ui';

/** GET /api/integrations/tiktok (backend/src/integrations/tiktok.ts). */
interface TikTokStatus {
  connected: boolean;
  username: string | null;
  reconnectBy: string | null;
  canConnect: boolean;
  source: 'stored' | 'env' | 'none';
}

const DAY_MS = 86_400_000;
const dayMonth = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(new Date(iso));

/**
 * One TikTok account serves every project, and its access expires. This row says whether posting
 * works and starts the connection on TikTok's own page. Only shown against the real server.
 */
export function TikTokConnection() {
  const { mode, toast, locale } = useOrbit();
  const [status, setStatus] = useState<TikTokStatus | null>(null);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (mode !== 'api') return;
    let stale = false;
    apiRequest<TikTokStatus>('GET', '/api/integrations/tiktok').then((s) => !stale && setStatus(s), () => undefined);
    return () => {
      stale = true;
    };
  }, [mode]);

  if (mode !== 'api' || !status) return null;

  const connect = async () => {
    setOpening(true);
    try {
      const { url } = await apiRequest<{ url: string }>('POST', '/api/integrations/tiktok/connect', {});
      window.location.assign(url);
    } catch (e) {
      toast(getErrorMessage(e, locale), 'bad');
      setOpening(false);
    }
  };

  const endsSoon = status.reconnectBy && Date.parse(status.reconnectBy) - Date.now() < 30 * DAY_MS;
  const [tone, label, line] = !status.connected
    ? (['bad', 'مش متوصل', 'بوستات تيك توك مش هتنزل لحد ما تربطه.'] as const)
    : status.source === 'env'
      ? (['warn', 'متوصل مؤقتاً', 'الربط ده بيخلص بعد يوم. اربطه من هنا عشان يفضل شغال.'] as const)
      : endsSoon
        ? (['warn', 'متوصل', `اربطه تاني قبل ${dayMonth(status.reconnectBy!)}.`] as const)
        : (['good', 'متوصل', 'بيتجدد لوحده، مش محتاج تعمل حاجة.'] as const);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-control border border-line p-4 sm:col-span-2">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          حساب تيك توك
          <Badge tone={tone}>{label}</Badge>
          {status.username && <bdi dir="ltr" className="text-ink-2">@{status.username}</bdi>}
        </p>
        <p className="mt-1 text-ink-3">{line}</p>
      </div>
      {tone !== 'good' && (
        <Button size="sm" icon={Link2} loading={opening} onClick={() => void connect()}>
          {status.connected ? 'اربطه تاني' : 'اربط تيك توك'}
        </Button>
      )}
    </div>
  );
}
