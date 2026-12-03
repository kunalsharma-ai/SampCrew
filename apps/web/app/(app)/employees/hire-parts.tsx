'use client';
import {
  COMPENSATION_KIND_HELP, COMPENSATION_KIND_LABEL, COMPENSATION_KINDS, compensationShare, compensationTotals, componentKeyFromLabel, componentRuleLabel, CURRENCY_SYMBOL, DEFAULT_COMPENSATION_COMPONENTS, INVITE_DELIVERY,
  INVITE_DELIVERY_LABEL, MONEY_TEXT, fromMinor, moneyLabel, ordinal, payWindowLabel, suggestBreakup, toggleWeeklyOff, toMinor, WEEKDAY_NAMES, WEEKDAY_SHORT, WEEKEND_DAYS, WORK_ARRANGEMENT_LABEL, WORK_ARRANGEMENTS,
  type CompensationComponent, type CompensationKind, type CompensationLineInput, type InviteDelivery, type WorkArrangement,
} from '@crew/contracts';
import { Badge, Button, DatePicker, Field, Input, Select, Switch, cn } from '@crew/ui';
import { Briefcase, Building2, Home, Laptop, Mail, Plus, Sparkles, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';

const KIND_TONE: Record<CompensationKind, string> = { earning: 'bg-accent', variable: 'bg-[#8b5cf6]', benefit: 'bg-success', deduction: 'bg-danger' };

/**
 * The salary breakup on Add Employee (1 December 2026): the company's components with a monthly amount each, the
 * fixed pay, CTC and in-hand salary worked out as HR types, a suggested split from the fixed pay, when the salary starts and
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
  /** The company's components with their rules, for Suggest breakup. */
  components?: readonly CompensationComponent[];
}) {
  const [gross, setGross] = useState('');
  // Fixed pay is usually agreed a year (as on the compensation annexure); the breakup is kept a month.
  const [per, setPer] = useState<'year' | 'month'>('year');
  const monthlyGross = per === 'year' ? fromMinor(Math.round(toMinor(gross) / 12)) : gross;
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
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">Fixed / month</dt><dd className="font-semibold" data-testid="salary-gross">{money(t.grossMonthly)}</dd></div>
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">Variable</dt><dd className="font-semibold">{money(t.variableMonthly)}</dd></div>
            <div><dt className="text-[0.6875rem] uppercase tracking-wide text-white/70">In hand / month</dt><dd className="font-semibold">{money(t.takeHomeMonthly)}</dd></div>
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
        <Field label="Quick start: total fixed pay" hint="Splits it by your company's rules (Settings > Salary components), such as Basic 50% of the fixed pay, HRA 40% of Basic and Special Allowance as the balancing figure. Change any amount after." className="min-w-56 flex-1">
          {(f) => <Input {...f} inputMode="decimal" placeholder={per === 'year' ? `${sym}3,60,000` : `${sym}30,000`} value={gross} onChange={(e) => setGross(e.target.value)} data-testid="salary-gross-input" />}
        </Field>
        <Field label="Per">{(f) => <Select {...f} value={per} onChange={(e) => setPer(e.target.value as 'year' | 'month')} data-testid="salary-gross-per"><option value="year">Year</option><option value="month">Month</option></Select>}</Field>
        <Button type="button" variant="secondary" onClick={() => gross && p.onLines(suggestBreakup(p.lines, monthlyGross, p.components))} disabled={!toMinor(gross)}><Sparkles className="size-3.5" /> Suggest breakup</Button>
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
                <div key={l.key} className="grid grid-cols-[1fr_minmax(7rem,10rem)_3rem] items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 sm:grid-cols-[1fr_minmax(7rem,10rem)_7rem_3rem]">
                  <label htmlFor={`pay-${l.key}`} className="min-w-0 truncate text-[0.8125rem] font-medium text-fg">{l.label}</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-subtle">{sym.trim()}</span>
                    <Input id={`pay-${l.key}`} inputMode="decimal" aria-invalid={bad || undefined} className={cn('pl-8 text-right tabular-nums', bad && 'border-danger')} placeholder="0" value={l.monthly} onChange={(e) => set(l.key, e.target.value)} data-testid={`pay-${l.key}`} />
                  </div>
                  <span className="hidden text-right text-xs tabular-nums text-fg-muted sm:block">{toMinor(l.monthly) > 0 ? `${money(toMinor(l.monthly) * 12)} a year` : ''}</span>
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

/**
 * Office, remote or hybrid, the working days, the Saturday / Sunday weekly off (WO) switches and (hybrid) the days from
 * home. `companyOff`: the weekdays the company gives off every week; until something is changed the person follows it.
 */
export function WorkWeekPicker(p: { arrangement: WorkArrangement; workingDays: number[]; homeDays: number[]; onChange: (v: { arrangement: WorkArrangement; workingDays: number[]; homeDays: number[] }) => void; error?: string; companyOff?: number[] | null; companyLabel?: string | null }) {
  const toggle = (list: number[], d: number) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => a - b));
  const companyOff = p.companyOff ?? [0, 6];
  const companyWeek = [0, 1, 2, 3, 4, 5, 6].filter((d) => !companyOff.includes(d));
  const working = p.workingDays.length ? p.workingDays : companyWeek;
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
        <p className="mb-1.5 text-[0.8125rem] font-medium">Working days <span className="font-normal text-fg-subtle">{p.workingDays.length ? '' : `(follows the company weekly off${p.companyLabel ? `: ${p.companyLabel}` : ''} until you change a day)`}</span></p>
        <div className="flex flex-wrap gap-1.5" data-testid="working-days">
          {WEEKDAY_SHORT.map((label, d) => (
            <button key={label} type="button" aria-pressed={working.includes(d)} onClick={() => p.onChange({ ...p, workingDays: toggleWeeklyOff(p.workingDays, d, working.includes(d), companyOff), homeDays: p.homeDays.filter((x) => x !== d || !working.includes(d)) })}
              className={cn('h-9 w-12 rounded-lg border text-xs font-semibold transition-colors', working.includes(d) ? (p.workingDays.length ? 'border-accent bg-accent text-accent-fg' : 'border-accent/40 bg-accent/10 text-accent') : 'border-border text-fg-muted hover:bg-bg-subtle')}>{label}</button>
          ))}
        </div>
      </div>
      {/* Weekly off (WO) on Saturday and Sunday (3 December 2026): on, the day is marked WO in attendance by itself. */}
      <div className="grid gap-2 rounded-xl border border-border p-3" data-testid="weekly-off-switches">
        <p className="text-[0.8125rem] font-medium">Weekly off (WO)</p>
        {WEEKEND_DAYS.map((d) => {
          const off = !working.includes(d);
          return (
            <div key={d} className="flex items-center justify-between gap-3 text-[0.8125rem]">
              <span>
                <span className="block font-medium text-fg">{WEEKDAY_NAMES[d]}</span>
                <span className="block text-xs text-fg-subtle">{off ? 'Weekly off: attendance is marked WO by itself.' : 'Working day: they check in as usual.'}{(off !== companyOff.includes(d)) ? ' Changed from the company setting.' : ''}</span>
              </span>
              <Switch checked={off} label={`${WEEKDAY_NAMES[d]} weekly off`} testId={`weekly-off-${d}`}
                onChange={(next) => p.onChange({ ...p, workingDays: toggleWeeklyOff(p.workingDays, d, next, companyOff), homeDays: next ? p.homeDays.filter((x) => x !== d) : p.homeDays })} />
            </div>
          );
        })}
        {p.companyLabel && <p className="text-xs text-fg-subtle">Company weekly off: {p.companyLabel}.</p>}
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

const ANNEXURE_SECTIONS: { title: string; kinds: CompensationKind[] }[] = [
  { title: 'Component of Pay (Fixed)', kinds: ['earning'] },
  { title: 'Component of Pay (Variable)', kinds: ['variable', 'benefit'] },
  { title: 'Deduction', kinds: ['deduction'] },
];

/**
 * The salary breakup laid out as the company's Annexure A (Compensation Breakup): each component with how it is
 * worked out and its annual and monthly amount, the total fixed cost to company, the total CTC, the deductions and
 * the in-hand salary a year and a month.
 */
export function CompensationAnnexure({ lines, currency, components, person }: {
  lines: { key: string; label: string; kind: string; monthly: string }[];
  currency: string;
  components?: readonly CompensationComponent[];
  person?: { name: string; joining?: string | null; position?: string | null; department?: string | null };
}) {
  const t = compensationTotals(lines.map((l) => ({ ...l, kind: l.kind as CompensationKind })));
  const money = (minor: number) => moneyLabel(minor, currency);
  const rule = (key: string) => { const c = (components ?? DEFAULT_COMPENSATION_COMPONENTS).find((x) => x.key === key); return c ? componentRuleLabel(c, components ?? DEFAULT_COMPENSATION_COMPONENTS) : null; };
  const Row = ({ label, how, minor, strong }: { label: string; how?: string | null; minor: number; strong?: boolean }) => (
    <tr className={cn('border-t border-border', strong && 'bg-bg-subtle font-semibold')}>
      <td className="px-3 py-1.5">{label}</td>
      <td className="px-3 py-1.5 text-fg-muted">{how ?? ''}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{money(minor * 12)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{money(minor)}</td>
    </tr>
  );
  const section = (sec: (typeof ANNEXURE_SECTIONS)[number]) => {
    const rows = lines.filter((l) => sec.kinds.includes(l.kind as CompensationKind) && toMinor(l.monthly) > 0);
    if (!rows.length && sec.kinds[0] !== 'earning') return null;
    return (
      <tbody key={sec.title}>
        <tr className="border-t border-border text-xs uppercase tracking-wide text-fg-subtle">
          <th scope="col" className="px-3 py-1.5 text-left font-semibold">{sec.title}</th>
          <th scope="col" className="px-3 py-1.5 text-left font-semibold">Calculated as</th>
          <th scope="col" className="px-3 py-1.5 text-right font-semibold">Annual</th>
          <th scope="col" className="px-3 py-1.5 text-right font-semibold">Monthly</th>
        </tr>
        {rows.map((l) => <Row key={l.key} label={l.label} how={rule(l.key)} minor={toMinor(l.monthly)} />)}
        {sec.kinds[0] === 'earning' && <Row label="Total Fixed Cost to Company" how="Sum of all components" minor={t.fixedMonthly} strong />}
      </tbody>
    );
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-border" data-testid="compensation-annexure">
      <div className="border-b border-border bg-bg-subtle px-3 py-2">
        <p className="text-[0.8125rem] font-semibold">Annexure A: Compensation Breakup</p>
        {person && (
          <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-fg-muted sm:grid-cols-4">
            <div><dt className="inline">Full name: </dt><dd className="inline text-fg">{person.name}</dd></div>
            <div><dt className="inline">Date of joining: </dt><dd className="inline text-fg">{person.joining ?? '-'}</dd></div>
            <div><dt className="inline">Job position: </dt><dd className="inline text-fg">{person.position ?? '-'}</dd></div>
            <div><dt className="inline">Department: </dt><dd className="inline text-fg">{person.department ?? '-'}</dd></div>
          </dl>
        )}
      </div>
      <table className="w-full min-w-[32rem] text-[0.8125rem]">
        {ANNEXURE_SECTIONS.slice(0, 2).map(section)}
        <tbody><Row label="Total CTC" how="Fixed + variable pay" minor={t.ctcMonthly} strong /></tbody>
        {section(ANNEXURE_SECTIONS[2]!)}
        <tbody><Row label="In hand Salary" how="Fixed pay less deductions" minor={t.takeHomeMonthly} strong /></tbody>
      </table>
    </div>
  );
}
