import { useState } from 'react';
import { ExternalLink, MessageCircle } from 'lucide-react';
import type { StoreOrder } from '../../types/domain';
import { useOrbit } from '../../app/OrbitContext';
import { Button, Panel } from '../../ui';
import { waLink } from '../../lib/format';

const FIRST = 5;
const egp = (n: number) => `${n.toLocaleString('en-US')} جنيه`;

/** Orders placed on the project's online store (POST /api/integrations/store/orders), newest first. */
export function StoreOrders({ orders }: { orders: StoreOrder[] }) {
  const { projectName, project } = useOrbit();
  const [all, setAll] = useState(false);
  if (!orders.length) return null;
  const sorted = [...orders].sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt));
  const shown = all ? sorted : sorted.slice(0, FIRST);
  return (
    <Panel flush className="mt-6" title={`طلبات الموقع (${orders.length})`} description="كل طلب جديد من المتجر بيوصلك كمان رسالة على واتساب.">
      <ul className="divide-y divide-line">
        {shown.map((o) => (
          <li key={o.id} className="space-y-2 px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">
                <span dir="ltr" className="tnum">#{o.orderNumber}</span> · {o.customerName}
                {!project && <span className="text-ink-3"> · {projectName(o.projectId)}</span>}
              </span>
              <span className="font-semibold tnum">{egp(o.totalEgp)}</span>
            </div>
            <ul className="text-ink-2">
              {o.items.map((i, n) => (
                <li key={n}>
                  {i.quantity} × {i.name}
                  {[i.color, i.size].filter(Boolean).length > 0 && ` (${[i.color, i.size].filter(Boolean).join('، ')})`}
                </li>
              ))}
            </ul>
            <p className="text-sm text-ink-3">
              {[o.governorate, o.city].filter(Boolean).join('، ')}
              {o.shippingEgp > 0 ? ` · شحن ${egp(o.shippingEgp)}` : ' · شحن مجاني'}
              {o.paymentMethod && ` · ${o.paymentMethod}`}
              {' · '}
              {new Date(o.placedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </p>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={waLink(o.customerPhone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
                <MessageCircle className="size-4" aria-hidden />
                كلمها على واتساب
              </a>
              {o.adminUrl && (
                <a href={o.adminUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
                  <ExternalLink className="size-4" aria-hidden />
                  افتح الطلب في المتجر
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      {sorted.length > shown.length && (
        <div className="border-t border-line p-4">
          <Button className="w-full" onClick={() => setAll(true)}>وريني الباقي ({sorted.length - shown.length})</Button>
        </div>
      )}
    </Panel>
  );
}
