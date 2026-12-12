import type { ReactNode } from 'react';
import { useOrbit } from '../app/OrbitContext';
import { Field, Input, Textarea } from '../ui';

/** Everything the Add project and Channels dialogs share. Strings so inputs can be empty while typing. */
export interface ProjectForm {
  whatsappNumber: string;
  dealAlertPhone: string;
  escalationPhone: string;
  weeklyDigestPhone: string;
  publicPriceSummary: string;
  typingDelayMinSec: string;
  typingDelayMaxSec: string;
  dailyPostsTarget: string;
  dailyVideosTarget: string;
  fbPageId: string;
  igAccountId: string;
  tiktokHandle: string;
}

/** 01012345678, +20 10…, 0020…, with spaces or Arabic digits: the server stores it as +2010… (lib/phone.ts). */
export const PHONE_PATTERN = '[+0-9٠-٩ \\-]{8,22}';

const clamp = (v: string, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return v.trim() === '' || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};

export function toNumbers(f: ProjectForm) {
  const typingDelayMinSec = clamp(f.typingDelayMinSec, 1, 30, 4);
  const dailyPostsTarget = clamp(f.dailyPostsTarget, 0, 5, 2);
  const dailyVideosTarget = clamp(f.dailyVideosTarget, 0, 3, 1);
  return {
    typingDelayMinSec,
    typingDelayMaxSec: Math.max(typingDelayMinSec, clamp(f.typingDelayMaxSec, 1, 45, 11)),
    dailyPostsTarget,
    dailyVideosTarget,
    postingCadencePerDay: (dailyPostsTarget + dailyVideosTarget >= 3 ? 3 : 2) as 2 | 3,
  };
}

export function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <legend className="float-start mb-4 w-full">
        <span className="block font-semibold">{title}</span>
        {hint && <span className="mt-0.5 block text-ink-3">{hint}</span>}
      </legend>
      <div className="clear-both grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function SharedProjectFields({ form, set }: { form: ProjectForm; set: (patch: Partial<ProjectForm>) => void }) {
  const { tr } = useOrbit();
  const phone = (key: 'whatsappNumber' | 'dealAlertPhone' | 'escalationPhone' | 'weeklyDigestPhone', label: string, hint: string, required = false) => (
    <Field label={label} hint={hint}>
      {(a) => <Input {...a} type="tel" dir="ltr" placeholder="01012345678" title="مثلاً 01012345678" pattern={PHONE_PATTERN} required={required} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />}
    </Field>
  );
  const number = (key: 'typingDelayMinSec' | 'typingDelayMaxSec' | 'dailyPostsTarget' | 'dailyVideosTarget', label: string, min: number, max: number) => (
    <Field label={label}>{(a) => <Input {...a} type="number" inputMode="numeric" min={min} max={max} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />}</Field>
  );
  return (
    <>
      <Group title={tr('WhatsApp and alerts', 'أرقام التليفون')} hint={tr('Each project alerts its own numbers.', 'مين يوصله إيه على واتساب.')}>
        {phone('whatsappNumber', tr('Business number', 'رقم المحل'), tr('Customers message this one', 'اللي العملاء بيكلموك عليه'), true)}
        {phone('escalationPhone', tr('When a customer needs a person', 'لو عميل عايز يكلم حد'), tr('Alerted right away', 'هنبعتله رسالة على طول'))}
        {phone('dealAlertPhone', tr('When a deal is confirmed', 'لو عميل وافق يشتري'), tr('Alerted right away', 'هنبعتله رسالة على طول'))}
        {phone('weeklyDigestPhone', tr('Friday report', 'تقرير الجمعة'), tr('Fridays at 9 PM', 'كل جمعة الساعة 9 بالليل'))}
      </Group>
      <Group title={tr('Public price', 'أسعارك')} hint={tr('The only place prices come from. Used in comment replies, WhatsApp and posts.', 'اكتبها هنا مرة واحدة، وكل الردود والبوستات هتاخد منها.')}>
        <Field className="sm:col-span-2" label={tr('Price and what’s included, in EGP', 'بكام وبياخد إيه؟')} hint={tr('Law 181/2018: price questions in comments must be answered publicly.', 'القانون بيقول لازم ترد على سؤال السعر في الكومنتات قدام الناس (قانون 181 لسنة 2018).')}>
          {(a) => <Textarea {...a} dir="auto" rows={3} value={form.publicPriceSummary} onChange={(e) => set({ publicPriceSummary: e.target.value })} />}
        </Field>
      </Group>
      <Group title={tr('Pace', 'السرعة والكمية')} hint={tr('Replies wait a natural amount of time, longer for longer messages.', 'بنستنى ثواني قبل الرد عشان يبان طبيعي.')}>
        {number('typingDelayMinSec', tr('Shortest reply wait (seconds)', 'أقل وقت قبل الرد (ثانية)'), 1, 30)}
        {number('typingDelayMaxSec', tr('Longest reply wait (seconds)', 'أكتر وقت قبل الرد (ثانية)'), 1, 45)}
        {number('dailyPostsTarget', tr('Image posts per day', 'كام صورة في اليوم'), 0, 5)}
        {number('dailyVideosTarget', tr('Reels per day', 'كام فيديو في اليوم'), 0, 3)}
      </Group>
    </>
  );
}
