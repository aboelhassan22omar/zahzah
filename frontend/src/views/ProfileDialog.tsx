import { useState, type FormEvent } from 'react';
import { useOrbit } from '../app/OrbitContext';
import { Button, Field, Input, Modal } from '../ui';

export default function ProfileDialog() {
  const { state, tr, mode, run, isPending, openDialog } = useOrbit();
  const [form, setForm] = useState({
    fullName: state.owner.fullName,
    email: state.owner.email,
    phone: state.owner.phone,
  });
  const [confirmReset, setConfirmReset] = useState(false);
  const close = () => openDialog(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await run((r) => r.updateOwnerProfile(form), { key: 'profile', success: tr('Profile saved', 'اتحفظ') })) close();
  };
  return (
    <Modal
      title={tr('My account', 'حسابي')}
      closeLabel={tr('Close', 'اقفل')}
      onClose={close}
      width="max-w-md"
      footer={
        <>
          <Button onClick={close}>{tr('Cancel', 'رجوع')}</Button>
          <Button type="submit" form="profile-form" variant="primary" loading={isPending('profile')}>{tr('Save', 'احفظ')}</Button>
        </>
      }
    >
      <form id="profile-form" onSubmit={(e) => void save(e)} className="space-y-4">
        <Field label={tr('Name', 'الاسم')}>{(a) => <Input {...a} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />}</Field>
        <Field label={tr('Email', 'الإيميل')} >
          {(a) => <Input {...a} type="email" dir="ltr" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}
        </Field>
        <Field label={tr('Phone', 'الموبايل')}>{(a) => <Input {...a} type="tel" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />}</Field>
        {mode === 'api' && <p className="text-sm text-ink-3">{tr('To change the password, edit OWNER_PASSWORD in the .env file and restart.', 'عايز تغيّر الباسورد؟ غيّر OWNER_PASSWORD في ملف ‎.env وشغّل النظام من جديد.')}</p>}
      </form>
      {mode === 'local' && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="font-medium">{tr('Demo data', 'البيانات التجريبية')}</p>
          <p className="mt-0.5 text-ink-3">{tr('Puts every project, post and lead in this browser back to the start.', 'بيرجّع كل حاجة على الجهاز ده لأول ما بدأت.')}</p>
          <Button
            variant="danger"
            size="sm"
            className="mt-3"
            onClick={() => {
              if (!confirmReset) return setConfirmReset(true);
              void run((r) => r.resetDemoData(), { success: tr('Demo data reset', 'رجعت البيانات التجريبية') }).then(close);
            }}
          >
            {confirmReset ? tr('Yes, reset everything', 'أيوه، امسح وارجع للبداية') : tr('Reset demo data', 'ابدأ من الأول')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
