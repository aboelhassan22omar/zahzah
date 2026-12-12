import { useState, type FormEvent } from 'react';
import type { BrandStyle } from '../types/domain';
import { DraftArt } from './content/PostVisual';
import type { Platform } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { Button, Field, Input, Modal, Segmented, Textarea } from '../ui';
import { PLATFORM_NAME } from '../ui/PlatformMark';
import { Group, SharedProjectFields, toNumbers, type ProjectForm } from './projectFields';
import { TikTokConnection } from './TikTokConnection';

type Links = Record<'fbPageUrl' | 'igProfileUrl' | 'tiktokProfileUrl', string>;

const CHANNELS: { platform: Platform; url: keyof Links; id: 'fbPageId' | 'igAccountId' | 'tiktokHandle'; placeholder: string; idEn: string; idAr: string }[] = [
  { platform: 'facebook', url: 'fbPageUrl', id: 'fbPageId', placeholder: 'https://www.facebook.com/…', idEn: 'Facebook page ID', idAr: 'رقم صفحة فيسبوك (Page ID)' },
  { platform: 'instagram', url: 'igProfileUrl', id: 'igAccountId', placeholder: 'https://www.instagram.com/…', idEn: 'Instagram account ID', idAr: 'رقم حساب إنستجرام (Account ID)' },
  { platform: 'tiktok', url: 'tiktokProfileUrl', id: 'tiktokHandle', placeholder: 'https://www.tiktok.com/@…', idEn: 'TikTok handle', idAr: 'يوزر تيك توك' },
];

/** When the store was last read, in the owner's words. */
function storeHint(sync: { syncedAt: string; productCount: number; error?: string } | undefined): string {
  if (!sync) return 'مثلاً: https://al-amira.aurexis.cc';
  if (sync.error) return sync.error;
  if (!sync.syncedAt) return 'لسه بنقرا المنتجات…';
  const time = new Date(sync.syncedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });
  return `آخر تحديث ${time}: ${sync.productCount} منتج.`;
}

export default function ChannelsDialog() {
  const { project, tr, isAr, locale, run, isPending, openDialog } = useOrbit();
  const p = project!; // App only renders this with a selected project
  const [links, setLinks] = useState<Links>({ fbPageUrl: p.fbPageUrl ?? '', igProfileUrl: p.igProfileUrl ?? '', tiktokProfileUrl: p.tiktokProfileUrl ?? '' });
  const [form, setForm] = useState<ProjectForm>({
    whatsappNumber: p.whatsappNumber,
    dealAlertPhone: p.dealAlertPhone,
    escalationPhone: p.escalationPhone,
    weeklyDigestPhone: p.weeklyDigestPhone ?? '',
    publicPriceSummary: p.publicPriceSummary ?? '',
    typingDelayMinSec: String(p.typingDelayMinSec),
    typingDelayMaxSec: String(p.typingDelayMaxSec),
    dailyPostsTarget: String(p.dailyPostsTarget),
    dailyVideosTarget: String(p.dailyVideosTarget),
    fbPageId: p.fbPageId,
    igAccountId: p.igAccountId,
    tiktokHandle: p.tiktokHandle,
  });
  const [brand, setBrand] = useState({ brandColor: p.brandColor, brandAccent: p.brandAccent ?? '', brandStyle: p.brandStyle ?? ('deep' as BrandStyle) });
  const brandChanged = brand.brandColor !== p.brandColor || brand.brandAccent !== (p.brandAccent ?? '') || brand.brandStyle !== (p.brandStyle ?? 'deep');
  const [salesFacts, setSalesFacts] = useState(p.salesFacts ?? '');
  const [storeUrl, setStoreUrl] = useState(p.storeUrl ?? '');
  const set = (patch: Partial<ProjectForm>) => setForm((f) => ({ ...f, ...patch }));
  const close = () => openDialog(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const brandPatch = { brandColor: brand.brandColor, brandStyle: brand.brandStyle, ...(brand.brandAccent ? { brandAccent: brand.brandAccent } : {}) };
    const ok = await run((r) => r.updateProjectChannels(p.id, { ...form, ...links, ...toNumbers(form), ...brandPatch, salesFacts, storeUrl }), {
      key: 'channels',
      success: brandChanged ? 'اتحفظ. كل البوستات اللي لسه منزلتش هتترسم بالشكل الجديد' : tr('Saved', 'اتحفظ'),
    });
    if (ok) close();
  };
  return (
    <Modal
      title={tr('Project settings', 'إعدادات المشروع')}
      description={isAr ? p.nameAr || p.name : p.name}
      closeLabel={tr('Close', 'اقفل')}
      onClose={close}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={close}>{tr('Cancel', 'رجوع')}</Button>
          <Button type="submit" form="channels-form" variant="primary" loading={isPending('channels')}>{tr('Save', 'احفظ')}</Button>
        </>
      }
    >
      <form id="channels-form" onSubmit={(e) => void save(e)} className="space-y-6">
        <Group title="هوية المشروع" hint="كل بوست وكل فيديو هيطلع بالشكل ده، عشان الناس تعرفك من أول نظرة.">
          <div className="grid gap-5 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <Field label="اللون الأساسي">
                  {(a) => (
                    <span className="flex items-center gap-2">
                      <input {...a} type="color" value={brand.brandColor} onChange={(e) => setBrand({ ...brand, brandColor: e.target.value })} className="h-11 w-14 cursor-pointer rounded-control border border-line-strong bg-raised p-1" />
                      <span className="text-ink-2" dir="ltr">{brand.brandColor}</span>
                    </span>
                  )}
                </Field>
                <Field label="اللون التاني" hint="للخط اللي تحت العنوان">
                  {(a) => (
                    <span className="flex items-center gap-2">
                      <input {...a} type="color" value={brand.brandAccent || '#facc15'} onChange={(e) => setBrand({ ...brand, brandAccent: e.target.value })} className="h-11 w-14 cursor-pointer rounded-control border border-line-strong bg-raised p-1" />
                      <span className="text-ink-2" dir="ltr">{brand.brandAccent || 'تلقائي'}</span>
                    </span>
                  )}
                </Field>
              </div>
              <div>
                <p className="mb-1.5 font-medium text-ink-2">الخلفية</p>
                <Segmented<BrandStyle>
                  label="الخلفية"
                  value={brand.brandStyle}
                  onChange={(brandStyle) => setBrand({ ...brand, brandStyle })}
                  options={[
                    { value: 'deep', label: 'غامقة' },
                    { value: 'flood', label: 'بلونك' },
                    { value: 'paper', label: 'فاتحة' },
                  ]}
                />
              </div>
            </div>
            <div className="@container relative aspect-[4/5] w-full max-w-[11rem] overflow-hidden rounded-[14px] justify-self-center" aria-label="شكل البوست">
              <DraftArt
                headline="ده شكل بوستاتك"
                cta="كلمنا على واتساب"
                isVideo={false}
                project={brand}
                brandName={p.nameAr || p.name}
              />
            </div>
          </div>
        </Group>
        <Group title="البوت يعرف إيه عن المنتج" hint="اللي بيرد على العملاء ذكاء اصطناعي بيفكر من الكلام ده ومن ملف المخ (brain/اسم-المشروع.md)، ومش بيألف حاجة. اكتب كل معلومة في سطر.">
          <Field label="معلومات المنتج" className="sm:col-span-2" hint="مثلاً: مناسب للكافيه الصغير بفرع واحد. التشغيل بياخد 5 دقايق. شغال مع أي كاشير.">
            {(a) => <Textarea {...a} dir="auto" rows={6} maxLength={6000} value={salesFacts} onChange={(e) => setSalesFacts(e.target.value)} />}
          </Field>
        </Group>
        <Group title="المتجر" hint="البوت بيقرا منه المنتجات والأسعار والألوان ومصاريف الشحن كل نص ساعة، وبيبعت للعميلة لينك القطعة بالظبط. مفيش لينك تاني بيتبعت غير لينكات المتجر ده.">
          <Field label="لينك المتجر" className="sm:col-span-2" hint={storeHint(p.storeSync)}>
            {(a) => (
              <span className="flex flex-wrap items-center gap-2">
                <Input {...a} type="url" dir="ltr" className="min-w-0 flex-1" placeholder="https://…" value={storeUrl} onChange={(e) => setStoreUrl(e.target.value)} />
                {p.storeUrl && (
                  <Button
                    type="button"
                    loading={isPending('store-sync')}
                    onClick={() => void run((r) => r.syncStore(p.id), { key: 'store-sync', success: 'المنتجات اتحدّثت' })}
                  >
                    حدّث المنتجات
                  </Button>
                )}
              </span>
            )}
          </Field>
        </Group>
        <Group title={tr('Pages', 'صفحاتك')} hint={tr('The link is for you. The ID is what publishing and metrics use.', 'الرقم (ID) هو اللي بنقدر ننشر بيه. هتلاقيه في إعدادات الصفحة.')}>
          {CHANNELS.map((c) => (
            <div key={c.platform} className="contents">
              <Field label={tr(`${PLATFORM_NAME[c.platform].en} link`, `لينك ${PLATFORM_NAME[c.platform][locale]}`)}>
                {(a) => <Input {...a} type="url" dir="ltr" placeholder={c.placeholder} value={links[c.url]} onChange={(e) => setLinks({ ...links, [c.url]: e.target.value })} />}
              </Field>
              <Field label={tr(c.idEn, c.idAr)}>{(a) => <Input {...a} dir="ltr" value={form[c.id]} onChange={(e) => set({ [c.id]: e.target.value })} />}</Field>
            </div>
          ))}
          <TikTokConnection />
        </Group>
        <SharedProjectFields form={form} set={set} />
      </form>
    </Modal>
  );
}
