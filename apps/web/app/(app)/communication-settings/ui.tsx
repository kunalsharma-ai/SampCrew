'use client';
import type { CommCheck, CommConnectionStatus, CommHealth, CommProblem } from '@crew/contracts';
import { Badge, cn } from '@crew/ui';
import { AlertTriangle, CheckCircle2, CircleDashed, PauseCircle } from 'lucide-react';

/** "5 min ago", "3 h ago", "2 Dec": short times for health and sync columns. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 0) {
    const m = Math.round(-s / 60);
    return m < 60 ? `in ${m} min` : `in ${Math.round(m / 60)} h`;
  }
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function HealthBadge({ status, health, testId }: { status: CommConnectionStatus; health: CommHealth; testId?: string }) {
  if (status === 'suspended') return <Badge tone="warning"><PauseCircle className="size-3.5" aria-hidden /> <span data-testid={testId} data-health="suspended">Suspended</span></Badge>;
  if (status === 'disabled') return <Badge tone="neutral"><PauseCircle className="size-3.5" aria-hidden /> <span data-testid={testId} data-health="disabled">Inactive</span></Badge>;
  if (health === 'ok') return <Badge tone="success"><CheckCircle2 className="size-3.5" aria-hidden /> <span data-testid={testId} data-health="ok">Connected</span></Badge>;
  if (health === 'failed') return <Badge tone="danger"><AlertTriangle className="size-3.5" aria-hidden /> <span data-testid={testId} data-health="failed">Failed</span></Badge>;
  return <Badge tone="neutral"><CircleDashed className="size-3.5" aria-hidden /> <span data-testid={testId} data-health="unknown">Not tested</span></Badge>;
}

/** What is wrong and what to do, in plain words. */
export function Problems({ problems, className }: { problems: CommProblem[]; className?: string }) {
  if (!problems.length) return null;
  return (
    <ul className={cn('space-y-1.5', className)}>
      {problems.map((p) => (
        <li key={p.code + p.title} className="rounded-lg border border-danger/30 bg-danger-subtle/40 px-3 py-2 text-[0.8125rem]" data-testid="comm-problem" data-code={p.code}>
          <span className="font-medium text-danger">{p.title}.</span> <span className="text-fg-muted">{p.fix}</span>
        </li>
      ))}
    </ul>
  );
}

export function CheckLine({ check }: { check: CommCheck | null }) {
  if (!check) return <span className="text-fg-subtle">Not tested yet</span>;
  return (
    <span className={check.ok ? 'text-success' : 'text-danger'} title={check.raw ?? undefined}>
      {check.ok ? 'Test passed' : check.title ?? 'Test failed'} · {ago(check.at)}
    </span>
  );
}

/** A small bar chart (no chart library: plain boxes that scale with the largest value). */
export function Bars({ rows, label }: { rows: { key: string; label: string; values: { value: number; className: string; name: string }[] }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.values.reduce((s, v) => s + v.value, 0)));
  return (
    <div role="img" aria-label={label} className="flex h-36 items-end gap-1.5">
      {rows.map((r) => {
        const total = r.values.reduce((s, v) => s + v.value, 0);
        return (
          <div key={r.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${r.label}: ${r.values.map((v) => `${v.value} ${v.name}`).join(', ')}`}>
            <div className="flex w-full max-w-7 flex-col-reverse overflow-hidden rounded-md bg-bg-subtle" style={{ height: `${Math.max(4, (total / max) * 100)}%` }}>
              {r.values.map((v) => (v.value ? <div key={v.name} className={v.className} style={{ height: `${(v.value / Math.max(1, total)) * 100}%` }} /> : null))}
            </div>
            <span className="truncate text-[0.625rem] text-fg-subtle">{r.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A horizontal share bar (workspaces, providers). */
export function ShareList({ rows }: { rows: { key: string; label: string; value: number; hint?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-fg-muted">Nothing yet.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate">{r.label}</span>
            <span className="tabular-nums text-fg-muted">{r.value}{r.hint ? ` · ${r.hint}` : ''}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg-subtle">
            <div className="h-full rounded-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
