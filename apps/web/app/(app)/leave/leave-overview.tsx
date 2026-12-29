import { cn } from '@crew/ui';
import { CalendarCheck2, CalendarClock, CalendarRange, Hourglass, Layers3 } from 'lucide-react';
import type { LeaveMineType } from '@/lib/types';

// Leave Management (30 November 2026, Kunal's spec): the totals strip and a card per leave type. Pending days are shown
// on their own and are never taken off what remains: only approved leave is used.

const n = (v: string | null | undefined) => Number(v ?? 0) || 0;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ''));

export function leaveTotals(types: LeaveMineType[]) {
  const tracked = types.filter((t) => t.tracked);
  const allocated = tracked.reduce((s, t) => s + n(t.assigned), 0);
  const used = types.reduce((s, t) => s + n(t.used), 0);
  const trackedUsed = tracked.reduce((s, t) => s + n(t.used), 0);
  const pending = types.reduce((s, t) => s + n(t.pending), 0);
  return { allocated, used, remaining: allocated - trackedUsed, pending, types: types.length };
}

const TILES = [
  { key: 'allocated', label: 'Allocated', hint: 'days given to you this year', icon: Layers3, tone: 'from-indigo-500 to-violet-500' },
  { key: 'used', label: 'Used', hint: 'approved days taken or booked', icon: CalendarCheck2, tone: 'from-sky-500 to-cyan-500' },
  { key: 'remaining', label: 'Remaining', hint: 'allocated minus used', icon: CalendarRange, tone: 'from-emerald-500 to-teal-500' },
  { key: 'pending', label: 'Pending', hint: 'waiting for approval, not deducted', icon: Hourglass, tone: 'from-amber-500 to-orange-500' },
] as const;

export function LeaveTotals({ types, year }: { types: LeaveMineType[]; year: number }) {
  const t = leaveTotals(types);
  return (
    <section aria-label={`Leave totals for ${year}`} className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="leave-totals">
      {TILES.map((x) => {
        const Icon = x.icon;
        return (
          <div key={x.key} className="relative overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid={`leave-total-${x.key}`}>
            <span aria-hidden className={cn('absolute -right-8 -top-8 size-24 rounded-full bg-gradient-to-br opacity-20 blur-xl', x.tone)} />
            <span className="relative flex items-center justify-between">
              <span className={cn('inline-flex size-9 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-card', x.tone)}><Icon className="size-5" /></span>
              <span className="text-2xl font-bold tabular" data-testid="leave-total-value">{fmt(t[x.key])}</span>
            </span>
            <span className="relative mt-2 block text-[0.8125rem] font-semibold text-fg">{x.label}</span>
            <span className="relative block text-[0.6875rem] text-fg-subtle">{x.hint}</span>
          </div>
        );
      })}
    </section>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.6875rem] text-fg-subtle">{label}</dt>
      <dd className={cn('tabular text-fg', strong ? 'text-lg font-bold' : 'text-[0.8125rem] font-medium')}>{value}</dd>
    </div>
  );
}

/** One card per leave type: entitlement, used, approved still to come, pending, available, carry forward and expiry. */
export function LeaveTypeCards({ types }: { types: LeaveMineType[] }) {
  if (!types.length) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="leave-balances">
      {types.map((t) => {
        const entitlement = n(t.assigned);
        const used = n(t.used);
        const pending = n(t.pending);
        const remaining = entitlement - used;
        const usedPct = t.tracked && entitlement > 0 ? Math.min(100, (used / entitlement) * 100) : 0;
        const pendPct = t.tracked && entitlement > 0 ? Math.min(100 - usedPct, (pending / entitlement) * 100) : 0;
        const carry = Number(t.policy.carryForwardMax) > 0 ? `Up to ${t.policy.carryForwardMax} days` : 'None';
        const expiry = Number(t.policy.carryForwardMax) > 0 ? (t.policy.carriedExpiryMonths ? `${t.policy.carriedExpiryMonths} months after carry forward` : 'Does not expire') : '—';
        return (
          <article key={t.leaveTypeId} className="relative overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="leave-type-card" data-code={t.code}>
            <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: t.color }} />
            <header className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 truncate text-[0.9375rem] font-semibold text-fg"><span className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />{t.name}</h3>
                <p className="mt-0.5 text-[0.6875rem] text-fg-subtle">{t.code} · {t.paid ? 'Paid' : 'Unpaid'}{t.allowHalfDay ? ' · half days allowed' : ''}</p>
              </div>
              {t.tracked ? (
                <div className="text-right">
                  <div className="text-2xl font-bold tabular" style={{ color: t.color }} data-testid="leave-type-remaining">{fmt(remaining)}</div>
                  <div className="text-[0.6875rem] text-fg-subtle">days left</div>
                </div>
              ) : (
                t.quotaFree
                  ? <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning" data-testid="quota-free">No quota needed · loss of pay</span>
                  : <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[0.6875rem] font-semibold text-fg-muted" data-testid="not-assigned">Not Assigned</span>
              )}
            </header>
            {t.tracked && (
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={`${fmt(used)} of ${fmt(entitlement)} days used, ${fmt(pending)} pending`}>
                <span className="h-full" style={{ width: `${usedPct}%`, background: t.color }} />
                <span className="h-full opacity-40" style={{ width: `${pendPct}%`, background: t.color }} />
              </div>
            )}
            <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2">
              <Stat label="Entitlement" value={t.tracked ? fmt(entitlement) : '—'} />
              <Stat label="Used" value={fmt(used)} />
              <Stat label="Approved ahead" value={fmt(n(t.upcomingApproved))} />
              <Stat label="Pending" value={fmt(pending)} />
              <Stat label="Available" value={t.tracked ? fmt(remaining) : '—'} strong />
              <Stat label="Carry forward" value={carry} />
            </dl>
            <p className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-fg-subtle"><CalendarClock className="size-3.5" /> Carried days expire: {expiry}</p>
          </article>
        );
      })}
    </div>
  );
}
