import { POLICY_ACK_STATUS_INFO, POLICY_CATEGORY_INFO, type PolicyAckStatus, type PolicyCategory } from '@crew/contracts';
import { cn } from '@crew/ui';
import { Building2, HeartHandshake, IndianRupee, Scale, Settings2, type LucideIcon } from 'lucide-react';

/**
 * Shared look of HR Policies: glossy "3D" category tiles (a gradient with a light top edge and a coloured shadow),
 * status chips and a compliance ring. Plain server-safe components, used by every tab.
 */
export const CATEGORY_ICON: Record<PolicyCategory, LucideIcon> = {
  monetary: IndianRupee, non_monetary: HeartHandshake, statutory: Scale, department: Building2, operational: Settings2,
};

const GRADIENT: Record<string, string> = {
  emerald: 'from-emerald-400 via-emerald-500 to-teal-700 shadow-emerald-500/40',
  violet: 'from-violet-400 via-violet-500 to-purple-700 shadow-violet-500/40',
  amber: 'from-amber-300 via-orange-400 to-orange-600 shadow-orange-500/40',
  sky: 'from-sky-400 via-sky-500 to-blue-700 shadow-sky-500/40',
  rose: 'from-rose-400 via-rose-500 to-pink-700 shadow-rose-500/40',
  red: 'from-red-400 via-red-500 to-red-700 shadow-red-500/40',
  slate: 'from-slate-400 via-slate-500 to-slate-700 shadow-slate-500/40',
};
export const gradientOf = (tone: string) => GRADIENT[tone] ?? GRADIENT.slate!;

/** A glossy tile with an icon: the category's colour, lit from the top. */
export function Tile3D({ icon: Icon, tone, size = 'md', className }: { icon: LucideIcon; tone: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = size === 'lg' ? 'size-14 rounded-2xl' : size === 'sm' ? 'size-8 rounded-lg' : 'size-11 rounded-xl';
  const ic = size === 'lg' ? 'size-7' : size === 'sm' ? 'size-4' : 'size-5';
  return (
    <span aria-hidden className={cn('relative inline-flex shrink-0 items-center justify-center bg-gradient-to-br text-white shadow-lg ring-1 ring-inset ring-white/25', box, gradientOf(tone), className)}>
      <span className="absolute inset-x-1 top-0.5 h-1/2 rounded-[inherit] bg-gradient-to-b from-white/45 to-white/0" />
      <Icon className={cn('relative drop-shadow-[0_2px_2px_rgba(0,0,0,0.25)]', ic)} strokeWidth={2.2} />
    </span>
  );
}

export function CategoryTile({ category, size }: { category: PolicyCategory; size?: 'sm' | 'md' | 'lg' }) {
  return <Tile3D icon={CATEGORY_ICON[category]} tone={POLICY_CATEGORY_INFO[category].tone} size={size} />;
}

const CHIP: Record<string, string> = {
  emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-200',
  amber: 'bg-amber-50 text-amber-900 ring-amber-600/25 dark:bg-amber-500/15 dark:text-amber-200',
  sky: 'bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-200',
  rose: 'bg-rose-50 text-rose-800 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-200',
  red: 'bg-red-50 text-red-800 ring-red-600/20 dark:bg-red-500/15 dark:text-red-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/20 dark:text-slate-200',
  violet: 'bg-violet-50 text-violet-800 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-200',
};
export const chipClass = (tone: string) => cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ring-1 ring-inset whitespace-nowrap', CHIP[tone] ?? CHIP.slate);

export function AckChip({ status, className }: { status: PolicyAckStatus; className?: string }) {
  const i = POLICY_ACK_STATUS_INFO[status];
  return <span className={cn(chipClass(i.tone), className)} data-status={status}><span className="size-1.5 rounded-full bg-current" />{i.label}</span>;
}

export function Chip({ tone, children, className }: { tone: string; children: React.ReactNode; className?: string }) {
  return <span className={cn(chipClass(tone), className)}>{children}</span>;
}

/** A compliance ring: the share acknowledged, in the middle in large type. */
export function Ring({ percent, size = 112, label = 'acknowledged', light }: { percent: number; size?: number; label?: string; light?: boolean }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${p}% ${label}`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className={light ? 'stroke-white/25' : 'stroke-bg-subtle'} />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * p) / 100}
          className={light ? 'stroke-white' : p >= 80 ? 'stroke-emerald-500' : p >= 50 ? 'stroke-amber-500' : 'stroke-rose-500'} style={{ transition: 'stroke-dashoffset 900ms ease' }} />
      </svg>
      <span className="relative text-center leading-none">
        <span className={cn('block font-bold tabular', size >= 100 ? 'text-2xl' : 'text-base', light ? 'text-white' : 'text-fg')}>{p}%</span>
        {size >= 100 && <span className={cn('mt-1 block text-[0.625rem] font-medium uppercase tracking-wide', light ? 'text-white/80' : 'text-fg-muted')}>{label}</span>}
      </span>
    </div>
  );
}

/** A thin bar with the share acknowledged. */
export function Bar({ percent }: { percent: number }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle" aria-hidden>
      <span className={cn('block h-full rounded-full', p >= 80 ? 'bg-emerald-500' : p >= 50 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${p}%` }} />
    </span>
  );
}

export const fmtDay = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export const fmtTime = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
export const fmtSeconds = (s: number | null | undefined) => (s == null ? '' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
