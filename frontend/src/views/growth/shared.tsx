import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { useOrbit } from '../../app/OrbitContext';
import { Button } from '../../ui';
import { cx } from '../../lib/format';
import type { Project } from '../../types/domain';

export interface BrandPageProps {
  /** The project this page is about. Never null: "All projects" is resolved by the picker in the header. */
  brand: Project;
}

/** Unsaved text survives switching page, project or screen. Cleared on save or discard. */
const drafts = new Map<string, string>();

export function useDraft(key: string, saved: string) {
  const [, bump] = useState(0);
  const write = (value: string | undefined) => {
    if (value === undefined || value === saved) drafts.delete(key);
    else drafts.set(key, value);
    bump((n) => n + 1);
  };
  const draft = drafts.get(key);
  return {
    value: draft ?? saved,
    dirty: draft !== undefined && draft.trim() !== saved.trim(),
    set: (value: string) => write(value),
    reset: () => write(undefined),
  };
}

/** The answer to the page's question, before anything else. */
export function Answer({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="-mt-3! max-w-[60ch]">
      <p className="text-lg leading-relaxed [overflow-wrap:anywhere]">{children}</p>
      {note && <p className="mt-1.5 text-base text-ink-2 [overflow-wrap:anywhere]">{note}</p>}
    </div>
  );
}

/** A plainly named button that reveals the rest. */
export function More({ label, open: startOpen = false, children }: { label: string; open?: boolean; children: ReactNode }) {
  const { tr } = useOrbit();
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="space-y-4">
      <Button icon={ChevronDown} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className={cx('max-sm:w-full', open && '[&_svg]:rotate-180')}>
        {open ? tr('Hide it', 'اخفيها') : label}
      </Button>
      {open && <div id={id} className="space-y-6">{children}</div>}
    </div>
  );
}

/** One thing in a list, with its details under a button. `trailing` (a switch) stays beside the title. */
export function FoldRow({ title, children, trailing, label, open, onToggle, details }: {
  title: ReactNode; children: ReactNode; trailing?: ReactNode; label: string; open: boolean; onToggle: () => void; details: ReactNode;
}) {
  const { tr } = useOrbit();
  const titleId = useId();
  const id = useId();
  return (
    <li className="px-5 py-4.5">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{title}</h2>
          <div className="mt-1 text-ink-2 [overflow-wrap:anywhere]">{children}</div>
        </div>
        {trailing}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={titleId}
        onClick={onToggle}
        className="-mb-2 mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-control font-medium text-accent-ink hover:underline"
      >
        {open ? tr('Hide it', 'اخفيها') : label}
        <ChevronDown className={cx('size-4', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <div id={id} className="mt-3 space-y-5 border-t border-line pt-5">{details}</div>}
    </li>
  );
}

/** Save and undo. Words appear only while something is unsaved or missing. */
export function SaveRow({ dirty, saving, invalid, primary, label, onSave, onDiscard }: {
  dirty: boolean; saving: boolean; invalid?: boolean; primary?: boolean; label: string; onSave: () => void; onDiscard: () => void;
}) {
  const { tr } = useOrbit();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button variant={primary ? 'primary' : 'secondary'} disabled={!dirty || invalid} loading={saving} onClick={onSave}>{label}</Button>
      {dirty && !saving && <Button variant="ghost" onClick={onDiscard}>{tr('Undo', 'رجّعه زي ما كان')}</Button>}
      <p role="status" className="text-sm text-warn">{dirty && tr('Not saved yet', 'لسه ما حفظتش')}</p>
    </div>
  );
}

export function CopyButton({ text, label, variant }: { text: string; label: string; variant?: 'primary' | 'secondary' }) {
  const { tr, toast } = useOrbit();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      window.setTimeout(() => setDone(false), 2000);
    } catch {
      toast(tr('The browser blocked copying. Select the text and copy it by hand.', 'المتصفح مش راضي ينسخ. علّم على الكلام وانسخه بإيدك.'), 'bad');
    }
  };
  return (
    <Button variant={variant} icon={done ? Check : Copy} onClick={() => void copy()}>
      <span aria-live="polite">{done ? tr('Copied', 'اتنسخ') : label}</span>
    </Button>
  );
}

/** Quiet inline note with an icon, for caveats and missing setup. */
export function Note({ icon: I, tone = 'neutral', children }: { icon: typeof Check; tone?: 'neutral' | 'warn'; children: ReactNode }) {
  return (
    <div className={cx('flex items-start gap-2.5', tone === 'warn' ? 'text-warn' : 'text-ink-2')}>
      <I className="mt-0.5 size-4.5 shrink-0" aria-hidden />
      <div className="min-w-0 max-w-[65ch]">{children}</div>
    </div>
  );
}

/** Labelled figures, one per line. */
export function Figure({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-5 py-3">
      <dt className="min-w-0 text-ink-2">
        {label}
        {note && <span className="block text-sm text-ink-3">{note}</span>}
      </dt>
      <dd className="shrink-0 text-end font-semibold tnum">{children}</dd>
    </div>
  );
}

/** WhatsApp marks bold with *asterisks*. Percent-encoded link text is noise to a reader, so it is shortened. */
export function richText(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*|https?:\/\/\S+)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('*')) return <strong key={i} className="font-semibold">{part.slice(1, -1)}</strong>;
    return <bdi key={i} dir="ltr" title={part} className="text-accent-ink">{part.replace(/\?text=.*$/, '')}</bdi>;
  });
}

export function inDays(days: number, tr: (en: string, ar: string) => string): string {
  if (days <= 0) return tr('on now', 'شغال دلوقتي');
  if (days === 1) return tr('tomorrow', 'بكرة');
  return tr(`in ${days} days`, days === 2 ? 'بعد يومين' : days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يوم`);
}
