'use client';
import {
  COMPENSATION_KIND_HELP, COMPENSATION_KIND_LABEL, COMPENSATION_KINDS, compensationShare, compensationTotals, componentKeyFromLabel, CURRENCY_SYMBOL, INVITE_DELIVERY,
  INVITE_DELIVERY_LABEL, MONEY_TEXT, moneyLabel, ordinal, payWindowLabel, suggestBreakup, toMinor, WEEKDAY_SHORT, WORK_ARRANGEMENT_LABEL, WORK_ARRANGEMENTS,
  type CompensationKind, type CompensationLineInput, type InviteDelivery, type WorkArrangement,
} from '@crew/contracts';
import { Badge, Button, DatePicker, Field, Input, Select, cn } from '@crew/ui';
import { Briefcase, Building2, Home, Laptop, Mail, Plus, Sparkles, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';

const KIND_TONE: Record<CompensationKind, string> = { earning: 'bg-accent', variable: 'bg-[#8b5cf6]', benefit: 'bg-success', deduction: 'bg-danger' };

/**
 * The salary breakup on Add Employee (1 December 2026): the company's components with a monthly amount each, the
 * gross, CTC and take-home worked out as HR types, a suggested split from a monthly gross, when the salary starts and
 * the days of the month it is credited.
 */
export function SalaryBreakupEditor(p: {
  currency: string;
  lines: CompensationLineInput[];
  onLines: (l: CompensationLineInput[]) => void;
  effectiveFrom: string;
  onEffectiveFrom: (d: string) => void;
  payDayFrom: number;
  payDayTo: number;
  onPayDays: (from: number, to: number) => void;
  joining: string;
  errors: Record<string, string>;
  canSetUp: boolean;
}) {
  const [gross, setGross] = useState('');
  const [adding, setAdding] = useState<{ label: string; kind: CompensationKind } | null>(null);
  const t = compensationTotals(p.lines);
  const sym = CURRENCY_SYMBOL[p.currency] ?? `${p.currency} `;
  const money = (minor: number) => moneyLabel(minor, p.currency);
  const set = (key: string, monthly: string) => p.onLines(p.lines.map((l) => (l.key === key ? { ...l, monthly } : l)));
  const any = p.lines.some((l) => toMinor(l.monthly) > 0);
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <div className="grid gap-4 sm:col-span-2" data-testid="salary-breakup">
      <div className="relative overflow-hidden rounded-2xl p-5 text-white shadow-pop" style={{ background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 55%, #db2777 100%)' }}>
        <div className="absolute -right-10 -top-10 size-40 rounded-full bg-white/10" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-white/80"><Wallet className="size-3.5" /> Total CTC a year</p>
            <p className="mt-1 text-3xl font-bold tracking-tight" data-testid="salary-ctc-annual">{money(t.ctcAnnual)}</p>
            <p className="mt-1 text-xs text-white/80">{money(t.ctcMonthly)} a month, fixed + variable + benefits</p>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-right text-sm">
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">Gross / month</dt><dd className="font-semibold" data-testid="salary-gross">{money(t.grossMonthly)}</dd></div>
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">Variable</dt><dd className="font-semibold">{money(t.variableMonthly)}</dd></div>
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">Take-home</dt><dd className="font-semibold">{money(t.takeHomeMonthly)}</dd></div>
          </dl>
        </div>
        {any && (
          <div className="relative mt-4 flex h-2 overflow-hidden rounded-full bg-white/20" aria-hidden>
            {p.lines.filter((l) => l.kind !== 'deduction' && toMinor(l.monthly) > 0).map((l) => (
              <span key={l.key} className="h-full border-r border-white/40 bg-white/80 last:border-0" style={{ width: `${compensationShare(l, t)}%`, opacity: 0.45 + (compensationShare(l, t) / 200) }} title={`${l.label}: ${compensationShare(l, t)}%`} />
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-border p-3">
        <Field label="Quick start: monthly gross" hint="Splits it as Basic 50%, HRA 40% of Basic and Special Allowance the rest. Change any amount after." className="min-w-56 flex-1">
          {(f) => <Input {...f} inputMode="decimal" placeholder={`${sym}50,000`} value={gross} onChange={(e) => setGross(e.target.value)} data-testid="salary-gross-input" />}
        </Field>
        <Button type="button" variant="secondary" onClick={() => gross && p.onLines(suggestBreakup(p.lines, gross))} disabled={!toMinor(gross)}><Sparkles className="size-3.5" /> Suggest breakup</Button>
      </div>

      {COMPENSATION_KINDS.map((kind) => {
        const rows = p.lines.filter((l) => l.kind === kind);
        if (!rows.length) return null;
        return (
          <fieldset key={kind} className="grid gap-2">
            <legend className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
              <span className={cn('size-2 rounded-full', KIND_TONE[kind])} aria-hidden />{COMPENSATION_KIND_LABEL[kind]}
              <span className="font-normal normal-case tracking-normal text-fg-subtle">· {COMPENSATION_KIND_HELP[kind]}</span>
            </legend>
            {rows.map((l) => {
              const bad = l.monthly && !MONEY_TEXT.test(l.monthly.replace(/[,\s]/g, ''));
              return (
                <div key={l.key} className="grid grid-cols-[1fr_minmax(7rem,10rem)_3rem] items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2">
                  <label htmlFor={`pay-${l.key}`} className="min-w-0 truncate text-[0.8125rem] font-medium text-fg">{l.label}</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-subtle">{sym.trim()}</span>
                    <Input id={`pay-${l.key}`} inputMode="decimal" aria-invalid={bad || undefined} className={cn('pl-8 text-right tabular-nums', bad && 'border-danger')} placeholder="0" value={l.monthly} onChange={(e) => set(l.key, e.target.value)} data-testid={`pay-${l.key}`} />
                  </div>
                  <span className="text-right text-xs tabular-nums text-fg-subtle">{toMinor(l.monthly) > 0 ? `${compensationShare(l, t)}%` : ''}</span>
                </div>
              );
            })}
          </fieldset>
        );
      })}
      {adding ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Component name" className="min-w-48 flex-1">{(f) => <Input {...f} autoFocus maxLength={60} placeholder="e.g. Shift allowance" value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} />}</Field>
          <Field label="Counts as">{(f) => <Select {...f} value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as CompensationKind })}>{COMPENSATION_KINDS.map((k) => <option key={k} value={k}>{COMPENSATION_KIND_LABEL[k]}</option>)}</Select>}</Field>
          <Button type="button" onClick={() => {
            const label = adding.label.trim();
            const key = componentKeyFromLabel(label);
            if (label.length < 2 || p.lines.some((l) => l.key === key)) return;
            p.onLines([...p.lines, { key, label, kind: adding.kind, monthly: '' }]);
            setAdding(null);
          }}>Add</Button>
          <Button type="button" variant="ghost" onClick={() => setAdding(null)}>Cancel</Button>
        </div>
      ) : (
        <p className="flex flex-wrap items-center gap-3 text-xs">
          <button type="button" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" onClick={() => setAdding({ label: '', kind: 'earning' })}><Plus className="size-3.5" /> Add a component for this person</button>
          {p.lines.some((l) => !l.monthly) && <button type="button" className="inline-flex items-center gap-1 text-fg-subtle hover:text-danger" onClick={() => p.onLines(p.lines.filter((l) => l.monthly))}><Trash2 className="size-3.5" /> Hide empty components</button>}
          {p.canSetUp && <a href="/settings/compensation" target="_blank" className="text-fg-subtle hover:text-accent hover:underline">Set up the company&apos;s salary components</a>}
        </p>
      )}
      {p.errors.compensation && <p className="text-xs text-danger" role="alert">{p.errors.compensation}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Salary effective from" error={p.errors['compensation.effectiveFrom']} hint={p.effectiveFrom ? undefined : 'Left empty: the joining date'}>
          {(f) => <DatePicker {...f} value={p.effectiveFrom} onChange={p.onEffectiveFrom} min={p.joining || undefined} calendarLabel="Choose the date the salary starts" />}
        </Field>
        <Field label="Paid from" hint={payWindowLabel(p.payDayFrom, p.payDayTo)}>
          {(f) => <Select {...f} value={String(p.payDayFrom)} onChange={(e) => { const from = Number(e.target.value); p.onPayDays(from, Math.max(from, p.payDayTo)); }}>{days.map((d) => <option key={d} value={d}>{ordinal(d)} of the month</option>)}</Select>}
        </Field>
        <Field label="Paid by">
          {(f) => <Select {...f} value={String(p.payDayTo)} onChange={(e) => p.onPayDays(p.payDayFrom, Number(e.target.value))}>{days.filter((d) => d >= p.payDayFrom).map((d) => <option key={d} value={d}>{ordinal(d)} of the month</option>)}</Select>}
        </Field>
      </div>
    </div>
  );
}

/** What is wrong with a breakup, or null (the same rules the API applies). */
export function breakupError(lines: CompensationLineInput[], effectiveFrom: string, joining: string): Record<string, string> {
  const e: Record<string, string> = {};
  const filled = lines.filter((l) => l.monthly.trim());
  if (!filled.length) return e;
  const bad = filled.find((l) => !MONEY_TEXT.test(l.monthly.replace(/[,\s]/g, '')));
  if (bad) { e.compensation = `${bad.label}: enter an amount such as 25000 or 25000.50`; return e; }
  const t = compensationTotals(filled);
  if (t.grossMonthly <= 0) e.compensation = 'Enter at least one fixed earning, such as Basic Pay';
  else if (t.deductionsMonthly > t.grossMonthly) e.compensation = 'Deductions are more than the gross salary';
  if (effectiveFrom && joining && effectiveFrom < joining) e['compensation.effectiveFrom'] = `The salary cannot start before the joining date (${joining})`;
  return e;
}

const ARR_ICON: Record<WorkArrangement, typeof Building2> = { office: Building2, remote: Laptop, hybrid: Home };
const ARR_HELP: Record<WorkArrangement, string> = { office: 'Works from the office every working day.', remote: 'Works from home every working day.', hybrid: 'Some days at the office, some from home.' };

/** Office, remote or hybrid, the working days and (hybrid) the days from home. */
export function WorkWeekPicker(p: { arrangement: WorkArrangement; workingDays: number[]; homeDays: number[]; onChange: (v: { arrangement: WorkArrangement; workingDays: number[]; homeDays: number[] }) => void; error?: string }) {
  const toggle = (list: number[], d: number) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => a - b));
  const working = p.workingDays.length ? p.workingDays : [1, 2, 3, 4, 5];
  return (
    <div className="grid gap-3 sm:col-span-2" data-testid="work-week">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Where they work">
        {WORK_ARRANGEMENTS.map((a) => {
          const Icon = ARR_ICON[a];
          return (
            <label key={a} className={cn('flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-[0.8125rem] transition-colors', p.arrangement === a ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-border hover:bg-bg-subtle')}>
              <input type="radio" name="arrangement" value={a} checked={p.arrangement === a} onChange={() => p.onChange({ ...p, arrangement: a, homeDays: a === 'hybrid' ? p.homeDays : [] })} className="sr-only" />
              <Icon className={cn('mt-0.5 size-4', p.arrangement === a ? 'text-accent' : 'text-fg-subtle')} aria-hidden />
              <span><span className="block font-medium text-fg">{WORK_ARRANGEMENT_LABEL[a]}</span><span className="block text-xs text-fg-subtle">{ARR_HELP[a]}</span></span>
            </label>
          );
        })}
      </div>
      <div>
        <p className="mb-1.5 text-[0.8125rem] font-medium">Working days <span className="font-normal text-fg-subtle">{p.workingDays.length ? '' : '(the location\'s weekly offs apply until you pick days)'}</span></p>
        <div className="flex flex-wrap gap-1.5" data-testid="working-days">
          {WEEKDAY_SHORT.map((label, d) => (
            <button key={label} type="button" aria-pressed={working.includes(d) && p.workingDays.length > 0} onClick={() => p.onChange({ ...p, workingDays: toggle(p.workingDays.length ? p.workingDays : [1, 2, 3, 4, 5], d), homeDays: p.homeDays.filter((x) => x !== d || !working.includes(d)) })}
              className={cn('h-9 w-12 rounded-lg border text-xs font-semibold transition-colors', p.workingDays.includes(d) ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:bg-bg-subtle')}>{label}</button>
          ))}
        </div>
      </div>
      {p.arrangement === 'hybrid' && (
        <div>
          <p className="mb-1.5 text-[0.8125rem] font-medium">Days from home</p>
          <div className="flex flex-wrap gap-1.5" data-testid="home-days">
            {working.map((d) => (
              <button key={d} type="button" aria-pressed={p.homeDays.includes(d)} onClick={() => p.onChange({ ...p, homeDays: toggle(p.homeDays, d) })}
                className={cn('h-9 w-12 rounded-lg border text-xs font-semibold transition-colors', p.homeDays.includes(d) ? 'border-success bg-success text-white' : 'border-border text-fg-muted hover:bg-bg-subtle')}>{WEEKDAY_SHORT[d]}</button>
            ))}
          </div>
        </div>
      )}
      {p.error && <p className="text-xs text-danger" role="alert">{p.error}</p>}
    </div>
  );
}

/** Where the welcome email goes. */
export function DeliveryChoice(p: { value: InviteDelivery; onChange: (v: InviteDelivery) => void; workEmail: string; personalEmail: string; error?: string }) {
  const to: Record<InviteDelivery, string> = { work: p.workEmail || 'their work email', personal: p.personalEmail || 'no personal email yet', both: [p.workEmail, p.personalEmail].filter(Boolean).join(' and ') || 'both emails' };
  return (
    <fieldset className="grid gap-2" data-testid="invite-delivery">
      <legend className="mb-1 text-[0.8125rem] font-medium">Send the welcome email to</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {INVITE_DELIVERY.map((d) => (
          <label key={d} className={cn('flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-[0.8125rem]', p.value === d ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-border hover:bg-bg-subtle', d !== 'work' && !p.personalEmail && 'opacity-60')}>
            <input type="radio" name="deliverTo" value={d} checked={p.value === d} onChange={() => p.onChange(d)} className="mt-0.5 accent-[var(--accent)]" />
            <span className="min-w-0"><span className="block font-medium text-fg">{INVITE_DELIVERY_LABEL[d]}</span><span className="block truncate text-xs text-fg-subtle">{to[d]}</span></span>
          </label>
        ))}
      </div>
      {p.error && <p className="text-xs text-danger" role="alert">{p.error}</p>}
    </fieldset>
  );
}

/** One section of the review: a title with an edit link and its facts. */
export function ReviewCard({ title, icon: Icon = Briefcase, onEdit, rows, testId }: { title: string; icon?: typeof Mail; onEdit: () => void; rows: [string, string | null | undefined][]; testId?: string }) {
  const shown = rows.filter(([, v]) => v);
  return (
    <section className="rounded-xl border border-border bg-surface p-4" data-testid={testId}>
      <header className="mb-2 flex items-center justify-between">
        <h4 className="flex items-center gap-2 text-[0.8125rem] font-semibold"><Icon className="size-4 text-accent" aria-hidden /> {title}</h4>
        <button type="button" className="text-xs font-medium text-accent hover:underline" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}>Edit</button>
      </header>
      {shown.length ? (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[0.8125rem] sm:grid-cols-2">
          {shown.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-fg-subtle">{k}</dt><dd className="truncate text-fg" title={v ?? ''}>{v}</dd></div>)}
        </dl>
      ) : <p className="text-xs text-fg-subtle">Nothing entered.</p>}
    </section>
  );
}

export { Badge };
