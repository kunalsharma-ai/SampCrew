import { PAY_CATEGORIES, PAY_CATEGORY_LABEL, SALARY_CYCLE_STATUS_LABEL } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, EmptyState, Input, PageHeader, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { CalendarClock, Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { CycleRow, EmployeesView } from '../types';
import { CYCLE_TONE, ManageTabs, PAYMENT_TONE, dateLabel, money } from '../ui';

export const metadata: Metadata = { title: 'Salary Management' };

const KEYS = ['month', 'q', 'departmentId', 'designationId', 'category', 'pf', 'esi', 'payrollStatus', 'paymentStatus', 'minGross', 'maxGross'] as const;
const STATUS: Record<string, string> = { ...SALARY_CYCLE_STATUS_LABEL, not_calculated: 'Not calculated', no_salary: 'No salary on Add Employee', on_hold: 'On hold' };

/**
 * Salary Management (1 December 2026): the Super Workspace, and an HR Workspace within the switches the Super Workspace
 * gave it (Settings > Workspace Permissions > Salary Management), sees the people it looks after with their salary for a
 * month, filters them, and opens a person or the month's payroll.
 */
export default async function SalaryManagePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const k of KEYS) if (sp[k]) q.set(k, sp[k]!.slice(0, 120));
  const [data, cycles] = await Promise.all([load<EmployeesView>(`/salary/employees?${q.toString()}`), load<CycleRow[]>('/salary/cycles')]);
  const withSalary = data.rows.filter((r) => r.grossMonthly);
  const total = withSalary.reduce((n, r) => n + Number(r.statement?.net ?? 0), 0);
  return (
    <>
      <PageHeader title="Salary Management" description="Salaries of the people you look after: structures from Add Employee, the month's calculation, payment and payslips. Every change is recorded." />
      <ManageTabs active="overview" />
      <div className="grid gap-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="salary-manage-tiles">
          <Tile label="People with a salary" value={`${withSalary.length} / ${data.rows.length}`} hint={`Employed in ${data.monthLabel}`} />
          <Tile label={`${data.monthLabel} payroll`} value={data.cycleStatusLabel ?? 'Not calculated'} hint={data.cycleStatus ? 'Open Monthly payroll to review it' : 'Calculated on the 1st of the next month'} />
          <Tile label="Net pay this month" value={total ? money(total.toFixed(2)) : '–'} hint="People calculated in this month" />
          <Tile label="With PF / ESI" value={`${withSalary.filter((r) => r.pfApplies).length} / ${withSalary.filter((r) => r.esiApplies).length}`} hint="From the salary policy and each profile" />
        </div>

        {cycles.length > 0 && (
          <Card>
            <CardHeader title="Salary months" description="Each month's payroll and where it is in review, approval and payment." action={<Link href="/salary/manage/cycle" className="text-sm font-medium text-accent hover:underline">Open monthly payroll</Link>} />
            <CardBody className="-mx-1 flex gap-3 overflow-x-auto px-6 pb-5">
              {cycles.slice(0, 8).map((c) => (
                <Link key={c.id} href={`/salary/manage/cycle?month=${c.month}`} className="min-w-[13rem] shrink-0 rounded-xl border border-border bg-surface p-3.5 hover:border-accent/50 hover:shadow-card" data-testid={`cycle-card-${c.month}`}>
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold text-fg">{c.monthLabel}</span><Badge tone={CYCLE_TONE[c.status]}>{c.statusLabel}</Badge></div>
                  <div className="mt-2 text-xl font-semibold tabular-nums text-fg">{money(c.totals?.net ?? '0')}</div>
                  <div className="text-xs text-fg-muted">{c.employees} people{c.exceptions ? ` · ${c.exceptions} to check` : ''}</div>
                </Link>
              ))}
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title="People and salaries" description="Filter by department, designation, category, PF and ESI, payroll and payment status, or salary range." />
          <CardBody>
            <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6" data-testid="salary-filters">
              <Input type="month" name="month" defaultValue={data.month} aria-label="Month" />
              <Input name="q" defaultValue={sp.q ?? ''} placeholder="Name or employee ID" aria-label="Search" className="lg:col-span-2" />
              <Select name="departmentId" defaultValue={sp.departmentId ?? ''} aria-label="Department"><option value="">All departments</option>{data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
              <Select name="designationId" defaultValue={sp.designationId ?? ''} aria-label="Designation"><option value="">All designations</option>{data.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
              <Select name="category" defaultValue={sp.category ?? ''} aria-label="Category"><option value="">All categories</option>{PAY_CATEGORIES.map((c) => <option key={c} value={c}>{PAY_CATEGORY_LABEL[c]}</option>)}</Select>
              <Select name="pf" defaultValue={sp.pf ?? ''} aria-label="PF"><option value="">PF: any</option><option value="yes">PF applies</option><option value="no">No PF</option></Select>
              <Select name="esi" defaultValue={sp.esi ?? ''} aria-label="ESI"><option value="">ESI: any</option><option value="yes">ESI applies</option><option value="no">No ESI</option></Select>
              <Select name="payrollStatus" defaultValue={sp.payrollStatus ?? ''} aria-label="Payroll status"><option value="">Payroll: any</option>{Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <Select name="paymentStatus" defaultValue={sp.paymentStatus ?? ''} aria-label="Payment status"><option value="">Payment: any</option><option value="pending">Not paid yet</option><option value="processing">Processing</option><option value="paid">Paid</option><option value="on_hold">On hold</option></Select>
              <Input name="minGross" defaultValue={sp.minGross ?? ''} inputMode="decimal" placeholder="Gross from" aria-label="Gross from" />
              <Input name="maxGross" defaultValue={sp.maxGross ?? ''} inputMode="decimal" placeholder="Gross up to" aria-label="Gross up to" />
              <button type="submit" className="h-9 rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg">Apply</button>
            </form>
          </CardBody>
          {data.rows.length ? (
            <Table aria-label="People and salaries">
              <THead><tr><TH>Employee</TH><TH>Department</TH><TH>Category</TH><TH className="text-right">Gross a month</TH><TH>PF / ESI</TH><TH className="text-right">Net ({data.monthLabel})</TH><TH>Payroll</TH><TH>Payment</TH></tr></THead>
              <TBody>
                {data.rows.map((r) => (
                  <TR key={r.id} data-testid={`salary-row-${r.code}`}>
                    <TD><Link href={`/salary/manage/employees/${r.id}?month=${data.month}`} className="font-medium text-accent hover:underline">{r.name}</Link><div className="font-mono text-xs text-fg-muted">{r.code}{r.designation ? ` · ${r.designation}` : ''}</div></TD>
                    <TD className="text-fg-muted">{r.department ?? '–'}</TD>
                    <TD>{r.categoryLabel}<div className="text-xs text-fg-subtle"><CalendarClock className="mr-1 inline size-3" aria-hidden />Pay {dateLabel(r.payDate)}</div></TD>
                    <TD className="text-right tabular-nums">{money(r.grossMonthly, r.currency)}</TD>
                    <TD>{r.grossMonthly ? <span className="flex gap-1">{r.pfApplies ? <Badge tone="info">PF</Badge> : <Badge>No PF</Badge>}{r.esiApplies && <Badge tone="info">ESI</Badge>}</span> : '–'}</TD>
                    <TD className="text-right font-semibold tabular-nums">{r.statement ? money(r.statement.net, r.currency) : '–'}</TD>
                    <TD><Badge tone={CYCLE_TONE[r.payrollStatus] ?? 'neutral'}>{STATUS[r.payrollStatus] ?? r.payrollStatus}</Badge></TD>
                    <TD>{r.statement ? <Badge tone={PAYMENT_TONE[r.statement.paymentStatus]} dot>{r.statement.paymentStatus.replace('_', ' ')}</Badge> : '–'}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <EmptyState icon={<Users className="size-5" />} title="Nobody matches" description="Change the filters, or add salaries on Add Employee." />
          )}
        </Card>
      </div>
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-card">
      <div className="text-[0.8125rem] text-fg-muted">{label}</div>
      <div className="mt-1 truncate text-xl font-semibold tabular-nums text-fg">{value}</div>
      <div className="mt-0.5 text-xs text-fg-subtle">{hint}</div>
    </div>
  );
}
