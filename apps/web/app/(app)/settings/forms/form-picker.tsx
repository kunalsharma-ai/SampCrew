'use client';
import { FORM_AREA_LABEL, FORM_AREAS, FORM_LEVEL_LABEL, type FormKey, type FormSummary } from '@crew/contracts';
import { cn, Input, Select } from '@crew/ui';
import { Search } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

const LEVEL_SHORT = { super: 'Super', hr: 'HR', employee: 'Employee' } as const;

/**
 * Every form in SampCrew, grouped by area, with a search box. Choosing one opens it on the right, so it is always clear
 * which form is being set up. Each form says who fills it in and how many fields it has.
 */
export function FormPicker({ forms, current }: { forms: FormSummary[]; current: FormKey }) {
  const [q, setQ] = useState('');
  const router = useRouter();
  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const hit = (f: FormSummary) => !term || `${f.label} ${f.where} ${f.usedBy}`.toLowerCase().includes(term);
    return FORM_AREAS.map((a) => ({ area: a, forms: forms.filter((f) => f.area === a && hit(f)) })).filter((g) => g.forms.length);
  }, [forms, q]);
  return (
    <>
    {/* On a phone or small tablet a list of every form would push the editor far down: one dropdown instead. */}
    <label className="grid gap-1.5 lg:hidden" data-testid="form-picker-compact">
      <span className="text-[0.8125rem] font-medium text-fg">Form to set up</span>
      <Select value={current} onChange={(e) => router.push(`/settings/forms?form=${e.target.value}`)} aria-label="Form to set up">
        {FORM_AREAS.map((a) => {
          const inArea = forms.filter((f) => f.area === a);
          return inArea.length ? <optgroup key={a} label={FORM_AREA_LABEL[a]}>{inArea.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup> : null;
        })}
      </Select>
    </label>
    <nav aria-label="Forms" className="hidden min-w-0 lg:grid content-start gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-1" data-testid="form-picker">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <Input aria-label="Find a form" placeholder={`Find a form (${forms.length} forms)`} value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" data-testid="form-search" />
      </div>
      {groups.map((g) => (
        <div key={g.area} className="grid gap-1.5">
          <div className="px-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-fg-subtle">{FORM_AREA_LABEL[g.area]}</div>
          {g.forms.map((f) => {
            const on = f.key === current;
            return (
              <Link
                key={f.key}
                href={`/settings/forms?form=${f.key}`}
                aria-current={on ? 'page' : undefined}
                data-testid={`form-pick-${f.key}`}
                title={`Filled in by ${f.levels.map((l) => FORM_LEVEL_LABEL[l]).join(', ')}`}
                className={cn(
                  'group grid gap-1 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                  on ? 'border-accent bg-accent-subtle shadow-card' : 'border-border bg-surface hover:border-accent/50 hover:bg-bg-subtle',
                )}
              >
                <span className={cn('truncate text-sm font-medium', on ? 'text-accent' : 'text-fg')}>{f.label}</span>
                <span className="flex flex-wrap items-center gap-1 text-[0.6875rem] text-fg-muted">
                  {f.levels.map((l) => <span key={l} className="rounded-full bg-bg-subtle px-1.5 py-px">{LEVEL_SHORT[l]}</span>)}
                  <span className="ml-auto whitespace-nowrap">{f.builtInFields + f.customFields - f.deletedFields > 0 ? `${f.builtInFields + f.customFields - f.deletedFields} fields` : 'No fields yet'}{f.requiredFields ? ` · ${f.requiredFields} required` : ''}</span>
                </span>
              </Link>
            );
          })}
        </div>
      ))}
      {!groups.length && <p className="px-1 text-[0.8125rem] text-fg-muted">No form matches “{q}”.</p>}
    </nav>
    </>
  );
}
