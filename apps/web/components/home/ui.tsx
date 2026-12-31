'use client';
import { ATTENTION_LABEL, type AttentionLevel, type HomeAction } from '@crew/contracts';
import { AutoHelp, Card, CardHeader, Skeleton, cn } from '@crew/ui';
import { AlertOctagon, AlertTriangle, ArrowRight, BellRing, CheckCircle2, Info, PartyPopper, RefreshCw } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useServerNow } from '@/lib/server-clock';
import { useDeviceTimeZone } from '@/lib/device-time';
import type { MoodCount } from './moods';

export type { MoodCount } from './moods';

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
export function StatCard({ label, value, hint, href, icon, level = 'normal', unit, testId, tone, color, emoji }: {
  label: string; value: number | null; hint?: string; href?: string; icon?: ReactNode; level?: AttentionLevel; unit?: 'percent'; testId?: string;
  /** Colour of the icon tile; defaults to the attention level's. */
  tone?: string;
  /** The card's own colour (30 November 2026): a tinted card with a glossy icon tile, so each number stands apart. */
  color?: string;
  /** A small mood face beside the number (late = worried ...). */
  emoji?: string;
}) {
  const s = LEVEL_STYLE[level];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[0.75rem] font-medium text-fg-muted">{label}</span>
        {icon && <span className={cn('grid size-8 place-items-center rounded-xl shadow-sm ring-1 ring-black/5', color ? 'dash-tile-icon' : (tone ?? cn(s.bg, s.text)))} aria-hidden>{icon}</span>}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-[1.625rem] font-bold tabular tracking-tight" data-testid={testId ? `${testId}-value` : undefined}>{value === null ? '—' : <CountUp value={value} suffix={unit === 'percent' ? '%' : ''} />}</span>
        {emoji && value ? <span className="dash-pop text-lg" aria-hidden>{emoji}</span> : null}
        {level !== 'normal' && value ? <span className={cn('inline-flex items-center gap-0.5 text-[0.6875rem] font-medium', s.text)}><s.icon className="size-3" aria-hidden />{ATTENTION_LABEL[level]}</span> : null}
      </div>
      {hint && <div className="mt-0.5 truncate text-[0.6875rem] text-fg-subtle" title={hint}>{hint}</div>}
    </>
  );
  const cls = 'crew-card relative block overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card transition-[border-color,transform,box-shadow] duration-200 motion-reduce:transition-none before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-gradient-to-r before:from-indigo-500 before:via-violet-500 before:to-teal-400 before:opacity-0 before:transition-opacity hover:before:opacity-100';
  const style = color ? ({ '--tile': color } as CSSProperties) : undefined;
  const all = cn(cls, color && 'dash-tile md-rise');
  return href ? (
    <Link href={href} className={cn(all, 'hover:-translate-y-0.5 hover:border-accent hover:shadow-md focus-visible:border-accent')} style={style} data-testid={testId} title={hint ? `${label}: ${hint}` : label}>{body}</Link>
  ) : <div className={all} style={style} data-testid={testId}>{body}</div>;
}

/** A number that counts up when it first shows (the final value is rendered on the server, so nothing jumps without script). */
export function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (!Number.isFinite(value) || value <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setShown(value); return; }
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      setShown(Math.round(value * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    setShown(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString()}{suffix}</>;
}

/** A glossy, bobbing "3D" ball with an emoji in it. A worried face also wobbles. */
export function MoodOrb({ emoji, color, size = 56, worry = false, label, className }: { emoji: string; color: string; size?: number; worry?: boolean; label?: string; className?: string }) {
  return (
    <span className={cn('dash-orb shrink-0', className)} data-worry={worry ? 'true' : undefined} style={{ '--orb': color, '--orb-glow': `${color}99`, width: size, height: size, fontSize: size * 0.52 } as CSSProperties} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span>{emoji}</span>
    </span>
  );
}


/** The look of each level's dashboard banner: its own colours, emoji and decoration, never a copy of another level's. */
export const HERO_THEMES = {
  super: { background: 'radial-gradient(120% 140% at 100% 0%, rgba(180,83,9,0.9) 0%, transparent 42%), linear-gradient(130deg, #0b1027 0%, #1e1b4b 40%, #3730a3 75%, #7c3aed 100%)', orb: '#f59e0b', emoji: '👑', decor: ['🏢', '🌍', '📈', '✨'], blob: 'bg-amber-700/30', chip: 'bg-black/20 ring-amber-200/30' },
  hr: { background: 'radial-gradient(120% 140% at 0% 100%, rgba(63,98,18,0.9) 0%, transparent 38%), linear-gradient(125deg, #064e3b 0%, #047857 35%, #0f766e 68%, #0e7490 100%)', orb: '#10b981', emoji: '🤝', decor: ['🧑‍💼', '📋', '🌱', '💬'], blob: 'bg-emerald-950/40', chip: 'bg-black/20 ring-emerald-100/30' },
} as const;
export type HeroTheme = keyof typeof HERO_THEMES;

/** Today's mood of the team: a face per kind of day, with how many people have it. Late is worried, leaving early concerned. */
export function MoodStrip({ moods, dark = false }: { moods: MoodCount[]; dark?: boolean }) {
  if (!moods.length) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="mood-strip" aria-label="Today's team mood">
      {moods.map((m, i) => {
        const body = (
          <>
            <span className="dash-pop text-xl leading-none" style={{ animationDelay: `${i * 80}ms` }} aria-hidden>{m.emoji}</span>
            <span className="flex flex-col leading-tight"><span className="text-base font-bold tabular">{m.count}</span><span className={cn('text-[0.6875rem]', dark ? 'text-white/95' : 'text-fg-muted')}>{m.label}</span></span>
          </>
        );
        const cls = cn('flex items-center gap-2 rounded-xl px-3 py-1.5 ring-1 backdrop-blur transition-transform hover:-translate-y-0.5', dark ? 'bg-black/20 ring-white/20' : 'bg-surface ring-border');
        return m.href ? <Link key={m.key} href={m.href} className={cls} data-testid={`mood-${m.key}`}>{body}</Link> : <div key={m.key} className={cls} data-testid={`mood-${m.key}`}>{body}</div>;
      })}
    </div>
  );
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
export function HomeHeader({ name, level, workspace, timeZone: workspaceZone, renderedAt, children, hero = false, stats, theme = 'hr', moods }: {
  name: string; level: string; workspace: string; timeZone: string; renderedAt: number; children?: ReactNode;
  /** The Super and HR Workspace dashboards (30 November 2026): a hero banner with the live clock and today's numbers. */
  hero?: boolean;
  stats?: { label: string; value: string | number; href?: string }[];
  /** Whose dashboard: the Super Workspace's (royal indigo and gold) or an HR Workspace's (emerald and teal). */
  theme?: HeroTheme;
  /** Today's team mood faces. */
  moods?: MoodCount[];
}) {
  const now = useServerNow(renderedAt, hero ? 1000 : 30_000);
  // The clock and greeting follow the viewer's device zone (the workspace's on the first render).
  const timeZone = useDeviceTimeZone(workspaceZone);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const date = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(now));
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(now));
  const seconds = new Intl.DateTimeFormat('en-GB', { timeZone, second: '2-digit' }).format(new Date(now)).padStart(2, '0');
  if (hero) {
    const th = HERO_THEMES[theme];
    return (
      <div className="md-rise relative mb-5 overflow-hidden rounded-3xl p-5 text-white shadow-pop sm:p-6" style={{ background: th.background }} data-testid="home-header" data-variant="hero" data-theme={theme}>
        <span aria-hidden className={cn('dash-drift absolute -right-16 -top-20 size-64 rounded-full blur-3xl', th.blob)} />
        <span aria-hidden className="dash-drift absolute -bottom-24 left-10 size-56 rounded-full bg-black/10 blur-3xl" style={{ animationDelay: '-4s' }} />
        {th.decor.map((e, i) => (
          <span key={e} aria-hidden className="md-float pointer-events-none absolute hidden text-2xl opacity-80 xl:block" style={{ right: `${26 + i * 6}%`, top: i % 2 ? '4%' : '11%', animationDelay: `${i * -1.3}s`, filter: 'drop-shadow(0 6px 6px rgba(0,0,0,0.3))' }}>{e}</span>
        ))}
        <svg aria-hidden className="absolute inset-0 size-full opacity-[0.08]" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="home-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="white" strokeWidth="1" /></pattern></defs><rect width="100%" height="100%" fill="url(#home-grid)" /></svg>
        <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex min-w-0 gap-4">
            <MoodOrb emoji={th.emoji} color={th.orb} size={72} className="mt-1 hidden sm:grid" />
            <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-2.5 py-1 text-[0.6875rem] font-semibold uppercase tracking-wide backdrop-blur" data-testid="home-level">{level}</span>
            <div className="mt-2 flex items-center gap-1.5">
              <h1 id="home-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{greeting}, {name}</h1>
              <AutoHelp kind="page" describedBy="home-title" />
            </div>
            <p className="mt-1 text-sm text-white/95">{workspace} · <span suppressHydrationWarning>{date}</span></p>
            {stats && stats.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2" data-testid="home-hero-stats">
                {stats.map((x) => {
                  const body = <><span className="text-lg font-bold tabular">{x.value}</span><span className="text-[0.6875rem] text-white/95">{x.label}</span></>;
                  const cls = cn('dash-shine flex min-w-24 flex-col rounded-xl px-3 py-2 ring-1 backdrop-blur transition-colors', th.chip);
                  return x.href ? <Link key={x.label} href={x.href} className={cn(cls, 'hover:bg-white/20')}>{body}</Link> : <div key={x.label} className={cls}>{body}</div>;
                })}
              </div>
            )}
            {moods && moods.length > 0 && <div className="mt-3"><MoodStrip moods={moods} dark /></div>}
            </div>
          </div>
          <div className="flex flex-col items-stretch gap-3 lg:items-end">
            <div className="rounded-2xl bg-black/20 px-5 py-3 text-center ring-1 ring-white/25 backdrop-blur" data-testid="home-clock">
              <div className="font-bold tabular tracking-tight"><span className="text-3xl sm:text-4xl" suppressHydrationWarning>{time}</span><span className="ml-1 text-sm text-white/95" suppressHydrationWarning>{seconds}s</span></div>
              <div className="text-[0.6875rem] text-white/90" data-testid="home-clock-zone">{timeZone.replaceAll('_', ' ')}</div>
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
