import { useState, type FormEvent } from 'react';
import { useOrbit } from '../app/OrbitContext';
import { Button, Field, Input, Modal } from '../ui';
import { Group, SharedProjectFields, toNumbers, type ProjectForm } from './projectFields';

export default function AddProjectDialog() {
  const { state, tr, run, isPending, openDialog } = useOrbit();
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [industry, setIndustry] = useState('');
  const [brandColor, setBrandColor] = useState('#3767ee');
  const [form, setForm] = useState<ProjectForm>({
    whatsappNumber: '',
    dealAlertPhone: state.owner.phone,
    escalationPhone: state.owner.phone,
    weeklyDigestPhone: state.owner.phone,
    publicPriceSummary: '',
    typingDelayMinSec: '4',
    typingDelayMaxSec: '11',
    dailyPostsTarget: '2',
    dailyVideosTarget: '1',
    fbPageId: '',
    igAccountId: '',
    tiktokHandle: '',
  });
  const set = (patch: Partial<ProjectForm>) => setForm((f) => ({ ...f, ...patch }));
  const close = () => openDialog(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run((r) => r.addProject({ ...form, ...toNumbers(form), name: name.trim(), nameAr: nameAr.trim(), industry: industry.trim(), brandColor }), {
      key: 'add-project',
      success: tr(`${name.trim()} is ready`, `${nameAr.trim() || name.trim()} جاهز`),
    });
    if (ok) close();
  };
  return (
    <Modal
      title={tr('Add a project', 'مشروع جديد')}
      description={tr('A brand with its own posts, leads and alerts.', 'كل مشروع ليه بوستاته وعملاؤه لوحده.')}
      closeLabel={tr('Close', 'اقفل')}
      onClose={close}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={close}>{tr('Cancel', 'رجوع')}</Button>
          <Button type="submit" form="add-project-form" variant="primary" loading={isPending('add-project')}>{tr('Add project', 'ضيفه')}</Button>
        </>
      }
    >
      <form id="add-project-form" onSubmit={(e) => void save(e)} className="space-y-6">
        <Group title={tr('Brand', 'المشروع')}>
          <Field label={tr('Name', 'الاسم')}>{(a) => <Input {...a} required dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={tr('Arabic name', 'الاسم بالعربي')}>{(a) => <Input {...a} dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />}</Field>
          <Field label={tr('What it sells', 'بيبيع إيه')} hint={tr('Used when writing posts', 'بنكتب البوستات على أساسه')}>
            {(a) => <Input {...a} required dir="auto" placeholder={tr('Gelato shop in Zamalek', 'محل جيلاتو في الزمالك')} value={industry} onChange={(e) => setIndustry(e.target.value)} />}
          </Field>
          <Field label={tr('Brand colour', 'لونه')}>
            {(a) => (
              <span className="flex items-center gap-2">
                <input {...a} type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="h-9.5 w-14 cursor-pointer rounded-control border border-line-strong bg-canvas p-1" />
                <span className="text-ink-2" dir="ltr">{brandColor}</span>
              </span>
            )}
          </Field>
        </Group>
        <SharedProjectFields form={form} set={set} />
      </form>
      <p className="mt-5 text-ink-3">{tr('Link Facebook, Instagram and TikTok afterwards from Project settings.', 'بعدها اربط صفحاتك من «إعدادات المشروع».')}</p>
    </Modal>
  );
}
