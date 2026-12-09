import { useRef, useState, type DragEvent } from 'react';
import { FolderOpen, ImagePlus, Images, Palette, Trash2, Upload } from 'lucide-react';
import type { LibraryItem, LibraryKind } from '../types/domain';
import { useOrbit } from '../app/OrbitContext';
import { Badge, Button, EmptyState, IconButton, Input, PageHeader, Panel, Tabs, Textarea } from '../ui';
import { cx } from '../lib/format';

const MB = 1024 * 1024;
const LIMITS = { image: 15 * MB, video: 150 * MB };
const ACCEPT: Record<LibraryKind, string> = {
  // The bot sends photos only: WhatsApp shows them right in the chat.
  product: 'image/jpeg,image/png,image/webp',
  style: 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime',
};

const KIND_COPY: Record<LibraryKind, { tab: string; title: string; explain: string; labelHint: string; empty: string }> = {
  product: {
    tab: 'صور المنتجات',
    title: 'صور المنتجات على الطبيعة',
    explain:
      'البوت بيبعت الصور دي لوحده على واتساب لما عميل يطلب «صور على الطبيعة» أو يسأل على موديل أو لون. اكتب تحت كل صورة اسم المنتج ولونه، عشان يختار الصورة الصح.',
    labelHint: 'مثلاً: خمار شيفون بيج',
    empty: 'ارفع صور منتجاتك الحقيقية، والبوت هيبعتها للعملاء لما يطلبوها.',
  },
  style: {
    tab: 'ستايل البوستات والفيديوهات',
    title: 'الستايل اللي عايز تمشي عليه',
    explain:
      'ارفع بوستات أو فيديوهات عاجبك شكلها، واكتب تحت كل واحد إيه اللي عاجبك فيه: الألوان، الإضاءة، طريقة التصوير، سرعة الفيديو. البوستات والفيديوهات الجاية هتتعمل على كده.',
    labelHint: 'اسم قصير، مثلاً: ريل الكولكشن الجديد',
    empty: 'ارفع أمثلة للستايل اللي عاجبك، واكتب إيه اللي عاجبك فيها.',
  },
};

interface Pending {
  name: string;
  share: number;
}

function sizeText(bytes: number): string {
  return bytes >= MB ? `${(bytes / MB).toFixed(1)} ميجا` : `${Math.max(1, Math.round(bytes / 1024))} كيلو`;
}

export default function LibraryView() {
  const { state, project, run, toast, tr } = useOrbit();
  const [kind, setKind] = useState<LibraryKind>('product');
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  if (!project) {
    return (
      <>
        <PageHeader title={tr('Library', 'المكتبة')} />
        <EmptyState icon={FolderOpen} title={tr('Choose a project first', 'اختار مشروع من فوق الأول')}>
          {tr('Each project has its own photos and style.', 'كل مشروع ليه صوره وستايله لوحده.')}
        </EmptyState>
      </>
    );
  }

  const all = (state.library ?? []).filter((item) => item.projectId === project.id);
  const items = all.filter((item) => item.kind === kind);
  const copy = KIND_COPY[kind];
  const unnamed = kind === 'product' ? items.filter((item) => !item.label.trim()).length : 0;

  async function upload(files: File[]) {
    if (!project) return;
    const allowed = ACCEPT[kind].split(',');
    for (const file of files) {
      const type = file.type.startsWith('video/') ? 'video' : 'image';
      if (!allowed.includes(file.type)) {
        toast(kind === 'product' ? `«${file.name}»: صور المنتجات لازم تكون JPG أو PNG أو WebP.` : `«${file.name}»: ارفع صورة أو فيديو MP4 أو MOV.`, 'bad');
        continue;
      }
      if (file.size > LIMITS[type]) {
        toast(`«${file.name}» أكبر من ${LIMITS[type] / MB} ميجا.`, 'bad');
        continue;
      }
      setPending((list) => [...list, { name: file.name, share: 0 }]);
      const progress = (share: number) => setPending((list) => list.map((p) => (p.name === file.name ? { ...p, share } : p)));
      await run((repo) => repo.uploadLibraryItem(project.id, file, { kind, onProgress: progress }));
      setPending((list) => list.filter((p) => p.name !== file.name));
    }
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void upload([...event.dataTransfer.files]);
  };

  return (
    <>
      <PageHeader
        title={tr('Library', 'المكتبة')}
        description={tr(
          'Product photos the bot sends, and the style of your posts.',
          'صور منتجاتك اللي البوت بيبعتها للعملاء، والستايل اللي البوستات والفيديوهات بتمشي عليه.'
        )}
      />

      <Tabs
        label={tr('Library part', 'جزء المكتبة')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'product', label: KIND_COPY.product.tab, count: all.filter((i) => i.kind === 'product').length },
          { value: 'style', label: KIND_COPY.style.tab, count: all.filter((i) => i.kind === 'style').length },
        ]}
      />

      <Panel title={copy.title} description={copy.explain} className="mt-5">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cx(
            'flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-5 py-8 text-center transition-colors',
            dragging ? 'border-accent bg-accent-soft' : 'border-line'
          )}
        >
          <ImagePlus className="size-8 text-ink-3" aria-hidden />
          <p className="text-sm text-ink-3">
            {kind === 'product' ? 'اسحب الصور هنا، أو' : 'اسحب الصور أو الفيديوهات هنا، أو'}
          </p>
          <Button variant="primary" icon={Upload} onClick={() => input.current?.click()}>
            {kind === 'product' ? 'اختار صور' : 'اختار صور أو فيديوهات'}
          </Button>
          <p className="text-xs text-ink-3">
            {kind === 'product' ? 'صور JPG أو PNG، لحد 15 ميجا للصورة.' : 'صور لحد 15 ميجا، وفيديو MP4 أو MOV لحد 150 ميجا.'}
          </p>
          <input
            ref={input}
            type="file"
            multiple
            accept={ACCEPT[kind]}
            className="sr-only"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = '';
              void upload(files);
            }}
          />
        </div>

        {pending.length > 0 && (
          <ul className="mt-4 space-y-2" aria-live="polite">
            {pending.map((p) => (
              <li key={p.name} className="text-sm">
                <div className="flex justify-between gap-3">
                  <span className="truncate">{p.name}</span>
                  <span className="tabular-nums text-ink-3">{Math.round(p.share * 100)}%</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={Math.round(p.share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`بيرفع ${p.name}`}>
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(4, p.share * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {unnamed > 0 && (
        <p className="mt-4 text-sm text-warn">
          {unnamed === 1 ? 'في صورة من غير اسم منتج.' : `في ${unnamed} صور من غير اسم منتج.`} البوت بيبعتها، بس من غير اسم مش هيعرف يختار الصح لما العميل يسأل على منتج معين.
        </p>
      )}

      {items.length === 0 ? (
        <div className="mt-5">
          <EmptyState icon={kind === 'product' ? Images : Palette} title={kind === 'product' ? 'لسه مفيش صور منتجات' : 'لسه مفيش ستايل'}>
            {copy.empty}
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <LibraryCard key={item.id} item={item} labelHint={copy.labelHint} />
          ))}
        </ul>
      )}
    </>
  );
}

function LibraryCard({ item, labelHint }: { item: LibraryItem; labelHint: string }) {
  const { run, isPending } = useOrbit();
  const [label, setLabel] = useState(item.label);
  const [note, setNote] = useState(item.note ?? '');
  const deleting = isPending(`lib-del-${item.id}`);

  const saveLabel = () => {
    if (label.trim() === item.label) return;
    void run((repo) => repo.updateLibraryItem(item.id, { label }), { success: 'اتحفظ' });
  };
  const saveNote = () => {
    if (note.trim() === (item.note ?? '')) return;
    void run((repo) => repo.updateLibraryItem(item.id, { note: note.trim() || null }), { success: 'اتحفظ' });
  };
  const remove = () => {
    if (!window.confirm(item.mediaType === 'video' ? 'تمسح الفيديو ده من المكتبة؟' : 'تمسح الصورة دي من المكتبة؟')) return;
    void run((repo) => repo.deleteLibraryItem(item.id), { key: `lib-del-${item.id}`, success: 'اتمسح' });
  };

  return (
    <li className={cx('overflow-hidden rounded-2xl border border-line bg-surface', deleting && 'opacity-50')}>
      <div className="relative aspect-square bg-black/40">
        {item.mediaType === 'video' ? (
          <video src={item.url} controls preload="metadata" className="size-full object-contain" />
        ) : (
          <img src={item.url} alt={item.label || 'صورة من المكتبة'} loading="lazy" className="size-full object-cover" />
        )}
        <div className="absolute end-2 top-2">
          <IconButton icon={Trash2} label="امسح" onClick={remove} disabled={deleting} className="bg-black/60 backdrop-blur" />
        </div>
      </div>
      <div className="space-y-2 p-3">
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={saveLabel}
          onKeyDown={(event) => event.key === 'Enter' && (event.currentTarget as HTMLInputElement).blur()}
          placeholder={labelHint}
          maxLength={120}
          aria-label={item.kind === 'product' ? 'اسم المنتج' : 'اسم الريفرنس'}
          dir="auto"
        />
        {item.kind === 'style' && (
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={saveNote}
            rows={3}
            maxLength={600}
            placeholder="إيه اللي عاجبك فيه؟ مثلاً: إضاءة هادية، خلفية بيج، الموديل ماشية والكاميرا وراها."
            aria-label="إيه اللي عاجبك فيه"
            dir="auto"
          />
        )}
        <div className="flex items-center justify-between text-xs text-ink-3">
          <span>{sizeText(item.sizeBytes)}</span>
          {item.kind === 'style' && !item.note && <Badge tone="warn">اكتب إيه اللي عاجبك</Badge>}
        </div>
      </div>
    </li>
  );
}
