import { PAY_CATEGORIES, PAY_CATEGORY_LABEL, SALARY_CYCLE_STATUS_LABEL, SALARY_PAYMENT_STATUS_LABEL } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, EmptyState, Input, PageHeader, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { BarChart3, Download } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { EmployeesView, ReportRow } from '../../types';
import { CYCLE_TONE, ManageTabs, PAYMENT_TONE, money } from '../../ui';

export const metadata: Metadata = { title: 'Salary reports' };

const KEYS = ['from', 'to', 'departmentId', 'employeeId', 'category', 'status', 'paymentStatus'] as const;
const sum = (rows: ReportRow[], k: keyof ReportRow) => rows.reduce((n, r) => n + Number(r[k] ?? 0), 0).toFixed(2);

/** Salary reports (1 December 2026): monthly salaries by month, department, employee, category and status, exported to Excel or PDF. */
export default async function SalaryReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const k of KEYS) if (sp[k]) q.set(k, sp[k]!.slice(0, 60));
  const [data, people] = await Promise.all([load<{ rows: ReportRow[]; canExport: boolean }>(`/salary/reports?${q.toString()}`), load<EmployeesView>('/salary/employees')]);
  const rows = data.rows;
  const byDept = new Map<string, { net: number; n: number }>();
  for (const r of rows) { const d = byDept.get(r.department ?? 'No department') ?? { net: 0, n: 0 }; d.net += Number(r.net); d.n += 1; byDept.set(r.department ?? 'No department', d); }
  const depts = [...byDept.entries()].sort((a, b) => b[1].net - a[1].net);
  const maxDept = Math.max(...depts.map(([, d]) => d.net), 1);
  const exp = (format: string) => `/salary-export?${new URLSearchParams({ ...Object.fromEntries(q), format }).toString()}`;
  return (
    <>
      <PageHeader title="Salary reports" description="Monthly salaries, leave deductions, PF, ESI, net pay, employer contributions, revisions and payment status, with filters. Export to Excel or PDF." />
      <ManageTabs active="reports" />
      <div className="grid gap-5" data-testid="salary-reports">
        <Card>
          <CardHeader title="Report" action={data.canExport ? <div className="flex gap-2"><a href={exp('xlsx')} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[0.8125rem] font-medium text-accent-fg" data-testid="report-xlsx"><Download className="size-3.5" aria-hidden />Excel</a><a href={exp('pdf')} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[0.8125rem] font-medium" data-testid="report-pdf"><Download className="size-3.5" aria-hidden />PDF</a></div> : undefined} />
          <CardBody>
            <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Field2 label="From month"><Input type="month" name="from" defaultValue={sp.from ?? ''} /></Field2>
              <Field2 label="To month"><Input type="month" name="to" defaultValue={sp.to ?? ''} /></Field2>
              <Field2 label="Department"><Select name="departmentId" defaultValue={sp.departmentId ?? ''}><option value="">All</option>{people.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field2>
              <Field2 label="Employee"><Select name="employeeId" defaultValue={sp.employeeId ?? ''}><option value="">Everyone</option>{people.rows.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}</Select></Field2>
              <Field2 label="Category"><Select name="category" defaultValue={sp.category ?? ''}><option value="">All</option>{PAY_CATEGORIES.map((c) => <option key={c} value={c}>{PAY_CATEGORY_LABEL[c]}</option>)}</Select></Field2>
              <Field2 label="Payroll status"><Select name="status" defaultValue={sp.status ?? ''}><option value="">All</option>{Object.entries(SALARY_CYCLE_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="on_hold">On hold</option></Select></Field2>
              <Field2 label="Payment status"><Select name="paymentStatus" defaultValue={sp.paymentStatus ?? ''}><option value="">All</option>{Object.entries(SALARY_PAYMENT_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field2>
              <div className="flex items-end"><button type="submit" className="h-9 w-full rounded-lg bg-accent px-3.5 text-sm font-medium text-accent-fg">Show report</button></div>
            </form>
          </CardBody>
        </Card>
        {rows.length > 0 && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <div className="grid grid-cols-2 gap-3">
              {[['Gross', sum(rows, 'gross')], ['Net pay', sum(rows, 'net')], ['Leave deductions', sum(rows, 'leaveDeduction')], ['PF', sum(rows, 'pf')], ['ESI', sum(rows, 'esi')], ['Employer contributions', sum(rows, 'employer')]].map(([l, v]) => (
                <div key={l} className="rounded-xl border border-border bg-surface p-4 shadow-card"><div className="text-xs text-fg-muted">{l}</div><div className="text-lg font-semibold tabular-nums">{money(v!)}</div></div>
              ))}
            </div>
            <Card>
              <CardHeader title="Net pay by department" />
              <CardBody className="grid gap-2">
                {depts.map(([name, d]) => (
                  <div key={name} className="grid grid-cols-[8rem_minmax(0,1fr)_6rem] items-center gap-2 text-sm">
                    <span className="truncate text-fg-muted">{name}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-bg-subtle"><span className="block h-full rounded-full bg-[#C00000]" style={{ width: `${(d.net / maxDept) * 100}%` }} /></span>
                    <span className="text-right tabular-nums">{money(d.net.toFixed(2))}</span>
                  </div>
                ))}
              </CardBody>
            </Card>
          </div>
        )}
        <Card>
          {rows.length ? (
            <Table aria-label="Salary report">
              <THead><tr><TH>Month</TH><TH>Employee</TH><TH>Department</TH><TH className="text-right">Paid days</TH><TH className="text-right">Gross</TH><TH className="text-right">Leave</TH><TH className="text-right">PF</TH><TH className="text-right">ESI</TH><TH className="text-right">Net</TH><TH className="text-right">Employer</TH><TH>Payroll</TH><TH>Payment</TH></tr></THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD>{r.monthLabel}</TD>
                    <TD><Link href={`/salary/manage/employees/${r.employeeId}?month=${r.month}`} className="font-medium text-accent hover:underline">{r.name}</Link> <span className="font-mono text-xs text-fg-muted">{r.code}</span>{r.revision && <Badge tone="info" className="ml-1">Revised</Badge>}</TD>
                    <TD className="text-fg-muted">{r.department ?? '–'}</TD>
                    <TD className="text-right tabular-nums">{r.paidDays}</TD>
                    <TD className="text-right tabular-nums">{money(r.gross, r.currency)}</TD>
                    <TD className="text-right tabular-nums">{money(r.leaveDeduction, r.currency)}</TD>
                    <TD className="text-right tabular-nums">{money(r.pf, r.currency)}</TD>
                    <TD className="text-right tabular-nums">{money(r.esi, r.currency)}</TD>
                    <TD className="text-right font-semibold tabular-nums">{money(r.net, r.currency)}</TD>
                    <TD className="text-right tabular-nums">{money(r.employer, r.currency)}</TD>
                    <TD><Badge tone={CYCLE_TONE[r.payrollStatus] ?? 'neutral'}>{SALARY_CYCLE_STATUS_LABEL[r.payrollStatus as keyof typeof SALARY_CYCLE_STATUS_LABEL] ?? 'On hold'}</Badge></TD>
                    <TD><Badge tone={PAYMENT_TONE[r.paymentStatus]} dot>{SALARY_PAYMENT_STATUS_LABEL[r.paymentStatus as keyof typeof SALARY_PAYMENT_STATUS_LABEL]}</Badge></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : <EmptyState icon={<BarChart3 className="size-5" />} title="No salaries match" description="Calculated months show here. Change the filters, or calculate a month in Monthly payroll." />}
        </Card>
      </div>
    </>
  );
}

function Field2({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1 text-xs font-medium text-fg-muted">{label}{children}</label>;
}
