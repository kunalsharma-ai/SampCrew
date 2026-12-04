'use client';
import type { WorkView } from '@crew/contracts';
import { Avatar, cn } from '@crew/ui';
import { ArrowLeft, Building2, CalendarHeart, LayoutGrid, Sun, UsersRound } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useLayoutEffect, useRef, useState, useTransition } from 'react';
import { saveExperienceAction } from '@/app/(app)/experience-actions';
import { HOME_VIEW_COOKIE, WORKSPACE_CONTEXT_COOKIE, inWorkspaces, type WorkspaceContext, type WorkspaceMode } from '@/lib/nav';

const YEAR = 31_536_000;

/** How each mode looks: its icon and its colours (the moving pill, the sweep and the banner). */
const LOOK: Record<WorkspaceMode['key'], { icon: typeof Building2; pill: string; sweep: string }> = {
  super: { icon: Building2, pill: 'from-indigo-600 via-violet-700 to-fuchsia-700', sweep: 'rgba(99,102,241,0.28)' },
  'super-workspaces': { icon: LayoutGrid, pill: 'from-sky-700 via-blue-700 to-indigo-600', sweep: 'rgba(37,99,235,0.26)' },
  hr: { icon: UsersRound, pill: 'from-teal-700 via-emerald-700 to-cyan-700', sweep: 'rgba(13,148,136,0.28)' },
  'hr-myday': { icon: Sun, pill: 'from-amber-700 via-orange-700 to-rose-700', sweep: 'rgba(249,115,22,0.26)' },
};

/** The option shown as chosen: Workspaces while a Workspaces page is open, My Day while the HR Workspace is in My Day. */
const modeKey = (context: WorkspaceContext, myDay: boolean, pathname: string): WorkspaceMode['key'] =>
  context === 'super' ? (inWorkspaces(pathname) ? 'super-workspaces' : 'super') : myDay ? 'hr-myday' : 'hr';

/**
 * Switching between a workspace and My Day (28 November 2026). It changes only the view: the menu (My Day keeps the
 * person's own pages), the design and Home. The person's role, permissions and workspace memberships stay as they are,
 * and the API checks every page the same way in both. My Day opens the person's own day; a workspace opens its dashboard.
 */
export function useWorkspaceSwitch({ context, workView, savedView, onWorkView, onContext }: {
  context: WorkspaceContext | null; workView: WorkView | null; savedView: WorkView | null;
  onWorkView: (v: WorkView) => void; onContext: (c: WorkspaceContext) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [sweep, setSweep] = useState<{ id: number; key: WorkspaceMode['key'] } | null>(null);
  const current = context ? modeKey(context, workView === 'myday', pathname) : null;
  const switchTo = useCallback((m: WorkspaceMode) => {
    if (m.key === current || pending) return;
    const nextView: WorkView = m.myDay ? 'myday' : 'workforce';
    const viewChanges = workView !== null && nextView !== workView;
    setSweep({ id: Date.now(), key: m.key });
    document.cookie = `${WORKSPACE_CONTEXT_COOKIE}=${m.context}; path=/; max-age=${YEAR}; samesite=lax`;
    // A workspace opens its own dashboard view: the organization for the Super Workspace, the workforce for HR.
    if (m.key === 'super' || m.key === 'hr') document.cookie = `${HOME_VIEW_COOKIE}=${m.key === 'super' ? 'organization' : 'workforce'}; path=/; max-age=${YEAR}; samesite=lax`;
    onContext(m.context);
    document.documentElement.dataset.level = m.myDay ? 'employee' : m.context;
    if (viewChanges) {
      onWorkView(nextView);
      document.documentElement.dataset.view = nextView;
    }
    start(async () => {
      if (viewChanges) {
        const r = await saveExperienceAction({ workView: nextView }, true);
        if (!r.ok) {
          onWorkView(savedView ?? 'workforce');
          document.documentElement.dataset.view = savedView ?? 'workforce';
          return;
        }
      }
      router.push(m.href);
      if (viewChanges) router.refresh();
    });
  }, [current, pending, workView, savedView, onWorkView, onContext, router]);
  return { current, switchTo, pending, sweep };
}

/**
 * The switcher in the header: a segmented control whose coloured pill slides to the chosen option. Each option has its
 * own icon and colour (the Super Workspace's organization, an HR Workspace's people, My Day's sun with the person's
 * avatar). On a phone the options shrink to icons and the chosen one keeps its name.
 */
export function WorkspaceSwitcher({ modes, current, pending, onSwitch, name, photo }: {
  modes: WorkspaceMode[]; current: WorkspaceMode['key'] | null; pending: boolean; onSwitch: (m: WorkspaceMode) => void; name: string; photo?: string | null;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    // The buttons change width after the first paint (web fonts, the avatar, labels shown at wider screens), so the
    // pill follows every size change; a stale pill left the chosen name white on the light track (1 December 2026).
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (wrap.current && ro) {
      ro.observe(wrap.current);
      wrap.current.querySelectorAll('[role="radio"]').forEach((b) => ro.observe(b));
    }
    window.addEventListener('resize', measure);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [current, modes.length]);
  if (modes.length < 2) return null;
  return (
    <div
      ref={wrap}
      role="radiogroup"
      aria-label="Workspace"
      data-testid="workspace-switcher"
      data-mode={current ?? ''}
      className="crew-ws-switch relative flex shrink-0 items-center gap-0.5 rounded-full border border-white/60 bg-gradient-to-b from-white/90 to-bg-subtle/80 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_18px_-8px_rgba(15,23,42,0.35)] dark:border-white/10 dark:from-white/10 dark:to-white/5"
    >
      {pill && current && (
        <span
          aria-hidden
          className={cn('crew-ws-pill pointer-events-none absolute inset-y-1 rounded-full bg-gradient-to-r shadow-[0_8px_20px_-6px_rgba(15,23,42,0.45),inset_0_1px_0_rgba(255,255,255,0.35)]', LOOK[current].pill)}
          style={{ left: pill.left, width: pill.width }}
        />
      )}
      {modes.map((m) => {
        const on = m.key === current;
        const Icon = LOOK[m.key].icon;
        return (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={m.label}
            title={m.myDay ? 'My Day: your own Employee Workspace (attendance, leave, requests, payslips and more)' : m.key === 'super-workspaces' ? 'Workspaces: your HR Workspaces and Employee Workspaces, and what each one gets' : m.key === 'super' ? 'Organization: your company' : 'HR Workspace: your work for the organization'}
            disabled={pending && !on}
            onClick={() => onSwitch(m)}
            data-testid={`workspace-mode-${m.key}`}
            className={cn(
              'relative z-10 flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[0.75rem] font-semibold transition-[color,transform] duration-300 active:scale-95 sm:px-3',
              on ? 'text-white' : 'text-fg-muted hover:text-fg',
            )}
          >
            {m.myDay && on ? (
              <span className="relative">
                <Avatar name={name} src={photo ?? undefined} size={20} className="ring-2 ring-white/70" />
                <Sun className="crew-ws-sun absolute -bottom-1 -right-1 size-3 rounded-full bg-amber-400 p-[1px] text-white" aria-hidden />
              </span>
            ) : (
              <Icon className={cn('size-4 shrink-0 transition-transform duration-300', on && 'scale-110')} aria-hidden />
            )}
            {/* Small phones show icons only (the chosen one with the person's avatar), larger phones the chosen name, and a top
                bar with room (a container query on the header, 4 December 2026) every name. */}
            <span className={cn('whitespace-nowrap', on ? 'hidden min-[420px]:inline' : 'hidden @7xl:inline')}>{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A short coloured sweep over the page while the mode changes, in the colour of the mode chosen (no reload). */
export function ModeSweep({ sweep }: { sweep: { id: number; key: WorkspaceMode['key'] } | null }) {
  if (!sweep) return null;
  return <div key={sweep.id} aria-hidden className="crew-mode-sweep pointer-events-none fixed inset-0 z-[60]" style={{ ['--sweep' as string]: LOOK[sweep.key].sweep }} />;
}

/**
 * The strip at the top of My Day: whose day it is, in which workspace, and the way back to that workspace's dashboard.
 */
export function MyDayBanner({ mode, workspace, name, photo, onReturn, pending }: {
  mode: WorkspaceMode; workspace: WorkspaceMode | undefined; name: string; photo?: string | null; onReturn: () => void; pending: boolean;
}) {
  const ws = 'HR Workspace';
  return (
    <div data-testid="my-day-banner" data-context={mode.context} className="crew-myday-banner relative overflow-hidden border-b border-orange-200/60 bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 px-3 py-2 sm:px-6 dark:border-orange-400/20 dark:from-amber-500/10 dark:via-orange-500/10 dark:to-rose-500/10">
      <div className="mx-auto flex max-w-[1320px] items-center gap-3">
        <span className="relative shrink-0">
          <Avatar name={name} src={photo ?? undefined} size={30} className="ring-2 ring-white shadow-card dark:ring-white/20" />
          <CalendarHeart className="absolute -bottom-1 -right-1 size-4 rounded-full bg-gradient-to-br from-amber-400 to-rose-500 p-0.5 text-white" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[0.8125rem] font-semibold text-fg"><span className="bg-gradient-to-r from-amber-600 to-rose-600 bg-clip-text text-transparent">My Day</span> · {name}</div>
          <div className="truncate text-[0.6875rem] text-fg-muted">Your own Employee Workspace: the same sections every employee gets. Your HR Workspace access is unchanged.</div>
        </div>
        {workspace && (
          <button type="button" onClick={onReturn} disabled={pending} data-testid="my-day-return"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[0.75rem] font-semibold text-fg shadow-card ring-1 ring-border transition hover:-translate-y-px hover:shadow-pop disabled:opacity-60">
            <ArrowLeft className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Back to</span> {ws}
          </button>
        )}
      </div>
    </div>
  );
}
