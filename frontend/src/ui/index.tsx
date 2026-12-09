import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ArrowDownRight, ArrowUpRight, LoaderCircle, X } from 'lucide-react';
import { cx } from '../lib/format';

export type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad';
type Icon = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;

/* ---------------------------------------------------------------- Buttons */

const VARIANT = {
  primary: 'bg-accent font-semibold text-on-accent shadow-[var(--shadow-accent)] hover:bg-accent-hover',
  secondary: 'bg-raised font-medium text-ink hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-raised hover:text-ink',
  danger: 'bg-bad-soft text-bad hover:brightness-125',
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANT;
  size?: 'sm' | 'md';
  icon?: Icon;
  loading?: boolean;
}

export function Button({ variant = 'secondary', size = 'md', icon: I, loading, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-9 px-3.5 text-sm max-md:h-10' : 'h-11 px-5 text-[0.9375rem]',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : I ? <I className="size-4" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Icon-only button. `label` is required: it is the accessible name and the tooltip. */
export function IconButton({ icon: I, label, className, children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx('relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50', className)}
      {...rest}
    >
      <I className="size-[1.125rem]" aria-hidden />
      {children}
    </button>
  );
}

/* ---------------------------------------------------------- Layout pieces */

/** One surface. Never put a Panel inside a Panel: use `divide-y divide-line` or spacing instead. */
export function Panel({ title, description, actions, children, className, bodyClassName = 'p-5', flush }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; bodyClassName?: string;
  /** No body padding (tables, lists). */
  flush?: boolean;
}) {
  return (
    <section className={cx('panel min-w-0', className)}>
      {(title || actions) && (
        <header className={cx('flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 pt-5 sm:px-6', flush && 'pb-4')}>
          <div className="min-w-0">
            {title && <h2 className="text-[1.0625rem] font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 max-w-[68ch] text-ink-3">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? cx((title || actions) && 'border-t border-line') : cx(bodyClassName, 'sm:px-6', (title || actions) && 'pt-4')}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-[2rem] leading-tight font-bold text-ink">{title}</h1>
        {description && <p className="mt-1.5 max-w-[60ch] text-base text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function EmptyState({ icon: I, title, children, action }: { icon?: Icon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {I && (
        <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-raised text-silver" aria-hidden="true">
          <I className="size-6" />
        </span>
      )}
      <p className="font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-[46ch] text-ink-3">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------ Data pieces */

const BADGE: Record<Tone, string> = {
  neutral: 'bg-raised text-silver',
  accent: 'bg-accent-soft text-accent-ink',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
};

/** Status only. Plain metadata is plain text, not a badge. */
export function Badge({ tone = 'neutral', icon: I, children, className }: { tone?: Tone; icon?: Icon; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', BADGE[tone], className)}>
      {I && <I className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

/** Percent change. `goodWhen="down"` for costs. */
export function Delta({ value, goodWhen = 'up' }: { value: number; goodWhen?: 'up' | 'down' | 'neutral' }) {
  const flat = Math.abs(value) < 0.05;
  const good = goodWhen === 'neutral' || flat ? null : value > 0 === (goodWhen === 'up');
  const I = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span dir="ltr" className={cx('inline-flex items-center gap-0.5 text-[0.8125rem] font-medium tnum', good === null ? 'text-ink-2' : good ? 'text-good' : 'text-bad')}>
      {!flat && <I className="size-3.5" aria-hidden />}
      {flat ? '0%' : `${Math.abs(value).toFixed(1)}%`}
    </span>
  );
}

/** Horizontal strip of figures inside one panel, separated by hairlines. Not a card grid. */
export function StatStrip({ items }: { items: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }[] }) {
  const ink: Record<Tone, string> = { neutral: 'text-ink', accent: 'text-accent-ink', good: 'text-good', warn: 'text-warn', bad: 'text-bad' };
  return (
    <dl className="panel grid grid-cols-2 gap-px overflow-hidden bg-line lg:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ ['--n' as string]: items.length }}>
      {items.map((s) => (
        <div key={s.label} className="min-w-0 bg-surface px-5 py-5 last:odd:col-span-2 sm:px-6 lg:last:odd:col-span-1">
          <dt className="text-ink-3">{s.label}</dt>
          <dd className={cx('mt-1 font-display text-2xl font-semibold tnum', ink[s.tone ?? 'neutral'])}>{s.value}</dd>
          {s.hint && <dd className="mt-0.5 text-[0.8125rem] text-ink-3">{s.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden="true" />;
}

export function TypingDots({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink-3" role="status">
      <span className="inline-flex gap-1" aria-hidden="true">
        {[0, 160, 320].map((d) => <span key={d} className="typing-dot size-1.5 rounded-full bg-ink-2" style={{ animationDelay: `${d}ms` }} />)}
      </span>
      {label}
    </span>
  );
}

/* -------------------------------------------------------------- Selection */

export interface Option<T extends string> { value: T; label: ReactNode; count?: number }

/** Compact single choice (filters, ranges). */
export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: Option<T>[]; value: T; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx('inline-flex max-w-full overflow-x-auto rounded-full bg-raised p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx('inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[0.8125rem] max-md:h-10 font-medium transition-colors', o.value === value ? 'bg-line-strong text-ink' : 'text-ink-2 hover:text-ink')}
        >
          {o.label}
          {o.count !== undefined && <span className="tnum text-ink-3">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Section tabs under a PageHeader. Arrow keys move between tabs. */
export function Tabs<T extends string>({ options, value, onChange, label }: { options: Option<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Phones: the remembered tab can sit outside the scrolled strip.
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        const dir = document.documentElement.dir === 'rtl' ? -step : step;
        const i = options.findIndex((o) => o.value === value);
        const next = (i + dir + options.length) % options.length;
        onChange(options[next].value);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx('inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 font-semibold transition-colors', on ? 'bg-silver text-black' : 'bg-raised text-ink-2 hover:bg-hover hover:text-ink')}
          >
            {o.label}
            {o.count !== undefined && <span className={cx('tnum text-[0.8125rem]', on ? 'opacity-70' : 'text-ink-3')}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50', checked ? 'justify-end bg-accent' : 'justify-start bg-line-strong')}
    >
      <span className="size-6 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)]" />
    </button>
  );
}

/* ------------------------------------------------------------------ Forms */

/** Label + control + hint/error. Render prop receives the ids to spread on the control. */
export function Field({ label, hint, error, children, className }: {
  label: string; hint?: ReactNode; error?: string; className?: string;
  children: (a11y: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1.5 block font-medium text-ink-2">{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && <p id={`${id}-note`} className={cx('mt-1.5 text-[0.8125rem]', error ? 'text-bad' : 'text-ink-3')}>{note}</p>}
    </div>
  );
}

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cx('control', className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cx('control resize-y', className)} {...p} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cx('control', className)} {...p} />;

/* --------------------------------------------------------------- Overlays */

/**
 * Native <dialog>: focus trap, Escape and top layer come from the browser.
 * side="end" renders a full-height drawer.
 */
export function Modal({ title, description, onClose, children, footer, side = 'center', width = 'max-w-xl', closeLabel }: {
  title: string; description?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; side?: 'center' | 'end'; width?: string; closeLabel: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    const opener = document.activeElement;
    if (el && !el.open) el.showModal();
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        'pop-in overflow-hidden border border-line bg-surface p-0 text-ink shadow-float',
        side === 'center'
          ? 'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] rounded-[26px] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none'
          : 'my-0 me-0 ms-auto h-dvh max-h-dvh w-full border-y-0 border-e-0',
        width,
      )}
    >
      <div className={cx('flex flex-col', side === 'center' ? 'max-h-[calc(100dvh-2rem)]' : 'h-full')}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-ink-3">{description}</p>}
          </div>
          <IconButton icon={X} label={closeLabel} onClick={onClose} className="-me-2 -mt-1.5" />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">{footer}</footer>}
      </div>
    </dialog>
  );
}

/* ----------------------------------------------------------------- Charts */

export const CHART = {
  grid: 'var(--color-line)',
  tick: { fill: 'var(--color-ink-3)', fontSize: 12 },
  series: ['var(--color-series-1)', 'var(--color-series-2)', 'var(--color-series-3)', 'var(--color-series-4)'],
  /** Previous-period lines */
  ghost: 'var(--color-ghost)',
  tooltip: {
    contentStyle: { background: 'var(--color-raised)', border: 'none', borderRadius: 14, boxShadow: 'var(--shadow-float)', color: 'var(--color-ink)', fontSize: 13 },
    labelStyle: { color: 'var(--color-ink-2)', marginBottom: 4 },
    cursor: { stroke: 'var(--color-line-strong)', fill: 'var(--color-raised)' },
  },
} as const;
