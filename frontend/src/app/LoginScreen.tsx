import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { getErrorMessage } from '../data/repository';
import { Button, Field, IconButton, Input } from '../ui';
import { Logo, Mark } from '../ui/Logo';
import { useOrbit } from './OrbitContext';

export function LoginScreen() {
  const { locale, tr, mode, run, repo, toast } = useOrbit();
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const res = await repo.login(password);
      if (res.ok) await run(() => Promise.resolve(res.state));
      else setError(res.message ?? tr('Wrong password. Try again.', 'الباسورد غلط. جرّب تاني.'));
    } catch (err) {
      toast(getErrorMessage(err, locale), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main className="flex flex-col px-6 py-7 sm:px-12">
        <Logo />
        <div className="m-auto w-full max-w-sm py-12">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-sm font-medium text-accent-ink">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            {tr('Your marketing, running', 'التسويق بتاعك شغال')}
          </p>
          <h1 className="text-[2rem] font-bold leading-tight">{tr('Welcome back', 'أهلاً بيك')}</h1>
          <p className="mt-2 text-base text-ink-2">{tr('Type your password to come in.', 'اكتب الباسورد وادخل على طول.')}</p>
          <form onSubmit={(e) => void submit(e)} className="mt-8 space-y-5">
            {/* Lets password managers save the login */}
            <input type="text" name="username" autoComplete="username" value="zahzah" readOnly hidden />
            <Field label={tr('Password', 'الباسورد')} error={error}>
              {(a) => (
                <div className="relative" dir="ltr">
                  <Input {...a} type={shown ? 'text' : 'password'} autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="h-13 pe-12 text-lg" />
                  <IconButton icon={shown ? EyeOff : Eye} label={shown ? tr('Hide password', 'اخفي الباسورد') : tr('Show password', 'وريني الباسورد')} onClick={() => setShown(!shown)} className="absolute! end-1.5 top-1.5" />
                </div>
              )}
            </Field>
            <Button type="submit" variant="primary" loading={busy} className="h-13 w-full text-base">
              {tr('Come in', 'ادخل')}
            </Button>
          </form>
          {mode === 'local' && (
            <Button variant="ghost" className="mt-3 w-full" onClick={() => void run((r) => r.loginDemo())}>
              {tr('Try it without a password', 'جرّب من غير باسورد')}
            </Button>
          )}
        </div>
      </main>
      <div className="relative m-3 hidden overflow-hidden rounded-[32px] bg-accent text-white lg:flex lg:flex-col lg:justify-end lg:p-12" aria-hidden="true">
        {/* The bloom as a faint texture */}
        <Mark bare className="absolute -end-40 -top-40 size-[44rem] opacity-[0.09]" />
        <Mark bare className="absolute -bottom-24 end-24 size-[16rem] opacity-[0.06]" />
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_100%_100%,rgb(30_14_110/0.5),transparent_60%)]" />
        <div className="relative max-w-md">
          <Mark bare className="mb-8 size-14" />
          <p className="font-display text-[2.25rem] font-bold leading-tight">الدنيا بتزهزه،<br />وإنت مرتاح.</p>
          <ul className="mt-6 space-y-2.5 text-lg text-white/85">
            <li>بوستات 7 أيام جاهزة قدامك</li>
            <li>واتساب بيرد على العملاء 24 ساعة</li>
            <li>إعلاناتك متابعة كل يوم</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
