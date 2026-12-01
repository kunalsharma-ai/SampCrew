import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader } from '@crew/ui';
import { Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { PersonSalary, ProfileView } from '../../../types';
import { Breakdown, DaysCard, Exceptions, HistoryChart, ManageTabs, MonthChips, SalaryHero, StepsCard, StructureCard, dateLabel, money } from '../../../ui';
import { AdjustmentList, ProfileForm } from './forms';

export const metadata: Metadata = { title: 'Employee salary' };

const ACTION: Record<string, string> = {
  'employee.compensation_set': 'Salary breakup set', 'employee.compensation_revised': 'Salary revised', 'salary_profile.changed': 'Payroll settings changed',
  'salary_adjustment.added': 'Adjustment added', 'salary_adjustment.removed': 'Adjustment removed', 'salary_statement.held': 'Salary held', 'salary_statement.released': 'Salary released', 'payslip.downloaded': 'Payslip downloaded',
};

/** One person's salary in Salary Management: the same view the person sees in My Salary, with their payroll settings and audit trail. */
export default async function EmployeeSalaryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  const { month } = await searchParams;
  const [data, prof] = await Promise.all([
    load<PersonSalary>(`/salary/employees/${id}${month && /^\d{4}-\d{2}$/.test(month) ? `?month=${month}` : ''}`),
    load<ProfileView>(`/salary/employees/${id}/profile`),
  ]);
  const v = data.selected;
  const s = v.statement;
  const href = (m: string) => `/salary/manage/employees/${id}?month=${m}`;
  return (
    <>
      <PageHeader title={data.employee.name} eyebrow={<Link href="/salary/manage" className="hover:underline">Salary Management</Link>} description="Their salary month by month, worked out by the same calculation as their My Salary page." />
      <ManageTabs active="overview" />
      <div className="grid gap-5" data-testid="employee-salary">
        <MonthChips months={data.months} selected={v.month} href={href} />
        <SalaryHero person={data.employee} view={v} />
        <Exceptions items={v.exceptions} />
        {v.holdReason && <Badge tone="danger">On hold: {v.holdReason}</Badge>}
        {s ? (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Breakdown s={s} />
            <div className="grid content-start gap-5">
              <AdjustmentList month={v.monthLabel} items={data.adjustments} canAdd={prof.can.adjust && !v.final} />
              <DaysCard s={s} />
            </div>
          </div>
        ) : (
          <Card><EmptyState icon={<Wallet />} title="No salary for this month" description={v.exceptions[0] ?? 'Add a salary on Add Employee.'} /></Card>
        )}
        <div className="grid gap-5 xl:grid-cols-2">
          <ProfileForm employeeId={id} initial={prof.profile} canEdit={prof.can.edit} />
          {s && <StepsCard s={s} />}
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <HistoryChart history={data.history} selected={v.month} href={href} />
          {data.structure && <StructureCard structure={data.structure} />}
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader title="Salary history" description="Every salary breakup from Add Employee and revisions, newest first. A revision applies from its date; past final months never change." action={<Link href={`/employees/${id}`} className="text-sm font-medium text-accent hover:underline">Open profile</Link>} />
            <CardBody>
              <ol className="grid gap-2 text-sm">
                {prof.revisions.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                    <span><span className="font-medium">From {dateLabel(r.effectiveFrom)}</span>{r.note ? <span className="text-fg-muted"> · {r.note}</span> : ''}<span className="block text-xs text-fg-subtle">{r.createdBy ?? 'Imported'}{r.createdAt ? `, ${dateLabel(r.createdAt)}` : ''}</span></span>
                    <span className="text-right tabular-nums"><span className="font-semibold">{money(r.totals.grossMonthly, r.currency)}</span><span className="block text-xs text-fg-muted">CTC {money(r.totals.ctcMonthly, r.currency)} a month</span></span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Salary audit trail" description="Who changed this person's salary, payroll settings, adjustments or holds, and when." />
            <CardBody>
              {prof.audit.length ? (
                <ol className="grid gap-1.5 text-sm">
                  {prof.audit.slice(0, 30).map((a, i) => (
                    <li key={i} className="flex flex-wrap gap-x-2 border-b border-border/60 pb-1.5"><span className="font-medium">{ACTION[a.action] ?? a.action}</span><span className="text-fg-muted">by {a.by}</span><span className="text-fg-subtle">{a.at ? new Date(a.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</span>{typeof a.metadata?.reason === 'string' && <span className="w-full text-fg-muted">“{a.metadata.reason}”</span>}</li>
                  ))}
                </ol>
              ) : <p className="text-sm text-fg-muted">No salary changes recorded yet.</p>}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
