import { useOrbit } from '../../app/OrbitContext';
import { Field, Panel, Textarea } from '../../ui';
import { fmtNumber } from '../../lib/format';
import { Answer, SaveRow, useDraft, type BrandPageProps } from './shared';

const MAX = 2000;

export function VoicePage({ brand }: BrandPageProps) {
  const { tr, locale, run, isPending } = useOrbit();
  const rules = useDraft(`voice:${brand.id}`, brand.brandVoiceRules ?? '');
  const save = async () => {
    const next = rules.value.trim();
    const ok = await run((r) => r.updateProjectChannels(brand.id, { brandVoiceRules: next }), { key: 'brand-voice', success: tr('Saved. New posts and replies follow it.', 'اتحفظ. البوستات والردود الجديدة هتمشي عليه.') });
    if (ok) rules.reset();
  };
  return (
    <>
      <Answer>{tr('Write it once here. Posts, WhatsApp and comment replies all follow it.', 'اكتبها هنا مرة واحدة، والبوستات والردود كلها هتمشي عليها.')}</Answer>
      <Panel>
        <div className="space-y-4">
          <Field
            label={tr('Talk to customers like this', 'كلّم العملاء كده')}
            hint={
              <>
                {tr('How to talk, words to avoid, and when to call you.', 'طريقة الكلام، والكلام الممنوع، وإمتى يناديك.')}
                {rules.value.length > MAX * 0.8 && <span className="ms-2 tnum" dir="ltr">{fmtNumber(rules.value.length, locale)} / {fmtNumber(MAX, locale)}</span>}
              </>
            }
          >
            {(a) => (
              <Textarea
                {...a}
                dir="auto"
                rows={8}
                maxLength={MAX}
                className="text-base leading-relaxed"
                placeholder={tr('Example: friendly and short. Always say the price. If someone has more than 3 branches, call me.', 'مثال: كلام ودود وقصير. قول السعر دايماً. لو حد عنده أكتر من 3 فروع، ناديني.')}
                value={rules.value}
                onChange={(e) => rules.set(e.target.value)}
              />
            )}
          </Field>
          <SaveRow primary label={tr('Save', 'احفظ')} dirty={rules.dirty} saving={isPending('brand-voice')} onDiscard={rules.reset} onSave={() => void save()} />
        </div>
      </Panel>
    </>
  );
}
