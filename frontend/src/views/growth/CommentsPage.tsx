import { useState, type FormEvent } from 'react';
import { CircleAlert, CircleCheck, Scale } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { getErrorMessage, type CommentSimulation } from '../../data/repository';
import { Button, Field, Panel, Segmented, Textarea, TypingDots } from '../../ui';
import { cx } from '../../lib/format';
import { Answer, More, Note, richText, SaveRow, useDraft, type BrandPageProps } from './shared';

const SAMPLES = ['السعر كام يا فندم؟', 'عندي 4 فروع، في خصم؟', 'بكام ده؟', 'شكله حلو أوي'];
type CommentPlatform = 'facebook' | 'instagram';

export function CommentsPage({ brand }: BrandPageProps) {
  const { tr, run, isPending } = useOrbit();
  const saved = brand.publicPriceSummary?.trim() ?? '';
  const price = useDraft(`price:${brand.id}`, brand.publicPriceSummary ?? '');

  const savePrice = async () => {
    const next = price.value.trim();
    const ok = await run((r) => r.updateProjectChannels(brand.id, { publicPriceSummary: next }), {
      key: 'price',
      success: next ? tr('Saved. Replies use this price.', 'اتحفظ. الردود هتقول السعر ده.') : tr('Saved without prices', 'اتحفظ من غير أسعار'),
    });
    if (ok) price.reset();
  };

  const form = (
    <Panel>
      <div className="space-y-4">
        <Field label={tr('Your prices, as customers should read them', 'أسعارك زي ما العميل هيقراها')} hint={tr('Comments and private messages only use what is written here.', 'الردود بتاخد السعر من هنا بس.')}>
          {(a) => (
            <Textarea
              {...a}
              dir="auto"
              rows={4}
              maxLength={600}
              className="text-base leading-relaxed"
              placeholder={tr('Example: the basic plan is EGP 1,200 a month, setup included', 'مثال: الباقة الأساسية 1,200 ج.م في الشهر بالتركيب')}
              value={price.value}
              onChange={(e) => price.set(e.target.value)}
            />
          )}
        </Field>
        {saved && !price.value.trim() && (
          <Note icon={CircleAlert} tone="warn">{tr('Without a price, replies can’t say it in public, and the law asks for that.', 'من غير سعر، الردود مش هتقوله قدام الناس، والقانون بيطلب كده.')}</Note>
        )}
        <SaveRow primary={!saved} label={tr('Save prices', 'احفظ الأسعار')} dirty={price.dirty} saving={isPending('price')} onDiscard={price.reset} onSave={() => void savePrice()} />
        <div className="border-t border-line pt-4 text-sm">
          <Note icon={Scale}>
            {tr(
              'Law 181 of 2018: the price in pounds must be said in public. “We sent you a message” is not enough.',
              'قانون 181 لسنة 2018: لازم تقول السعر بالجنيه قدام الناس. «بعتنالك على الخاص» لوحدها مش كفاية.',
            )}
          </Note>
        </div>
      </div>
    </Panel>
  );

  return (
    <>
      <Answer>
        {saved
          ? tr('You don’t have to. Whoever asks about the price gets it in public, plus a private message.', 'مش محتاج ترد. اللي يسأل عن السعر بيترد عليه قدام الناس بالسعر، وبتوصله رسالة خاصة.')
          : tr('Write your prices once, and price questions are answered for you.', 'اكتب أسعارك مرة واحدة، واللي يسأل عن السعر هيترد عليه لوحده.')}
      </Answer>
      {!saved && form}
      <Tester brand={brand} saved={saved} />
      {saved && <More label={tr('Change the prices', 'غيّر الأسعار')} open={price.dirty}>{form}</More>}
    </>
  );
}

function Tester({ brand, saved }: BrandPageProps & { saved: string }) {
  const { tr, locale, repo, toast } = useOrbit();
  const comment = useDraft(`comment:${brand.id}`, SAMPLES[0]);
  const [platform, setPlatform] = useState<CommentPlatform>('facebook');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ asked: string; price: string; platform: CommentPlatform; reply: CommentSimulation } | null>(null);
  const asked = comment.value.trim();
  // A reply to an older question or price is not an answer to what is on screen now.
  const shown = result && result.asked === asked && result.platform === platform && result.price === saved ? result : null;

  const test = async (e: FormEvent) => {
    e.preventDefault();
    if (!asked || busy) return;
    setBusy(true);
    try {
      setResult({ asked, platform, price: saved, reply: await repo.simulateCommentReply({ project: brand, commentText: asked, platform }) });
    } catch (err) {
      toast(getErrorMessage(err, locale), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={tr('Try it', 'جرّبه بنفسك')} description={tr('Just a test, nothing is posted.', 'تجربة بس، مفيش حاجة هتنزل.')}>
      <form onSubmit={(e) => void test(e)} className="space-y-4">
        <Field label={tr('If a customer writes', 'لو عميل كتبلك')}>
          {(a) => <Textarea {...a} dir="auto" rows={2} maxLength={500} className="min-h-16! text-base" value={comment.value} onChange={(e) => comment.set(e.target.value)} />}
        </Field>
        <Button type="submit" variant={saved ? 'primary' : 'secondary'} loading={busy} disabled={!asked}>{tr('Show me the reply', 'وريني الرد')}</Button>
      </form>

      <div aria-live="polite" className={cx((busy || shown) && 'mt-5 border-t border-line pt-5')}>
        {busy ? (
          <TypingDots label={tr('Writing the reply', 'بيكتب الرد')} />
        ) : (
          shown && (
            <div className="space-y-4">
              <Verdict reply={shown.reply} />
              <Message who={tr('In public, under the comment', 'قدام الناس، تحت الكومنت')}>{shown.reply.publicReply}</Message>
              <Message who={tr('Private message', 'رسالة خاصة')}>{shown.reply.dmReply}</Message>
            </div>
          )
        )}
      </div>

      <div className="mt-5">
        <More label={tr('Try other comments', 'جرّب كومنتات تانية')}>
          <div className="flex flex-wrap gap-2">
            {SAMPLES.map((s) => <Button key={s} onClick={() => comment.set(s)}>{s}</Button>)}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-ink-2">{tr('The comment is on', 'الكومنت على')}</span>
            <Segmented<CommentPlatform>
              label={tr('The comment is on', 'الكومنت على')}
              value={platform}
              onChange={setPlatform}
              options={[
                { value: 'facebook', label: tr('Facebook', 'فيسبوك') },
                { value: 'instagram', label: tr('Instagram', 'إنستجرام') },
              ]}
            />
          </div>
        </More>
      </div>
    </Panel>
  );
}

function Verdict({ reply }: { reply: CommentSimulation }) {
  const { tr } = useOrbit();
  if (!reply.isPriceInquiry) return <p className="text-ink-2">{tr('He didn’t ask about the price, so it is not mentioned.', 'ما سألش عن السعر، فالرد مش هيقوله.')}</p>;
  const ok = reply.includesPublicPrice;
  const I = ok ? CircleCheck : CircleAlert;
  return (
    <p className={cx('flex items-start gap-2 font-medium', ok ? 'text-good' : 'text-bad')}>
      <I className="mt-0.5 size-5 shrink-0" aria-hidden />
      {ok ? tr('Good, the price is said in public.', 'تمام، السعر مكتوب قدام الناس.') : tr('The public reply has no price. Write your prices first.', 'الرد قدام الناس مفيهوش سعر. اكتب أسعارك الأول.')}
    </p>
  );
}

function Message({ who, children }: { who: string; children: string }) {
  return (
    <div>
      <p className="mb-1.5 text-sm text-ink-2">{who}</p>
      <div dir="auto" className="whitespace-pre-line rounded-control bg-accent-soft px-4 py-3 leading-relaxed [overflow-wrap:anywhere]">{richText(children)}</div>
    </div>
  );
}
