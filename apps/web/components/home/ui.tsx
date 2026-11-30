'use client';
import { ATTENTION_LABEL, type AttentionLevel, type HomeAction } from '@crew/contracts';
import { AutoHelp, Card, CardHeader, Skeleton, cn } from '@crew/ui';
import { AlertOctagon, AlertTriangle, ArrowRight, BellRing, CheckCircle2, Info, PartyPopper, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useServerNow } from '@/lib/server-clock';

/**
 * Building blocks shared by every level's Home: attention levels shown with an icon and a word (never colour alone),
 * number cards that open the filtered list behind them, the action centre, progress bars and section states.
 */

export const LEVEL_STYLE: Record<AttentionLevel, { icon: typeof Info; text: string; bg: string; bar: string }> = {
  normal: { icon: CheckCircle2, text: 'text-fg-muted', bg: 'bg-bg-subtle', bar: 'bg-fg-subtle' },
  info: { icon: Info, text: 'text-info', bg: 'bg-info-subtle', bar: 'bg-info' },
  attention: { icon: BellRing, text: 'text-accent', bg: 'bg-accent-subtle', bar: 'bg-accent' },
  warning: { icon: AlertTriangle, text: 'text-warning', bg: 'bg-warning-subtle', bar: 'bg-warning' },
  critical: { icon: AlertOctagon, text: 'text-danger', bg: 'bg-danger-subtle', bar: 'bg-danger' },
};

export function LevelIcon({ level, className }: { level: AttentionLevel; className?: string }) {
  const s = LEVEL_STYLE[level];
  const Icon = s.icon;
  return (
    <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', s.bg, s.text, className)} title={ATTENTION_LABEL[level]}>
      <Icon className="size-4" aria-hidden />
      <span className="sr-only">{ATTENTION_LABEL[level]}</span>
    </span>
  );
}

/** A number on a card. With `href` the whole card opens the list behind it, already filtered. */
export function StatCard({ label, value, hint, href, icon, level = 'normal', unit, testId, tone }: {
  label: string; value: number | null; hint?: string; href?: string; icon?: ReactNode; level?: AttentionLevel; unit?: 'percent'; testId?: string;
  /** Colour of the icon tile; defaults to the attention level's. */
  tone?: string;
}) {
  const s = LEVEL_STYLE[level];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[0.75rem] font-medium text-fg-muted">{label}</span>
        {icon && <span className={cn('grid size-8 place-items-center rounded-xl shadow-sm ring-1 ring-black/5', tone ?? cn(s.bg, s.text))} aria-hidden>{icon}</span>}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-[1.625rem] font-bold tabular tracking-tight" data-testid={testId ? `${testId}-value` : undefined}>{value === null ? '—' : unit === 'percent' ? `${value}%` : value.toLocaleString()}</span>
        {level !== 'normal' && value ? <span className={cn('inline-flex items-center gap-0.5 text-[0.6875rem] font-medium', s.text)}><s.icon className="size-3" aria-hidden />{ATTENTION_LABEL[level]}</span> : null}
      </div>
      {hint && <div className="mt-0.5 truncate text-[0.6875rem] text-fg-subtle" title={hint}>{hint}</div>}
    </>
  );
  const cls = 'crew-card relative block overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card transition-[border-color,transform,box-shadow] duration-200 motion-reduce:transition-none before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-gradient-to-r before:from-indigo-500 before:via-violet-500 before:to-teal-400 before:opacity-0 before:transition-opacity hover:before:opacity-100';
  return href ? (
    <Link href={href} className={cn(cls, 'hover:-translate-y-0.5 hover:border-accent hover:shadow-md focus-visible:border-accent')} data-testid={testId} title={hint ? `${label}: ${hint}` : label}>{body}</Link>
  ) : <div className={cls} data-testid={testId}>{body}</div>;
}

export function Progress({ value, label, className, barClass }: { value: number | null; label: string; className?: string; barClass?: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-bg-subtle', className)} role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full bg-accent transition-[width] duration-700 motion-reduce:transition-none', barClass)} style={{ width: `${v}%` }} />
    </div>
  );
}

/** What needs the person, most urgent first; each row opens the page that resolves it. */
export function ActionCenter({ actions, title = 'Action required', description, limit = 8, testId = 'action-center' }: { actions: HomeAction[]; title?: string; description?: string; limit?: number; testId?: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? actions : actions.slice(0, limit);
  return (
    <Card data-testid={testId}>
      <CardHeader title={title} description={description ?? (actions.length ? `${actions.length} item${actions.length === 1 ? '' : 's'} for you` : undefined)} />
      {actions.length === 0 ? (
        <Empty icon={<PartyPopper className="size-5" />} title="No pending actions" text="You're all caught up." />
      ) : (
        <ul className="grid grid-cols-1 gap-1.5 px-3 pb-3">
          {shown.map((a) => (
            <li key={a.key}>
              <Link href={a.href} className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-bg-subtle" data-testid={`action-${a.key}`}>
                <LevelIcon level={a.level} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-medium">{a.title}</span>
                  {a.detail && <span className="block truncate text-[0.6875rem] text-fg-subtle">{a.detail}</span>}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[0.75rem] font-medium text-accent">{a.cta}<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
              </Link>
            </li>
          ))}
          {actions.length > limit && (
            <li><button type="button" className="px-2 py-1 text-[0.75rem] font-medium text-accent hover:underline" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${actions.length}`}</button></li>
          )}
        </ul>
      )}
    </Card>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 place-items-center gap-1 px-5 pb-6 pt-2 text-center">
      {icon && <span className="mb-1 grid size-10 place-items-center rounded-full bg-success-subtle text-success" aria-hidden>{icon}</span>}
      <div className="text-[0.8125rem] font-medium">{title}</div>
      {text && <div className="text-[0.75rem] text-fg-subtle">{text}</div>}
      {action}
    </div>
  );
}

/** A section whose data did not load: a plain sentence and a retry, never a raw error. */
export function SectionError({ title, what }: { title: string; what: string }) {
  const router = useRouter();
  return (
    <Card role="alert">
      <CardHeader title={title} />
      <div className="flex flex-wrap items-center gap-3 px-5 pb-5 text-[0.8125rem] text-fg-muted">
        <AlertTriangle className="size-4 text-warning" aria-hidden />
        <span className="flex-1">{what} couldn&apos;t be loaded.</span>
        <button type="button" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" onClick={() => router.refresh()}><RefreshCw className="size-3.5" aria-hidden />Try again</button>
      </div>
    </Card>
  );
}

export function SectionSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <Card className={cn('p-5', className)} aria-busy="true" aria-label="Loading">
      <Skeleton className="mb-4 h-4 w-40" />
      <div className="grid grid-cols-1 gap-3">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
    </Card>
  );
}

export function StatSkeletonRow({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <Skeleton key={i} className="h-[5.5rem] rounded-xl" />)}
    </div>
  );
}

/** Daily bars with a hover tooltip per day, for attendance trends. */
export function DailyBars({ days, label, height = 120, onPick }: {
  days: { date: string; value: number | null; detail: string }[]; label: string; height?: number; onPick?: (date: string) => void;
}) {
  const max = Math.max(100, ...days.map((d) => d.value ?? 0));
  return (
    <figure className="m-0">
      <div className="flex items-end gap-[3px]" style={{ height }} role="group" aria-label={label}>
        {days.map((d) => {
          const h = d.value === null ? 4 : Math.max(4, (d.value / max) * height);
          const tone = d.value === null ? 'bg-bg-subtle' : d.value >= 90 ? 'bg-success' : d.value >= 75 ? 'bg-accent' : 'bg-warning';
          return (
            <button
              key={d.date}
              type="button"
              title={`${d.date}: ${d.detail}`}
              aria-label={`${d.date}: ${d.detail}`}
              onClick={() => onPick?.(d.date)}
              className={cn('group relative flex-1 rounded-t transition-opacity hover:opacity-80', tone)}
              style={{ height: h }}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[0.625rem] text-fg-subtle tabular"><span>{days[0]?.date.slice(5)}</span><span>{days.at(-1)?.date.slice(5)}</span></div>
    </figure>
  );
}

/** Greeting for the time of day, the date and a clock that ticks (rendered from the server's time first). */
export function HomeHeader({ name, level, workspace, timeZone, renderedAt, children, hero = false, stats }: {
  name: string; level: string; workspace: string; timeZone: string; renderedAt: number; children?: ReactNode;
  /** The Super and HR Workspace dashboards (30 November 2026): a hero banner with the live clock and today's numbers. */
  hero?: boolean;
  stats?: { label: string; value: string | number; href?: string }[];
}) {
  const now = useServerNow(renderedAt, hero ? 1000 : 30_000);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const date = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(now));
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(now));
  const seconds = new Intl.DateTimeFormat('en-GB', { timeZone, second: '2-digit' }).format(new Date(now)).padStart(2, '0');
  if (hero) {
    return (
      <div className="md-rise relative mb-5 overflow-hidden rounded-3xl p-5 text-white shadow-pop sm:p-6" style={{ background: 'linear-gradient(125deg, #312e81 0%, #4f46e5 38%, #7c3aed 70%, #0f766e 100%)' }} data-testid="home-header" data-variant="hero">
        <span aria-hidden className="md-float absolute -right-16 -top-20 size-64 rounded-full bg-fuchsia-400/25 blur-3xl" />
        <span aria-hidden className="absolute -bottom-24 left-10 size-56 rounded-full bg-teal-300/20 blur-3xl" />
        <svg aria-hidden className="absolute inset-0 size-full opacity-[0.08]" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="home-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="white" strokeWidth="1" /></pattern></defs><rect width="100%" height="100%" fill="url(#home-grid)" /></svg>
        <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[0.6875rem] font-semibold uppercase tracking-wide backdrop-blur" data-testid="home-level">{level}</span>
            <div className="mt-2 flex items-center gap-1.5">
              <h1 id="home-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{greeting}, {name}</h1>
              <AutoHelp kind="page" describedBy="home-title" />
            </div>
            <p className="mt-1 text-sm text-white/85">{workspace} · <span suppressHydrationWarning>{date}</span></p>
            {stats && stats.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2" data-testid="home-hero-stats">
                {stats.map((x) => {
                  const body = <><span className="text-lg font-bold tabular">{x.value}</span><span className="text-[0.6875rem] text-white/80">{x.label}</span></>;
                  const cls = 'flex min-w-24 flex-col rounded-xl bg-white/12 px-3 py-2 ring-1 ring-white/20 backdrop-blur transition-colors';
                  return x.href ? <Link key={x.label} href={x.href} className={cn(cls, 'hover:bg-white/20')}>{body}</Link> : <div key={x.label} className={cls}>{body}</div>;
                })}
              </div>
            )}
          </div>
          <div className="flex flex-col items-stretch gap-3 lg:items-end">
            <div className="rounded-2xl bg-white/12 px-5 py-3 text-center ring-1 ring-white/25 backdrop-blur" data-testid="home-clock">
              <div className="font-bold tabular tracking-tight"><span className="text-3xl sm:text-4xl" suppressHydrationWarning>{time}</span><span className="ml-1 text-sm text-white/75" suppressHydrationWarning>{seconds}s</span></div>
              <div className="text-[0.6875rem] text-white/70">{timeZone.replaceAll('_', ' ')}</div>
            </div>
            {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between animate-fade-in" data-testid="home-header">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h1 id="home-title" className="crew-hero-title text-2xl font-semibold tracking-tight text-fg"><span aria-hidden>👋 </span>{greeting}, <span className="crew-gradient-text">{name}</span></h1>
          <AutoHelp kind="page" describedBy="home-title" />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
          <span className="font-medium text-fg" data-testid="home-level">{level}</span>
          <span aria-hidden>•</span><span>{workspace}</span>
          <span aria-hidden>•</span><span suppressHydrationWarning>{date}</span>
          <span aria-hidden>•</span><span className="tabular" suppressHydrationWarning>{time}</span>
        </p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export const relative = (iso: string | null, now = Date.now()) => {
  if (!iso) return '';
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86_400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

export const shortDate = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
