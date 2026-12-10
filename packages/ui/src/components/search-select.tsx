'use client';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '../cn';
import { inputControlClass } from './form';

export interface SearchOption {
  value: string;
  label: string;
  /** A second line, such as "Haryana, India" under a city. */
  detail?: string;
}

export interface SearchSelectProps {
  id?: string;
  value: string;
  /** The text shown for the value when it is not among the options (a value saved before the list existed). */
  valueLabel?: string;
  options: SearchOption[];
  onChange: (value: string, option: SearchOption | null) => void;
  /** Called with what the person types: for lists searched on the server. Without it the options are filtered here. */
  onQuery?: (q: string) => void;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  /** Shown when nothing matches. */
  emptyText?: string;
  /** An extra choice at the end of the list, such as "Not in the list". */
  footer?: { label: string; onSelect: () => void };
  /** Allow "None" to clear the value. */
  clearable?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  required?: boolean;
  testId?: string;
  /** Show at most this many matches (long lists stay quick). */
  limit?: number;
}

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * A dropdown you can type in to find a choice in a long list (countries, states, cities). Only listed choices can be
 * picked; arrow keys move, Enter picks, Escape closes. Accessible as an ARIA combobox.
 */
export function SearchSelect({ id, value, valueLabel, options, onChange, onQuery, placeholder, disabled, loading, emptyText = 'Nothing matches', footer, clearable, required, testId, limit = 200, ...aria }: SearchSelectProps) {
  const ownId = useId();
  const inputId = id ?? ownId;
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value) ?? null;
  const shownText = selected?.label ?? (value ? valueLabel ?? value : '');

  const matches = useMemo(() => {
    if (onQuery || !q.trim()) return options.slice(0, limit);
    const k = fold(q.trim());
    const starts = options.filter((o) => fold(o.label).startsWith(k));
    const has = options.filter((o) => !fold(o.label).startsWith(k) && (fold(o.label).includes(k) || fold(o.detail ?? '').includes(k)));
    return [...starts, ...has].slice(0, limit);
  }, [options, q, onQuery, limit]);
  const items: (SearchOption | 'clear' | 'footer')[] = [...(clearable && value ? (['clear'] as const) : []), ...matches, ...(footer ? (['footer'] as const) : [])];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { setActive(0); }, [q, open]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (item: SearchOption | 'clear' | 'footer' | undefined) => {
    if (!item) return;
    if (item === 'footer') footer?.onSelect();
    else if (item === 'clear') onChange('', null);
    else onChange(item.value, item);
    setOpen(false);
    setQ('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { if (open) { e.preventDefault(); pick(items[active]); } }
    else if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false); setQ(''); } }
    else if (e.key === 'Tab') { setOpen(false); setQ(''); }
  };

  return (
    <div ref={wrap} className="relative" data-testid={testId}>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={cn(inputControlClass, 'h-9 pr-8', !open && !shownText && 'placeholder:text-fg-subtle')}
        placeholder={open ? 'Type to search' : placeholder}
        value={open ? q : shownText}
        disabled={disabled}
        required={required}
        aria-invalid={aria['aria-invalid']}
        aria-describedby={aria['aria-describedby']}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); onQuery?.(e.target.value); }}
        onKeyDown={onKey}
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle">
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
      </span>
      {open && !disabled && (
        <ul id={listId} ref={listRef} role="listbox" className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-surface py-1 text-sm shadow-lg">
          {items.length === 0 || (matches.length === 0 && !loading) ? (
            <li className="px-3 py-2 text-fg-subtle">{loading ? 'Loading…' : onQuery && q.trim().length < 2 ? 'Type at least 2 letters' : emptyText}</li>
          ) : null}
          {items.map((it, i) => {
            const isFooter = it === 'footer';
            const isClear = it === 'clear';
            const label = isFooter ? footer!.label : isClear ? 'None' : it.label;
            const isSel = !isFooter && !isClear && it.value === value;
            return (
              <li
                key={isFooter ? '__footer' : isClear ? '__clear' : `${it.value}|${it.detail ?? ''}`}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={isSel}
                className={cn('flex cursor-pointer items-start gap-2 px-3 py-1.5', i === active && 'bg-accent/10', isFooter && 'border-t border-border text-accent', isClear && 'text-fg-muted')}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(it); }}
              >
                <span className="mt-0.5 size-4 shrink-0">{isSel && <Check className="size-4 text-accent" aria-hidden />}</span>
                <span className="min-w-0">
                  <span className="block truncate">{label}</span>
                  {!isFooter && !isClear && it.detail && <span className="block truncate text-xs text-fg-subtle">{it.detail}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
