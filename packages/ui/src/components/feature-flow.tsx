'use client';
import { FLOW_LEVEL_LABEL, FLOW_OWNER_LABEL, type FeatureFlowRow, type FeatureFlowTrace, type FlowCell, type FlowLevel, type FlowOwner } from '@crew/contracts';
import { Check, ChevronDown, ChevronRight, Lock, Search, X } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { cn } from '../cn';
import { Input } from './form';
import { Badge } from './surface';

/**
 * Feature flow (17 December 2026): one board for every module and page at every level, used by the Console (one
 * company) and the Super Workspace. Each cell says On, or Off and who keeps it off; clicking it opens the trace.
 */

const OWNER_TONE: Record<FlowOwner, string> = {
  console: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  super: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  hr: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
};
const LEVEL_DOT: Record<FlowLevel | 'console', string> = { console: 'bg-violet-500', super: 'bg-sky-500', hr: 'bg-amber-500', employee: 'bg-emerald-500' };

export function OwnerChip({ owner, className }: { owner: FlowOwner; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap', OWNER_TONE[owner], className)}>{FLOW_OWNER_LABEL[owner]}</span>;
}

/** Console → Super Workspace → HR Workspace → Employee Workspace, with how many modules and pages each level has. */
export function FlowLadder({ rows, levels, className }: { rows: readonly FeatureFlowRow[]; levels: readonly FlowLevel[]; className?: string }) {
  const steps: { key: FlowLevel | 'console'; label: string; on: number }[] = [
    { key: 'console', label: 'Console Admin', on: rows.length },
    ...levels.map((l) => ({ key: l, label: FLOW_LEVEL_LABEL[l], on: rows.filter((r) => r.levels[l].on).length })),
  ];
  return (
    <ol className={cn('grid gap-2 sm:grid-cols-2 lg:flex lg:items-stretch', className)} aria-label="How features reach each level" data-testid="flow-ladder">
      {steps.map((s, i) => (
        <Fragment key={s.key}>
          <li className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-3 shadow-card">
            <span className={cn('size-2.5 shrink-0 rounded-full', LEVEL_DOT[s.key])} aria-hidden />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{s.label}</span>
              <span className="block text-xs text-fg-muted">{s.key === 'console' ? `${s.on} modules and pages` : `${s.on} of ${rows.length} reach it`}</span>
            </span>
          </li>
          {i < steps.length - 1 && <li aria-hidden className="hidden items-center text-fg-subtle lg:flex"><ChevronRight className="size-4" /></li>}
        </Fragment>
      ))}
    </ol>
  );
}

function Cell({ cell, onClick, label }: { cell: FlowCell; onClick?: () => void; label: string }) {
  const body = cell.on ? (
    <span className="inline-flex items-center gap-1 text-success"><Check className="size-3.5" aria-hidden /> On</span>
  ) : (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <span className="inline-flex items-center gap-1 font-medium text-danger"><X className="size-3.5" aria-hidden /> Off</span>
      {cell.blockedBy && <span className="max-w-full truncate text-[0.6875rem] text-fg-muted">{cell.blockedBy.label}</span>}
    </span>
  );
  if (!onClick) return <div className="px-2 py-1.5 text-xs">{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-label={`${label}: ${cell.on ? 'on' : `off, ${cell.blockedBy?.label ?? ''}`}. Show why`}
      className="w-full min-w-0 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-bg-subtle focus-visible:outline-2 focus-visible:outline-accent">
      {body}
    </button>
  );
}

export type FlowFilter = 'all' | 'off' | 'fixable' | 'locked';
const FILTERS: { key: FlowFilter; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'off', label: 'Off somewhere' },
  { key: 'fixable', label: 'Can be turned on here' },
  { key: 'locked', label: 'Locked by Console' },
];

/**
 * The board: modules (with their pages folded in), a column per level, search and filters. `extra` adds a cell of
 * the caller's own before the levels (the Console's switches and badges).
 */
export function FeatureFlowBoard({ rows, levels, onOpen, extra, extraLabel, toolbar, testId = 'feature-flow' }: {
  rows: readonly FeatureFlowRow[];
  levels: readonly FlowLevel[];
  onOpen?: (row: FeatureFlowRow, level: FlowLevel) => void;
  extra?: (row: FeatureFlowRow) => ReactNode;
  extraLabel?: string;
  toolbar?: ReactNode;
  testId?: string;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<FlowFilter>('all');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const match = (r: FeatureFlowRow) => {
    if (q && !`${r.name} ${r.defaultName} ${r.module}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'off') return levels.some((l) => !r.levels[l].on);
    if (filter === 'fixable') return levels.some((l) => r.levels[l].fixable);
    if (filter === 'locked') return r.locked;
    return true;
  };
  const groups = useMemo(() => {
    const modules = rows.filter((r) => !r.parent);
    return modules.map((m) => ({ m, pages: rows.filter((r) => r.parent === m.key) }))
      .filter((g) => match(g.m) || g.pages.some(match));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, filter, levels]);
  const searching = Boolean(q) || filter !== 'all';
  const cols = `minmax(12rem,2fr)${extra ? ' minmax(9rem,1.2fr)' : ''}${' minmax(6.5rem,1fr)'.repeat(levels.length)}`;
  const line = (r: FeatureFlowRow, child: boolean) => (
    <div key={r.key} role="row" className={cn('grid items-center gap-2 border-t border-border px-3 py-1.5', child && 'bg-bg-subtle/40')} style={{ gridTemplateColumns: cols }} data-testid={`${testId}-row-${r.key}`}>
      <div role="rowheader" className={cn('flex min-w-0 items-center gap-2', child && 'pl-6')}>
        {!child && (
          <button type="button" className="rounded p-0.5 text-fg-muted hover:bg-bg-subtle" aria-expanded={open.has(r.key) || searching}
            aria-label={`${open.has(r.key) ? 'Fold' : 'Show'} the pages of ${r.name}`}
            onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })}>
            {open.has(r.key) || searching ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
        )}
        <span className="min-w-0">
          <span className={cn('block truncate text-sm', !child && 'font-semibold')}>{r.name}</span>
          {r.name !== r.defaultName && <span className="block truncate text-[0.6875rem] text-fg-muted">SampCrew name: {r.defaultName}</span>}
          {r.description && <span className="block truncate text-[0.6875rem] text-fg-muted">{r.description}</span>}
        </span>
        {r.locked && <Badge tone="accent" className="shrink-0"><Lock className="size-3" aria-hidden /> Locked</Badge>}
        {r.core && !child && <Badge className="shrink-0">Always on</Badge>}
      </div>
      {extra && <div role="cell" className="min-w-0">{extra(r)}</div>}
      {levels.map((l) => <div role="cell" key={l} className="min-w-0"><Cell cell={r.levels[l]} label={`${r.name}, ${FLOW_LEVEL_LABEL[l]}`} onClick={onOpen ? () => onOpen(r, l) : undefined} /></div>)}
    </div>
  );
  return (
    <div className="grid gap-3" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search modules and pages" aria-label="Search modules and pages" className="pl-8" data-testid={`${testId}-search`} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} data-testid={`${testId}-filter-${f.key}`}
              className={cn('rounded-full border px-2.5 py-1 text-xs', filter === f.key ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:text-fg')}>{f.label}</button>
          ))}
        </div>
        {toolbar && <div className="ml-auto flex flex-wrap items-center gap-2">{toolbar}</div>}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
        <div role="table" aria-label="Modules and pages at each level" className="min-w-[40rem]">
          <div role="row" className="grid gap-2 px-3 py-2 text-[0.6875rem] font-semibold tracking-wide text-fg-muted uppercase" style={{ gridTemplateColumns: cols }}>
            <span role="columnheader">Module or page</span>
            {extra && <span role="columnheader">{extraLabel ?? 'Console'}</span>}
            {levels.map((l) => <span role="columnheader" key={l} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', LEVEL_DOT[l])} aria-hidden />{FLOW_LEVEL_LABEL[l]}</span>)}
          </div>
          {groups.length === 0 && <p className="border-t border-border px-3 py-6 text-center text-sm text-fg-muted">Nothing matches.</p>}
          {groups.map(({ m, pages }) => (
            <Fragment key={m.key}>
              {line(m, false)}
              {(open.has(m.key) || searching) && pages.filter((p) => !searching || match(p) || match(m)).map((p) => line(p, true))}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Every setting a feature passes on its way to a level, in order, with who owns it. */
export function FlowTraceSteps({ trace, linkFor }: { trace: FeatureFlowTrace; linkFor?: (href: string, label: string) => ReactNode }) {
  return (
    <ol className="relative grid gap-0" data-testid="flow-trace">
      {trace.gates.map((g, i) => (
        <li key={g.key} className="relative flex gap-3 pb-3" data-testid={`flow-gate-${g.key}`} data-on={g.on}>
          {i < trace.gates.length - 1 && <span aria-hidden className="absolute top-6 bottom-0 left-[0.6875rem] w-px bg-border" />}
          <span className={cn('relative z-[1] mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full', g.on ? 'bg-success-subtle text-success' : g.soft ? 'bg-warning-subtle text-warning' : 'bg-danger-subtle text-danger')} aria-hidden>
            {g.on ? <Check className="size-3.5" /> : <X className="size-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium">{g.label}</span>
              <OwnerChip owner={g.owner} />
              <span className="sr-only">{g.on ? 'on' : 'off'}</span>
            </div>
            {!g.on && g.why && <p className="mt-0.5 text-xs text-fg-muted">{g.why}</p>}
            {!g.on && g.href && linkFor && <div className="mt-1 text-xs">{linkFor(g.href, 'Open this setting')}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
