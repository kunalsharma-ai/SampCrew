import type { SalaryStatement, StatementLine } from '@crew/contracts';
import { Alert, Badge, Card, CardBody, CardHeader, cn } from '@crew/ui';
import { CalendarCheck, CalendarClock, Landmark, Mail, ReceiptText, TrendingDown, Wallet } from 'lucide-react';
import Link from '@/components/app-link';
import type { ReactNode } from 'react';
import type { MonthView, PersonSalary } from './types';

/** "26400.00" -> "₹26,400" (paise shown only when there are any), Indian grouping; other currencies get their code. */
export function money(v: string | null | undefined, currency = 'INR', opts: { paise?: boolean } = {}) {
  if (v === null || v === undefined || v === '') return '–';
  const neg = v.startsWith('-');
  const [w, f = '00'] = v.replace('-', '').split('.');
  const whole = currency === 'INR' ? w!.replace(/(\d)(?=(\d\d)+\d$)/g, '$1,') : w!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = f.padEnd(2, '0').slice(0, 2);
  const sym = currency === 'INR' ? '₹' : `${currency} `;
  return `${neg ? '-' : ''}${sym}${whole}${opts.paise || frac !== '00' ? `.${frac}` : ''}`;
}

export const dateLabel = (d: string | null | undefined) => {
  if (!d) return '–';
  const dt = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const PAYMENT_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = { pending: 'neutral', processing: 'info', paid: 'success', on_hold: 'warning' };
export const CYCLE_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  calculated: 'info', hr_review: 'warning', accounts_review: 'warning', approval: 'warning', finalised: 'success', payment_processing: 'info', paid: 'success', estimate: 'neutral', on_hold: 'danger',
};
export const EMAIL_LABEL: Record<string, string> = { not_sent: 'Not sent', sending: 'Sending', sent: 'Sent', failed: 'Failed', skipped: 'Not sent (email off)' };
export const EMAIL_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = { not_sent: 'neutral', sending: 'info', sent: 'success', failed: 'danger', skipped: 'warning' };

/** Months as chips: the selected one highlighted, calculated months marked. */
export function MonthChips({ months, selected, href }: { months: { month: string; label: string; calculated: boolean }[]; selected: string; href: (m: string) => string }) {
  return (
    <nav aria-label="Months" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-testid="salary-months">
      {months.slice(0, 14).map((m) => (
        <Link
          key={m.month}
          href={href(m.month)}
          aria-current={m.month === selected ? 'page' : undefined}
          className={cn(
            'shrink-0 rounded-full border px-3 py-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors',
            m.month === selected ? 'border-accent bg-accent text-accent-fg' : 'border-border bg-surface text-fg-muted hover:border-accent/50 hover:text-fg',
          )}
        >
          {m.label}
          {m.calculated && m.month !== selected && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-success align-middle" aria-label="calculated" />}
        </Link>
      ))}
    </nav>
  );
}

function Tile({ label, value, hint, icon, tone = 'accent' }: { label: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; tone?: 'accent' | 'success' | 'danger' | 'info' }) {
  const tones = { accent: 'bg-accent-subtle text-accent', success: 'bg-success-subtle text-success', danger: 'bg-danger-subtle text-danger', info: 'bg-info-subtle text-info' };
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between gap-2 text-[0.8125rem] text-fg-muted">
        <span>{label}</span>
        <span className={cn('flex size-8 items-center justify-center rounded-lg [&_svg]:size-4', tones[tone])} aria-hidden>{icon}</span>
      </div>
      <div className="mt-1.5 text-[1.5rem] font-semibold tracking-tight tabular-nums text-fg">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-fg-subtle">{hint}</div>}
    </div>
  );
}

/** The month at a glance: net pay up front on a red band (the colours of the company slip), with the status and the date. */
export function SalaryHero({ person, view }: { person: PersonSalary['employee']; view: MonthView }) {
  const s = view.statement;
  const cur = s?.currency ?? 'INR';
  return (
    <div className="overflow-hidden rounded-2xl border border-border shadow-card" data-testid="salary-hero">
      <div className="relative bg-[linear-gradient(120deg,#8B0000,#C00000_55%,#e0473f)] px-5 py-5 text-white sm:px-7 sm:py-6">
        <div className="pointer-events-none absolute -right-10 -top-14 size-48 rounded-full bg-white/10" aria-hidden />
        <div className="pointer-events-none absolute -bottom-20 right-24 size-40 rounded-full bg-white/5" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-[0.14em] text-white/75">{view.live ? 'Estimated net pay' : 'Net pay'} · {view.monthLabel}</div>
            <div className="mt-1 text-[2.25rem] font-semibold leading-tight tracking-tight tabular-nums sm:text-[2.75rem]" data-testid="salary-net">{s ? money(s.totals.net, cur) : '–'}</div>
            {s && <div className="mt-1 max-w-xl text-[0.8125rem] text-white/80">{s.netInWords}</div>}
          </div>
          <div className="grid gap-1.5 text-right text-[0.8125rem]">
            <span className="inline-flex items-center justify-end gap-1.5 rounded-full bg-white/15 px-3 py-1 font-medium backdrop-blur">
              <CalendarClock className="size-3.5" aria-hidden />
              {view.paymentStatus === 'paid' && view.paidOn ? `Paid on ${dateLabel(view.paidOn)}` : view.payDate ? `Payment on ${dateLabel(view.payDate)}` : 'Payment date not set'}
            </span>
            <span className="text-white/80">{view.cycleStatusLabel ?? ''}{view.payslipNumber ? ` · ${view.payslipNumber}` : ''}</span>
          </div>
        </div>
      </div>
      <div className="grid gap-3 bg-bg-subtle/40 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Gross pay" value={s ? money(s.totals.gross, cur) : '–'} hint={s ? `Fixed monthly ${money(s.fixedGross, cur)}` : undefined} icon={<Wallet />} />
        <Tile label="Deductions" value={s ? money(s.totals.deductions, cur) : '–'} hint={s ? `Leave ${money(s.totals.leaveDeduction, cur)} · PF ${money(s.totals.pf, cur)}` : undefined} icon={<TrendingDown />} tone="danger" />
        <Tile label="Paid days" value={s ? `${s.days.paid} / ${s.divisor.days}` : '–'} hint={s ? s.divisor.label : undefined} icon={<CalendarCheck />} tone="success" />
        <Tile label="Employer contributions" value={s ? money(s.totals.employer, cur) : '–'} hint="Paid by the company, not from your pay" icon={<Landmark />} tone="info" />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-surface px-5 py-2.5 text-xs text-fg-muted">
        <span>{person.name}{person.code ? ` · ${person.code}` : ''}</span>
        {person.designation && <span>{person.designation}</span>}
        {person.department && <span>{person.department}</span>}
        <span>{person.categoryLabel}</span>
      </div>
    </div>
  );
}

function LineRow({ l, cur, sign }: { l: StatementLine; cur: string; sign?: '-' }) {
  const zero = /^-?0(\.00)?$/.test(l.amount);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2.5">
      <div className="min-w-0">
        <div className="text-sm font-medium text-fg">{l.label}</div>
        <div className="text-xs leading-relaxed text-fg-muted">{l.how}</div>
      </div>
      <div className={cn('text-right text-sm font-semibold tabular-nums', zero ? 'text-fg-subtle' : sign ? 'text-danger' : 'text-fg')}>{zero ? '–' : `${sign ?? ''}${money(l.amount, cur, { paise: true })}`}</div>
    </li>
  );
}

/** Earnings and deductions side by side, each line with how it was worked out (the explanation every line carries). */
export function Breakdown({ s }: { s: SalaryStatement }) {
  const cur = s.currency;
  return (
    <Card data-testid="salary-breakdown">
      <CardHeader title="Earnings and deductions" description="Every amount with how it was worked out. Variable pay shows once HR adds the month's amount." />
      <CardBody className="grid gap-6 lg:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between border-b border-border pb-2 text-xs font-semibold uppercase tracking-wide text-success"><span>Earnings</span><span className="tabular-nums">{money(s.totals.gross, cur, { paise: true })}</span></div>
          <ul className="divide-y divide-border">{s.earnings.map((l) => <LineRow key={l.key} l={l} cur={cur} />)}</ul>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between border-b border-border pb-2 text-xs font-semibold uppercase tracking-wide text-danger"><span>Deductions</span><span className="tabular-nums">{money(s.totals.deductions, cur, { paise: true })}</span></div>
          {s.deductions.length ? <ul className="divide-y divide-border">{s.deductions.map((l) => <LineRow key={l.key} l={l} cur={cur} sign="-" />)}</ul> : <p className="py-3 text-sm text-fg-muted">No deductions this month.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[linear-gradient(90deg,rgba(192,0,0,0.08),transparent)] px-4 py-3 lg:col-span-2">
          <span className="text-sm font-semibold text-fg">Net pay = {money(s.totals.gross, cur, { paise: true })} − {money(s.totals.deductions, cur, { paise: true })}</span>
          <span className="text-lg font-semibold tabular-nums text-[#C00000] dark:text-[#ff7a72]">{money(s.totals.net, cur, { paise: true })}</span>
        </div>
        {s.employer.length > 0 && (
          <div className="lg:col-span-2">
            <div className="mb-1 border-b border-border pb-2 text-xs font-semibold uppercase tracking-wide text-info">Employer contributions</div>
            <ul className="divide-y divide-border">{s.employer.map((l) => <LineRow key={l.key} l={l} cur={cur} />)}</ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** The month's days: present, work from home, leave by type, unpaid days, holidays, as a strip and a list. */
export function DaysCard({ s }: { s: SalaryStatement }) {
  const d = s.days;
  const n = (v: string | number) => Number(v);
  const parts = [
    { label: 'Present', v: n(d.present), c: 'bg-success' },
    { label: 'Work from home', v: n(d.wfh) + n(d.hybrid), c: 'bg-info' },
    { label: 'Paid leave', v: n(d.paidLeaveTotal), c: 'bg-accent' },
    { label: 'Weekly offs and holidays', v: d.weeklyOffs + d.holidays, c: 'bg-fg-subtle/40' },
    { label: 'Unpaid', v: n(d.unpaidLeave) + n(d.unapprovedAbsence), c: 'bg-danger' },
    { label: 'Not employed', v: d.notEmployed, c: 'bg-border' },
  ].filter((p) => p.v > 0);
  const total = parts.reduce((t, p) => t + p.v, 0) || 1;
  const rows: [string, ReactNode][] = [
    ['Days in the month', d.calendar], ['Working days', d.working], ['Present (office)', d.present], ['Work from home / hybrid', `${d.wfh} / ${d.hybrid}`],
    ['Weekly offs', d.weeklyOffs], ['Holidays', d.holidays],
    ...d.paidLeave.map((l): [string, ReactNode] => [`${l.name}${l.code ? ` (${l.code})` : ''}`, `${l.days} paid`]),
    ['Leave without pay', d.unpaidLeave], ['Unapproved absence', d.unapprovedAbsence], ['Half days (attendance)', d.attendanceHalfDays], ['Half-day leaves', d.halfDayLeaves],
    ...(d.notEmployed ? [['Days before joining / after leaving', d.notEmployed] as [string, ReactNode]] : []),
    ...(d.missingPunch ? [['Missing punches (not deducted)', d.missingPunch] as [string, ReactNode]] : []),
    ['Deductible days', d.deductible], ['Paid days', d.paid],
  ];
  return (
    <Card data-testid="salary-days">
      <CardHeader title="Attendance and leave this month" description={d.attendanceTracked ? 'From attendance and approved leave. Paid leave is never deducted.' : 'Attendance is not tracked for this person: every working day counts as present unless leave says otherwise.'} />
      <CardBody className="grid gap-4">
        <div className="flex h-3 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={parts.map((p) => `${p.label} ${p.v}`).join(', ')}>
          {parts.map((p) => <span key={p.label} className={p.c} style={{ width: `${(p.v / total) * 100}%` }} />)}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
          {parts.map((p) => <span key={p.label} className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', p.c)} />{p.label} {p.v}</span>)}
        </div>
        <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 border-b border-border/70 py-1.5 text-sm">
              <dt className="text-fg-muted">{k}</dt><dd className="font-medium tabular-nums text-fg">{v}</dd>
            </div>
          ))}
        </dl>
        {d.daysAhead > 0 && <p className="text-xs text-fg-subtle">{d.daysAhead} working day(s) are still to come and counted as present in this estimate.</p>}
      </CardBody>
    </Card>
  );
}

/** Net pay over the months as bars, the selected month highlighted. */
export function HistoryChart({ history, selected, href }: { history: PersonSalary['history']; selected: string; href: (m: string) => string }) {
  const last = history.slice(-12);
  if (last.length < 2) return null;
  const max = Math.max(...last.map((h) => Number(h.gross)), 1);
  return (
    <Card data-testid="salary-history">
      <CardHeader title="Net pay over the months" description="Bars show net pay; the lighter part is what was deducted from the gross." />
      <CardBody>
        <div className="flex h-44 items-end gap-2 sm:gap-3">
          {last.map((h) => {
            const gross = (Number(h.gross) / max) * 100;
            const net = (Number(h.net) / max) * 100;
            const on = h.month === selected;
            return (
              <Link key={h.month} href={href(h.month)} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${h.monthLabel}: net ${money(h.net, h.currency)}`}>
                <span className={cn('text-[0.6875rem] tabular-nums', on ? 'font-semibold text-fg' : 'text-fg-subtle')}>{money(h.net, h.currency).replace(/,\d{3}$/, 'k')}</span>
                <span className="relative flex w-full max-w-10 flex-col justify-end overflow-hidden rounded-t-md bg-danger/15" style={{ height: `${gross}%` }}>
                  <span className={cn('w-full rounded-t-md transition-colors', on ? 'bg-[#C00000]' : 'bg-accent/60 group-hover:bg-accent')} style={{ height: `${(net / (gross || 1)) * 100}%` }} />
                </span>
                <span className={cn('truncate text-[0.6875rem]', on ? 'font-semibold text-fg' : 'text-fg-muted')}>{h.monthLabel.slice(0, 3)} {h.month.slice(2, 4)}</span>
              </Link>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}

export function StructureCard({ structure }: { structure: NonNullable<PersonSalary['structure']> }) {
  const cur = structure.currency;
  return (
    <Card data-testid="salary-structure">
      <CardHeader title="Salary structure" description={`From Add Employee, in force from ${dateLabel(structure.effectiveFrom)}. PF and ESI follow the company's salary policy.`} />
      <CardBody className="grid gap-3">
        <ul className="divide-y divide-border">
          {structure.lines.map((l) => (
            <li key={l.key} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0"><span className="font-medium text-fg">{l.label}</span> <Badge tone={l.kind === 'deduction' ? 'danger' : l.kind === 'variable' ? 'warning' : l.kind === 'benefit' ? 'info' : 'success'}>{l.kindLabel}</Badge></span>
              <span className="tabular-nums text-fg">{money(l.monthly, cur)}</span>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <div className="rounded-lg bg-bg-subtle px-3 py-2"><div className="text-xs text-fg-muted">Gross a month</div><div className="font-semibold tabular-nums">{money(structure.totals.grossMonthly, cur)}</div></div>
          <div className="rounded-lg bg-bg-subtle px-3 py-2"><div className="text-xs text-fg-muted">CTC a month</div><div className="font-semibold tabular-nums">{money(structure.totals.ctcMonthly, cur)}</div></div>
          <div className="rounded-lg bg-bg-subtle px-3 py-2"><div className="text-xs text-fg-muted">CTC a year</div><div className="font-semibold tabular-nums">{money(String(Number(structure.totals.ctcMonthly) * 12), cur)}</div></div>
        </div>
      </CardBody>
    </Card>
  );
}

export function StepsCard({ s }: { s: SalaryStatement }) {
  return (
    <Card>
      <CardHeader title="How it was worked out" description="The calculation in order, from the salary structure to net pay." />
      <CardBody>
        <ol className="grid gap-1.5 text-sm text-fg-muted">
          {s.steps.map((step, i) => (
            <li key={i} className="flex gap-2.5"><span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-[0.6875rem] font-semibold text-accent">{i + 1}</span><span>{step}</span></li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-fg-subtle">PF {s.statutory.pf.why} ESI: {s.statutory.esi.why}</p>
      </CardBody>
    </Card>
  );
}

export function EmailStatus({ view, pdfHref }: { view: MonthView; pdfHref: string | null }) {
  const e = view.email;
  return (
    <Card>
      <CardHeader title="Payslip email" description="Payslips are emailed when the month is finalised, with the PDF attached." />
      <CardBody className="grid gap-3 text-sm">
        {view.final ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Mail className="size-4 text-fg-muted" aria-hidden />
              <Badge tone={EMAIL_TONE[e?.status ?? 'not_sent']} dot>{EMAIL_LABEL[e?.status ?? 'not_sent']}</Badge>
              {e?.to && <span className="text-fg-muted">to {e.to}</span>}
              {e?.sentAt && <span className="text-fg-subtle">on {dateLabel(e.sentAt)}</span>}
            </div>
            {e?.status === 'sent' && <Alert tone="success">Your {view.monthLabel} payslip has been sent to your registered email address.</Alert>}
            {e?.error && <Alert tone="danger">{e.error}</Alert>}
            {pdfHref && <a href={pdfHref} className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#C00000] px-3.5 py-2 text-sm font-medium text-white shadow-card hover:bg-[#a30000]" data-testid="salary-download"><ReceiptText className="size-4" aria-hidden />Download payslip (PDF)</a>}
          </>
        ) : (
          <p className="text-fg-muted">{view.live ? `This is an estimate. The month is calculated on ${dateLabel(view.calculatesOn ?? null)} and your payslip follows once it is approved.` : 'Your payslip is generated once this month is approved.'}</p>
        )}
      </CardBody>
    </Card>
  );
}

export function Exceptions({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <Alert tone="warning" title="Needs a look" data-testid="salary-exceptions">
      <ul className="list-disc pl-4">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </Alert>
  );
}

/** Tabs for the Salary Management pages. */
export function ManageTabs({ active }: { active: 'overview' | 'cycle' | 'policy' | 'email' | 'reports' }) {
  const tabs = [
    { k: 'overview', l: 'People', h: '/salary/manage' },
    { k: 'cycle', l: 'Monthly payroll', h: '/salary/manage/cycle' },
    { k: 'policy', l: 'Salary policy', h: '/salary/manage/policy' },
    { k: 'email', l: 'Payslip email', h: '/salary/manage/email' },
    { k: 'reports', l: 'Reports', h: '/salary/manage/reports' },
  ];
  return (
    <nav aria-label="Salary Management" className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-border px-1">
      {tabs.map((t) => (
        <Link key={t.k} href={t.h} aria-current={t.k === active ? 'page' : undefined} className={cn('-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap', t.k === active ? 'border-[#C00000] text-fg' : 'border-transparent text-fg-muted hover:text-fg')}>{t.l}</Link>
      ))}
    </nav>
  );
}
