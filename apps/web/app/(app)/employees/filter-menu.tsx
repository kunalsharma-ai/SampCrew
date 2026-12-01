'use client';
import type { EmployeeFilterDropdownView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { Building2, Check, ChevronDown, Layers, Search, UserCheck, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const ICON = { staff: UserCheck, department: Building2, workspace: Layers } as const;

/**
 * One Employees list filter (staff status, department or workspace, 1 December 2026): a button that names the choice and
 * how many people match, and a panel listing every option with its count. Counts follow the other two filters.
 */
export function FilterMenu({ dropdown, counts, value, onChange }: {
  dropdown: EmployeeFilterDropdownView;
  counts: Record<string, number> | undefined;
  /** The option chosen ("all": everyone). */
  value: string;
  onChange: (optionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const options = dropdown.options.filter((o) => !o.hidden);
  const chosen = value === 'all' ? null : options.find((o) => o.id === value) ?? null;
  const Icon = ICON[dropdown.key];
  const isDefault = value === dropdown.defaultOptionId || (dropdown.defaultOptionId !== 'all' && !options.some((o) => o.id === dropdown.defaultOptionId) && value === 'all');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? options.filter((o) => o.label.toLowerCase().includes(needle) || (o.description ?? '').toLowerCase().includes(needle)) : options;
  }, [options, q]);
  // Options that follow a department or HR Workspace are listed under their own heading.
  const own = shown.filter((o) => !o.auto);
  const auto = shown.filter((o) => o.auto);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pick = (id: string) => {
    setOpen(false);
    setQ('');
    if (id !== value) onChange(id);
  };
  const count = (id: string) => counts?.[id];
  const row = (id: string, label: string, description?: string) => {
    const n = count(id);
    const on = id === value;
    return (
      <button
        key={id}
        type="button"
        role="option"
        aria-selected={on}
        data-option={id}
        onClick={() => pick(id)}
        className={cn(
          'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-sunken focus-visible:bg-surface-sunken focus-visible:outline-none',
          on && 'bg-accent/10 hover:bg-accent/15',
        )}
      >
        <Check className={cn('mt-0.5 size-4 shrink-0 text-accent', !on && 'invisible')} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[0.8125rem] font-medium', n === 0 && !on ? 'text-fg-subtle' : 'text-fg')}>{label}</span>
          {description && <span className="block truncate text-xs text-fg-subtle">{description}</span>}
        </span>
        {n !== undefined && (
          <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', on ? 'bg-accent text-accent-fg' : n === 0 ? 'bg-surface-sunken text-fg-subtle' : 'bg-surface-sunken text-fg-muted')} data-count={id}>
            {n}
          </span>
        )}
      </button>
    );
  };

  return (
    <div ref={box} className="relative" data-testid={`filter-${dropdown.key}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${dropdown.label}: ${chosen?.label ?? dropdown.allLabel}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-11 w-full items-center gap-2.5 rounded-lg border px-3 text-left transition-colors sm:w-auto sm:min-w-48 sm:max-w-72',
          isDefault ? 'border-border bg-surface text-fg hover:bg-surface-sunken' : 'border-accent/50 bg-accent/10 text-fg hover:bg-accent/15',
        )}
      >
        <Icon className={cn('size-4 shrink-0', isDefault ? 'text-fg-subtle' : 'text-accent')} aria-hidden />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[0.6875rem] font-medium uppercase tracking-wide text-fg-subtle">{dropdown.label}</span>
          <span className="block truncate text-[0.8125rem] font-semibold">{chosen?.label ?? dropdown.allLabel}</span>
        </span>
        {count(value) !== undefined && <span className="shrink-0 rounded-full bg-surface-sunken px-1.5 text-xs font-semibold tabular-nums text-fg-muted" data-testid={`filter-${dropdown.key}-count`}>{count(value)}</span>}
        <ChevronDown className={cn('size-4 shrink-0 text-fg-subtle transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-50 mt-2 w-[min(21rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface-raised p-1.5 shadow-pop animate-fade-in" role="listbox" aria-label={dropdown.label} data-testid={`filter-${dropdown.key}-menu`}>
            <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{dropdown.label}</span>
              {!isDefault && (
                <button type="button" className="flex items-center gap-1 text-xs font-medium text-accent hover:underline" onClick={() => pick(dropdown.defaultOptionId)}>
                  <X className="size-3" aria-hidden /> Reset
                </button>
              )}
            </div>
            {options.length > 8 && (
              <div className="relative px-1 pb-1.5">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 -mt-[3px] text-fg-subtle" aria-hidden />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={`Find ${dropdown.label.toLowerCase()}`}
                  aria-label={`Find ${dropdown.label.toLowerCase()}`}
                  className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-2 text-[0.8125rem] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
                />
              </div>
            )}
            <div className="max-h-[min(24rem,60vh)] overflow-y-auto">
              {!q && row('all', dropdown.allLabel)}
              {!q && shown.length > 0 && <div className="mx-2.5 my-1 border-t border-border" />}
              {own.map((o) => row(o.id, o.label, o.description))}
              {auto.length > 0 && (
                <>
                  <div className="px-2.5 pb-1 pt-2 text-xs font-semibold text-fg-subtle">{dropdown.key === 'department' ? 'Departments' : 'HR Workspaces'}</div>
                  {auto.map((o) => row(o.id, o.label, o.description))}
                </>
              )}
              {!shown.length && <p className="px-2.5 py-3 text-[0.8125rem] text-fg-subtle">Nothing matches “{q}”.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
