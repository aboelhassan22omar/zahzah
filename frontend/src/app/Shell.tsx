import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Bot, CalendarDays, Check, ChevronDown, House, Images, Lightbulb, LogOut, Megaphone, MessageCircle, MoreHorizontal, Plus, Settings, UserRound, X } from 'lucide-react';
import type { AppNotification, NavTab } from '../types/domain';
import { EmptyState, IconButton } from '../ui';
import { Logo, Mark } from '../ui/Logo';
import { cx, fmtRelative } from '../lib/format';
import { useOrbit } from './OrbitContext';
import { CONTENT_ENABLED } from './features';

/** `hint` says in a few words what the place is for: the owner should never have to guess. */
interface NavItem { id: NavTab; icon: typeof Bell; en: string; ar: string; hint: string }

/** The four places used every day: also the phone's bottom bar. */
const MAIN_NAV: NavItem[] = ([
  { id: 'overview', icon: House, en: 'Today', ar: 'النهارده', hint: 'ابدأ من هنا' },
  { id: 'whatsapp-leads', icon: MessageCircle, en: 'Customers', ar: 'العملاء', hint: 'اللي كلموك على واتساب' },
  { id: 'content-monitor', icon: CalendarDays, en: 'Posts', ar: 'البوستات', hint: 'وافق على اللي هينزل' },
  { id: 'paid-ads', icon: Megaphone, en: 'Ads', ar: 'الإعلانات', hint: 'فلوسك والميديا باير' },
] as NavItem[]).filter((n) => CONTENT_ENABLED || n.id !== 'content-monitor');
const MORE_NAV: NavItem[] = [
  { id: 'library', icon: Images, en: 'Library', ar: 'المكتبة', hint: 'صور منتجاتك والستايل' },
  { id: 'growth-intel', icon: Lightbulb, en: 'Ideas', ar: 'أفكار تكبّرك', hint: 'نصايح وتقرير الأسبوع' },
  { id: 'automations', icon: Bot, en: 'Runs by itself', ar: 'شغال لوحده', hint: 'اللي بيتعمل من غير ما تتدخل' },
];

/** Closes a popover on outside click and Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      ref.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return { open, setOpen, ref };
}

function BrandDot({ color }: { color?: string }) {
  return <span className="size-2.5 shrink-0 rounded-full bg-ink-3 ring-2 ring-surface" style={color ? { background: color } : undefined} aria-hidden="true" />;
}

function ProjectSwitcher() {
  const { state, project, tr, isAr, run, openDialog } = useOrbit();
  const { open, setOpen, ref } = usePopover();
  const rows: { id: string; label: string; color?: string }[] = [
    { id: 'all', label: tr('All projects', 'كل المشاريع') },
    ...state.projects.map((p) => ({ id: p.id, label: isAr ? p.nameAr || p.name : p.name, color: p.brandColor })),
  ];
  const current = rows.find((r) => r.id === (project?.id ?? 'all')) ?? rows[0];
  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-label={tr(`Project: ${current.label}. Change`, `المشروع: ${current.label}. غيّره`)}
        onClick={() => setOpen(!open)}
        className="flex h-11 max-w-full items-center gap-2.5 rounded-full bg-raised px-4 text-start transition-colors hover:bg-hover"
      >
        <BrandDot color={current.color} />
        <span className="min-w-0 truncate font-display text-[0.9375rem] font-semibold">{current.label}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-3" aria-hidden />
      </button>
      {open && (
        <div className="pop-in absolute start-0 top-full z-30 mt-2 w-72 rounded-[20px] bg-raised p-2 shadow-float">
          {rows.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-current={r.id === current.id || undefined}
              onClick={() => {
                setOpen(false);
                void run((repo) => repo.setActiveProject(r.id));
              }}
              className="flex h-11 w-full items-center gap-2.5 rounded-[12px] px-3 text-start hover:bg-hover aria-[current]:font-semibold"
            >
              <BrandDot color={r.color} />
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.id === current.id && <Check className="size-4 text-accent-ink" aria-hidden />}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              openDialog('add-project');
            }}
            className="mt-1.5 flex h-11 w-full items-center gap-2 rounded-[12px] border-t border-line px-3 pt-px text-start font-medium text-accent-ink hover:bg-hover"
          >
            <Plus className="size-4" aria-hidden />
            {tr('Add project', 'ضيف مشروع جديد')}
          </button>
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { state, inScope, tr, isAr, locale, run, navigate, projectName } = useOrbit();
  const { open, setOpen, ref } = usePopover();
  const rows = inScope(state.notifications);
  const unread = rows.filter((n) => !n.read).length;
  const label = unread ? tr(`Notifications, ${unread} unread`, `التنبيهات، ${unread} جديد`) : tr('Notifications', 'التنبيهات');
  const openOne = (n: AppNotification) => {
    setOpen(false);
    navigate(n.targetTab);
    if (!n.read) void run((r) => r.markNotificationRead(n.id));
  };
  return (
    <div ref={ref} className="relative">
      <IconButton icon={Bell} label={label} aria-expanded={open} onClick={() => setOpen(!open)} className="size-11 bg-raised text-ink hover:bg-hover">
        {unread > 0 && (
          <span className="absolute -end-0.5 -top-0.5 min-w-5 rounded-full bg-accent px-1 text-xs font-semibold leading-5 text-on-accent ring-2 ring-canvas tnum">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </IconButton>
      {open && (
        <div className="pop-in fixed inset-x-3 top-18 z-40 overflow-hidden rounded-[22px] bg-raised shadow-float sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-semibold">{tr('Notifications', 'التنبيهات')}</h2>
            {unread > 0 && (
              <button type="button" onClick={() => void run((r) => r.markAllNotificationsRead())} className="text-[0.8125rem] font-medium text-accent-ink hover:underline">
                {tr('Mark all read', 'شفتهم كلهم')}
              </button>
            )}
          </div>
          {rows.length === 0 ? (
            <EmptyState title={tr('Nothing new', 'مفيش جديد')}>
              {tr('If a customer needs you or someone buys, it shows up here.', 'لو عميل محتاجك أو حد اشترى، هتلاقيه هنا.')}
            </EmptyState>
          ) : (
            <ul className="max-h-[min(26rem,70dvh)] divide-y divide-line overflow-y-auto">
              {rows.slice(0, 30).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => openOne(n)} className="flex w-full gap-3 px-5 py-3.5 text-start hover:bg-hover focus-visible:outline-offset-[-2px]">
                    <span
                      className={cx(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        n.read ? 'bg-transparent' : n.type === 'human_handoff' ? 'bg-accent' : n.type === 'deal_closed' ? 'bg-good' : 'bg-silver',
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className={cx('block', n.read ? 'text-ink-2' : 'font-medium text-ink')}>{isAr ? n.titleAr || n.title : n.title}</span>
                      <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-ink-3">{isAr ? n.messageAr || n.message : n.message}</span>
                      <span className="mt-1 block text-xs text-ink-3">{[projectName(n.projectId), fmtRelative(n.createdAt, locale)].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { state, inScope, tab, navigate, tr, run, openDialog, project, mode } = useOrbit();
  const [more, setMore] = useState(false);
  const waiting = inScope(state.leads).filter((l) => l.needsHuman).length;
  const toReview = inScope(state.posts).filter((p) => p.status !== 'published' && p.approvalStatus === 'pending_review').length;
  const counts: Partial<Record<NavTab, { n: number; label: string; urgent?: boolean }>> = {
    'whatsapp-leads': { n: waiting, label: tr('waiting for you', 'مستنيينك'), urgent: true },
    'content-monitor': { n: toReview, label: tr('to approve', 'محتاجين موافقتك') },
  };

  useEffect(() => {
    if (!more) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMore(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [more]);

  const closeLabel = tr('Close menu', 'اقفل القايمة');
  const row = 'flex min-h-12 w-full shrink-0 items-center gap-3 rounded-[14px] px-3.5 py-2 text-start text-[0.9375rem] font-medium transition-colors focus-visible:outline-offset-[-2px]';
  const item = ({ id, icon: I, en, ar, hint }: NavItem) => {
    const on = id === tab;
    const c = counts[id];
    return (
      <button
        key={id}
        type="button"
        aria-current={on ? 'page' : undefined}
        onClick={() => {
          navigate(id);
          setMore(false);
        }}
        className={cx(row, on ? 'bg-accent font-semibold text-on-accent shadow-[var(--shadow-accent)]' : 'text-ink-2 hover:bg-surface hover:text-ink')}
      >
        <I className="size-5 shrink-0" strokeWidth={on ? 2.3 : 1.9} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{tr(en, ar)}</span>
          <span className={cx('block truncate text-[0.75rem] font-normal', on ? 'text-white/80' : 'text-ink-3')}>{hint}</span>
        </span>
        {c && c.n > 0 && (
          <span className={cx('min-w-6 rounded-full px-2 text-center text-[0.8125rem] font-semibold leading-6 tnum', on ? 'bg-white text-accent' : c.urgent ? 'bg-accent text-on-accent' : 'bg-raised text-ink-2')}>
            {c.n}
            <span className="sr-only"> {c.label}</span>
          </span>
        )}
      </button>
    );
  };
  const settings = (dialog: 'channels' | 'profile', I: typeof Bell, label: string) => (
    <button
      type="button"
      onClick={() => {
        openDialog(dialog);
        setMore(false);
      }}
      className={cx(row, 'min-w-0 shrink! text-ink-2 hover:bg-raised hover:text-ink')}
    >
      <I className="size-5 shrink-0" aria-hidden />
      {label}
    </button>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        {tr('Skip to content', 'روح للمحتوى على طول')}
      </a>
      {more && <button type="button" tabIndex={-1} aria-label={closeLabel} onClick={() => setMore(false)} className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden" />}

      <aside
        className={cx(
          'fixed inset-y-0 start-0 z-50 w-76 flex-col border-e border-line bg-canvas p-4 text-ink shadow-float lg:sticky lg:top-0 lg:z-20 lg:flex lg:h-dvh lg:w-auto lg:shadow-none',
          more ? 'flex' : 'hidden',
        )}
      >
        <div className="mb-6 flex h-12 items-center justify-between ps-1.5">
          <button
            type="button"
            aria-label={tr('Zahzah, go to Today', 'زهزه، روح للنهارده')}
            onClick={() => {
              navigate('overview');
              setMore(false);
            }}
            className="rounded-md"
          >
            <Logo />
          </button>
          <IconButton icon={X} label={closeLabel} onClick={() => setMore(false)} className="lg:hidden" />
        </div>
        <nav aria-label={tr('Main', 'القايمة')} className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {MAIN_NAV.map(item)}
          <p className="mb-1 mt-5 px-3.5 text-xs font-medium text-ink-3">{tr('More', 'كمان')}</p>
          {MORE_NAV.map(item)}
        </nav>
        <div className="mt-3 space-y-1 rounded-[18px] bg-surface p-1.5">
          {project && settings('channels', Settings, tr('Project settings', 'إعدادات المشروع'))}
          <div className="flex items-center gap-1">
            {settings('profile', UserRound, tr('My account', 'حسابي'))}
            <IconButton icon={LogOut} label={tr('Sign out', 'اخرج')} onClick={() => void run((r) => r.logout())} className="[&_svg]:rtl:-scale-x-100" />
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-18 items-center gap-2 bg-black/80 px-3 backdrop-blur-xl backdrop-saturate-150 sm:px-6 lg:px-8">
          <span className="lg:hidden"><Mark className="size-9" /></span>
          <ProjectSwitcher />
          {mode === 'local' && <span className="truncate rounded-full bg-raised px-2.5 py-1 text-xs font-medium text-silver">{tr('Demo', 'نسخة تجربة')}</span>}
          <div className="ms-auto">
            <Notifications />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[72rem] space-y-6 px-4 pb-36 pt-3 outline-none sm:px-6 lg:px-8 lg:pb-16 lg:pt-4">
          {children}
        </main>
      </div>

      <nav aria-label={tr('Quick menu', 'القايمة السريعة')} className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-30 grid grid-cols-5 rounded-[26px] bg-[rgb(28_28_30/0.88)] px-1 shadow-float backdrop-blur-xl backdrop-saturate-150 lg:hidden">
        {MAIN_NAV.map(({ id, icon: I, en, ar }) => {
          const on = id === tab;
          const c = counts[id];
          return (
            <button key={id} type="button" aria-current={on ? 'page' : undefined} onClick={() => navigate(id)} className={cx('flex h-16 flex-col items-center justify-center gap-0.5 text-xs focus-visible:outline-offset-[-2px]', on ? 'font-semibold text-ink' : 'font-medium text-ink-3')}>
              <span className={cx('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-accent text-on-accent')}>
                <I className="size-5.5" strokeWidth={on ? 2.3 : 1.9} aria-hidden />
                {c && c.n > 0 && (
                  <span className={cx('absolute -top-1.5 start-7 min-w-4.5 rounded-full px-1 text-center text-[0.6875rem] font-semibold leading-4.5 ring-2 ring-[#1c1c1e] tnum', c.urgent ? 'bg-white text-accent' : 'bg-silver text-black')}>
                    {c.n}
                    <span className="sr-only"> {c.label}</span>
                  </span>
                )}
              </span>
              {tr(en, ar)}
            </button>
          );
        })}
        <button type="button" aria-expanded={more} onClick={() => setMore(true)} className={cx('flex h-16 flex-col items-center justify-center gap-0.5 text-xs focus-visible:outline-offset-[-2px]', MORE_NAV.some((n) => n.id === tab) ? 'font-semibold text-ink' : 'font-medium text-ink-3')}>
          <span className={cx('flex h-7 w-12 items-center justify-center rounded-full', MORE_NAV.some((n) => n.id === tab) && 'bg-accent text-on-accent')}>
            <MoreHorizontal className="size-5.5" aria-hidden />
          </span>
          {tr('More', 'المزيد')}
        </button>
      </nav>
    </div>
  );
}
