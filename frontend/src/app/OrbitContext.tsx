import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import type { DemoStoreState, Locale, NavTab, PlatformFilter, Project } from '../types/domain';
import { getErrorMessage, onSessionExpired, repository, type GrowthRepository } from '../data/repository';
import { cx } from '../lib/format';
import { CONTENT_ENABLED } from './features';

export type Dialog = 'profile' | 'add-project' | 'channels' | null;

/** Repository calls that resolve to a new store state. */
type Mutation = (repo: GrowthRepository) => Promise<DemoStoreState>;

interface RunOptions {
  /** Toast text after success. Omit for silent mutations. */
  success?: string;
  /** Identifies the control that is waiting; read it back with isPending(key). */
  key?: string;
}

interface OrbitValue {
  state: DemoStoreState;
  locale: Locale;
  isAr: boolean;
  /** Pick the string for the current language. */
  tr: (en: string, ar: string) => string;
  mode: GrowthRepository['mode'];
  repo: GrowthRepository;
  /** null when "All projects" is selected. */
  project: Project | null;
  /** Rows of the selected project, or everything when "All projects" is selected. */
  inScope: <T extends { projectId: string }>(rows: T[]) => T[];
  projectName: (projectId: string) => string;
  tab: NavTab;
  navigate: (tab: NavTab) => void;
  platform: PlatformFilter;
  setPlatform: (p: PlatformFilter) => void;
  dialog: Dialog;
  openDialog: (d: Dialog) => void;
  /** Runs a mutation, stores the result, toasts. Resolves false on failure (error already shown). */
  run: (mutation: Mutation, options?: RunOptions) => Promise<boolean>;
  isPending: (key: string) => boolean;
  toast: (message: string, tone?: 'good' | 'bad') => void;
}

const Ctx = createContext<OrbitValue | null>(null);

export function useOrbit(): OrbitValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useOrbit must be used inside OrbitProvider');
  return v;
}

const TABS: NavTab[] = (['overview', 'paid-ads', 'whatsapp-leads', 'content-monitor', 'library', 'growth-intel', 'automations'] as NavTab[])
  .filter((t) => CONTENT_ENABLED || t !== 'content-monitor');
const tabFromHash = (): NavTab => {
  const h = window.location.hash.replace(/^#\/?/, '') as NavTab;
  return TABS.includes(h) ? h : 'overview';
};

interface Toast {
  id: number;
  message: string;
  tone: 'good' | 'bad';
}

export function OrbitProvider({ children, loading, failed }: {
  children: ReactNode;
  loading: ReactNode;
  failed: (message: string, retry: () => void) => ReactNode;
}) {
  const [state, setState] = useState<DemoStoreState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<NavTab>(tabFromHash);
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [dialog, openDialog] = useState<Dialog>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const load = useCallback(() => {
    setLoadError(null);
    repository.loadState().then(setState, (e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => onSessionExpired(() => setState((s) => (s ? { ...s, isAuthenticated: false } : s))), []);

  // n8n writes leads and posts in the background: refresh while the owner is looking.
  const signedIn = state?.isAuthenticated ?? false;
  const busy = pending.size > 0;
  useEffect(() => {
    if (!signedIn || busy || repository.mode !== 'api') return;
    let stale = false;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      repository.loadState().then((s) => !stale && setState(s), () => undefined);
    };
    // Also shortly after an action: n8n answers "started" before its run has finished.
    const soon = window.setTimeout(refresh, 5_000);
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stale = true;
      window.clearTimeout(soon);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [signedIn, busy]);

  // The owner asked for Arabic only (2026-12-04). The English strings in tr() are kept but never shown.
  const locale: Locale = 'ar';
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = 'rtl';
  }, [locale]);

  const toast = useCallback((message: string, tone: 'good' | 'bad' = 'good') => {
    const id = ++toastId.current;
    setToasts((t) => [...t.filter((x) => x.message !== message).slice(-1), { id, message, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 8000 : 4000);
  }, []);

  // Back from TikTok's own page after "اربط تيك توك" (backend redirects to /?tiktok=...).
  useEffect(() => {
    if (!signedIn) return;
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get('tiktok');
    if (!outcome) return;
    url.searchParams.delete('tiktok');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    if (outcome === 'connected') toast('تمام، تيك توك اتربط وهيتجدد لوحده');
    else if (outcome === 'cancelled') toast('الربط اتلغى. تقدر تجرّب تاني من إعدادات المشروع', 'bad');
    else toast('تيك توك مارضيش يتربط. جرّب تاني من إعدادات المشروع', 'bad');
  }, [signedIn, toast]);

  const run = useCallback(
    async (mutation: Mutation, { success, key = 'global' }: RunOptions = {}) => {
      setPending((p) => new Set(p).add(key));
      try {
        const next = await mutation(repository);
        setState(next);
        // An expired session resolves to a signed-out state: the login screen takes over.
        if (success && next.isAuthenticated) toast(success);
        return next.isAuthenticated;
      } catch (e) {
        toast(getErrorMessage(e, locale), 'bad');
        return false;
      } finally {
        setPending((p) => {
          const next = new Set(p);
          next.delete(key);
          return next;
        });
      }
    },
    [toast, locale],
  );

  const value = useMemo<OrbitValue | null>(() => {
    if (!state) return null;
    const isAr = true;
    const project = state.projects.find((p) => p.id === state.activeProjectId) ?? null;
    return {
      state,
      locale,
      isAr,
      project,
      tab,
      platform,
      setPlatform,
      dialog,
      openDialog,
      run,
      toast,
      tr: (_en, ar) => ar,
      mode: repository.mode,
      repo: repository,
      inScope: (rows) => (project ? rows.filter((r) => r.projectId === project.id) : rows),
      projectName: (id) => {
        const p = state.projects.find((x) => x.id === id);
        return p ? p.nameAr || p.name : '';
      },
      navigate: (t) => {
        window.location.hash = `/${t}`;
        window.scrollTo({ top: 0 });
      },
      isPending: (key) => pending.has(key),
    };
  }, [state, locale, tab, platform, dialog, pending, run, toast]);

  if (loadError && !state) return failed(loadError, load);
  if (!value) return loading;
  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+6rem)] z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:end-6 lg:bottom-6 sm:items-end"
      >
        {toasts.map((t) => (
          <div key={t.id} className="pop-in pointer-events-auto flex max-w-md items-start gap-2.5 rounded-[18px] border border-line bg-surface py-3 ps-4 pe-2 shadow-float">
            {t.tone === 'good' ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
            ) : (
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
            )}
            <p className={cx('min-w-0 break-words')}>{t.message}</p>
            <button
              type="button"
              aria-label="اقفل"
              onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
              className="rounded p-0.5 text-ink-3 hover:text-ink"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
