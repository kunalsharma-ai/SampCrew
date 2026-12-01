import { previousMonth } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, cn } from '@crew/ui';
import { CheckCircle2, Circle, CircleDot, Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { CycleRow, CycleView } from '../../types';
import { CYCLE_TONE, ManageTabs, dateLabel, money } from '../../ui';
import { CycleBoard, GenerateButton } from './board';

export const metadata: Metadata = { title: 'Monthly payroll' };

/**
 * One month's payroll (1 December 2026): calculated automatically on the 1st for the month before (or by hand), reviewed
 * through the stages in the salary policy (HR review, Accounts review, Approval), finalised (locked: payslip numbers,
 * notices and payslip emails), then paid.
 */
export default async function SalaryCyclePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: asked } = await searchParams;
  const cycles = await load<CycleRow[]>('/salary/cycles');
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : cycles[0]?.month ?? previousMonth(new Date().toISOString().slice(0, 7));
  const v = await load<CycleView>(`/salary/cycles/${month}`);
  const t = v.cycle?.totals ?? {};
  const months = [...new Set([month, ...cycles.map((c) => c.month), previousMonth(new Date().toISOString().slice(0, 7))])].sort().reverse();
  return (
    <>
      <PageHeader title="Monthly payroll" description="Each month's salaries for everyone, worked out from Add Employee, approved leave and attendance, reviewed and approved before payslips go out." />
      <ManageTabs active="cycle" />
      <nav aria-label="Months" className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {months.map((m) => {
          const c = cycles.find((x) => x.month === m);
          return (
            <Link key={m} href={`/salary/manage/cycle?month=${m}`} aria-current={m === month ? 'page' : undefined} className={cn('shrink-0 rounded-full border px-3 py-1 text-[0.8125rem] font-medium', m === month ? 'border-accent bg-accent text-accent-fg' : 'border-border bg-surface text-fg-muted hover:text-fg')}>
              {new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}{c ? '' : ' ·'}
            </Link>
          );
        })}
      </nav>
      <div className="grid gap-5" data-testid="salary-cycle">
        <Card>
          <CardHeader
            title={`${v.monthLabel} payroll`}
            description={v.cycle ? `${v.cycle.automatic ? 'Calculated automatically' : 'Calculated'} on ${dateLabel(v.cycle.generatedAt)} for ${v.cycle.employees} people. Policy from ${dateLabel(v.cycle.policyEffectiveFrom)}.` : `Not calculated yet. It is calculated automatically on ${dateLabel(v.autoDate)}.`}
            action={v.cycle ? <Badge tone={CYCLE_TONE[v.cycle.status]} dot>{v.cycle.statusLabel}</Badge> : v.canGenerate ? <GenerateButton month={month} label="Calculate now" /> : undefined}
          />
          <CardBody className="grid gap-5">
            <ol className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]" data-testid="cycle-stages">
              {[{ key: 'calculated', label: 'Calculated', state: v.cycle ? 'done' : 'waiting' }, ...v.stages, { key: 'finalised', label: 'Finalised', state: v.cycle && ['finalised', 'payment_processing', 'paid'].includes(v.cycle.status) ? 'done' : 'waiting' }, { key: 'paid', label: 'Paid', state: v.cycle?.status === 'paid' ? 'done' : v.cycle?.status === 'payment_processing' ? 'current' : 'waiting' }].map((s) => {
                const state = s.key === 'calculated' && v.cycle?.status === 'calculated' ? 'current' : s.state;
                return (
                  <li key={s.key} className={cn('flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm', state === 'done' ? 'border-success/40 bg-success-subtle/50' : state === 'current' ? 'border-[#C00000]/50 bg-[#C00000]/5' : 'border-border')}>
                    {state === 'done' ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : state === 'current' ? <CircleDot className="size-4 text-[#C00000]" aria-hidden /> : <Circle className="size-4 text-fg-subtle" aria-hidden />}
                    <span className={cn('font-medium', state === 'waiting' ? 'text-fg-muted' : 'text-fg')}>{s.label}</span>
                  </li>
                );
              })}
            </ol>
            {v.cycle && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {[['Gross', t.gross], ['Deductions', t.deductions], ['Net pay', t.net], ['Employer contributions', t.employer], ['Cost to company', t.costToCompany]].map(([l, x]) => (
                  <div key={l} className="rounded-xl bg-bg-subtle px-4 py-3"><div className="text-xs text-fg-muted">{l}</div><div className="text-lg font-semibold tabular-nums text-fg">{money(x ?? '0')}</div></div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
        {v.cycle ? <CycleBoard view={v} /> : <Card><EmptyState icon={<Wallet />} title="Nothing calculated for this month" description={v.canGenerate ? 'Calculate now, or wait for the automatic run on the 1st.' : 'A month is calculated once it is over.'} /></Card>}
      </div>
    </>
  );
}
