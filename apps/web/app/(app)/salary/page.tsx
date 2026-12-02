import { Card, CardBody, CardHeader, EmptyState, PageHeader } from '@crew/ui';
import { Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { PersonSalary, SalaryAccessView } from './types';
import { Breakdown, DaysCard, EmailStatus, Exceptions, HistoryChart, MonthChips, SalaryHero, StepsCard, StructureCard, dateLabel } from './ui';

export const metadata: Metadata = { title: 'My Salary' };

/**
 * My Salary (1 December 2026), the same at every level: the signed-in person's own salary only, worked out by the one
 * salary engine from their Add Employee breakup, approved leave and attendance. Months already calculated show the stored
 * statement; the running month shows a live estimate.
 */
export default async function MySalaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const [data, access] = await Promise.all([
    load<PersonSalary>(`/salary/me${month && /^\d{4}-\d{2}$/.test(month) ? `?month=${month}` : ''}`),
    load<SalaryAccessView>('/salary/access'),
  ]);
  const v = data.selected;
  const s = v.statement;
  const href = (m: string) => `/salary?month=${m}`;
  return (
    <>
      <PageHeader
        title="My Salary"
        description="Your own salary, month by month: what you earned, every deduction and why, and when it is paid. Only you can see this page's figures."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/salary/payslips" className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:border-accent/50">My Payslips</Link>
            {access.level !== 'employee' && access.can['salary.view'] && <Link href="/salary/manage" className="rounded-lg bg-[#C00000] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#a30000]">Salary Management</Link>}
          </div>
        }
      />
      <div className="grid gap-5" data-testid="my-salary">
        <MonthChips months={data.months} selected={v.month} href={href} />
        <SalaryHero person={data.employee} view={v} />
        {s && <Exceptions items={v.exceptions} />}
        {s ? (
          <>
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <Breakdown s={s} />
              <div className="grid content-start gap-5">
                <EmailStatus view={v} pdfHref={v.id && v.final ? `/salary-pdf/${v.id}` : null} />
                <Card>
                  <CardHeader title="Next salary payment" />
                  <CardBody className="text-sm text-fg-muted" data-testid="salary-next-payment">
                    Your {data.months.find((m) => m.month === data.nextPayment.month)?.label ?? data.nextPayment.month} salary is scheduled for payment on <span className="font-semibold text-fg">{dateLabel(data.nextPayment.date)}</span>.
                  </CardBody>
                </Card>
              </div>
            </div>
            <div className="grid gap-5 xl:grid-cols-2">
              <DaysCard s={s} />
              <StepsCard s={s} />
            </div>
          </>
        ) : (
          <Card><EmptyState icon={<Wallet />} title="No salary to show for this month" description={v.exceptions[0] ?? 'Your salary appears here once HR has added it.'} /></Card>
        )}
        <div className="grid gap-5 xl:grid-cols-2">
          <HistoryChart history={data.history} selected={v.month} href={href} />
          {data.structure && <StructureCard structure={data.structure} />}
        </div>
      </div>
    </>
  );
}
