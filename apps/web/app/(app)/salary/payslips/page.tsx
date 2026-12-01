import { Badge, Card, CardHeader, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { Download, FileText } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { PayslipRow, SalaryAccessView } from '../types';
import { EMAIL_LABEL, EMAIL_TONE, PAYMENT_TONE, dateLabel, money } from '../ui';

export const metadata: Metadata = { title: 'My Payslips' };

/**
 * My Payslips (1 December 2026): the person's own payslips of finalised months, to download as PDF, with whether each was
 * emailed and to which (masked) address. Salary Management staff with "Generate payslips" also see everyone's (view=all).
 */
export default async function MyPayslipsPage({ searchParams }: { searchParams: Promise<{ view?: string; month?: string }> }) {
  const { view, month } = await searchParams;
  const access = await load<SalaryAccessView>('/salary/access');
  const broad = access.level !== 'employee' && access.can['salary.payslips'];
  const all = broad && view === 'all';
  const data = await load<{ all: boolean; rows: PayslipRow[] }>(`/salary/payslips?${all ? 'all=true&' : ''}${month && /^\d{4}-\d{2}$/.test(month) ? `month=${month}` : ''}`);
  const latest = !all ? data.rows[0] : undefined;
  return (
    <>
      <PageHeader title="My Payslips" description="Your payslips once each month is approved. Download any month as PDF; each one is also emailed to your registered personal email address." actions={<Link href="/salary" className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:border-accent/50">My Salary</Link>} />
      {broad && (
        <div className="mb-4 flex gap-2">
          {[{ v: '', l: 'Mine' }, { v: 'all', l: 'Everyone I can see' }].map((f) => (
            <Link key={f.v} href={f.v ? '/salary/payslips?view=all' : '/salary/payslips'} className={`rounded-full px-3 py-1 text-[0.8125rem] font-medium ${(all ? 'all' : '') === f.v ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg'}`}>{f.l}</Link>
          ))}
        </div>
      )}
      {latest && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[linear-gradient(120deg,#8B0000,#C00000)] px-5 py-4 text-white shadow-card" data-testid="latest-payslip">
          <div>
            <div className="text-xs uppercase tracking-[0.14em] text-white/75">Latest payslip · {latest.monthLabel}</div>
            <div className="text-2xl font-semibold tabular-nums">{money(latest.net, latest.currency)}</div>
            <div className="text-[0.8125rem] text-white/80">{latest.email.status === 'sent' ? `Sent to your registered email ${latest.email.to ?? ''}` : latest.email.status === 'sending' ? 'Being emailed to you' : 'Download it below'}</div>
          </div>
          <a href={`/salary-pdf/${latest.id}`} className="inline-flex items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-[#8B0000] hover:bg-white/90"><Download className="size-4" aria-hidden />Download PDF</a>
        </div>
      )}
      <Card>
        <CardHeader title={all ? 'All payslips' : 'Your payslips'} />
        {data.rows.length ? (
          <Table aria-label="Payslips">
            <THead><tr><TH>Month</TH>{all && <TH>Employee</TH>}<TH>Payslip</TH><TH className="text-right">Gross</TH><TH className="text-right">Deductions</TH><TH className="text-right">Net pay</TH><TH>Payment</TH><TH>Email</TH><TH><span className="sr-only">Download</span></TH></tr></THead>
            <TBody>
              {data.rows.map((p) => (
                <TR key={p.id} data-testid={`payslip-${p.month}`}>
                  <TD className="font-medium"><Link href={all ? `/salary/manage/employees/${p.employeeId}?month=${p.month}` : `/salary?month=${p.month}`} className="text-accent hover:underline">{p.monthLabel}</Link></TD>
                  {all && <TD>{p.name} <span className="font-mono text-xs text-fg-muted">{p.code}</span></TD>}
                  <TD className="font-mono text-xs text-fg-muted">{p.payslipNumber}</TD>
                  <TD className="text-right tabular-nums">{money(p.gross, p.currency, { paise: true })}</TD>
                  <TD className="text-right tabular-nums">{money(p.deductions, p.currency, { paise: true })}</TD>
                  <TD className="text-right font-semibold tabular-nums">{money(p.net, p.currency, { paise: true })}</TD>
                  <TD><Badge tone={PAYMENT_TONE[p.paymentStatus]} dot>{p.paymentStatus === 'paid' && p.paidOn ? `Paid ${dateLabel(p.paidOn)}` : `${p.paymentStatusLabel} · ${dateLabel(p.payDate)}`}</Badge></TD>
                  <TD><Badge tone={EMAIL_TONE[p.email.status]}>{EMAIL_LABEL[p.email.status] ?? p.email.status}</Badge>{p.email.to && <span className="ml-1.5 text-xs text-fg-muted">{p.email.to}</span>}</TD>
                  <TD><a href={`/salary-pdf/${p.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"><Download className="size-3.5" aria-hidden />PDF</a></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState icon={<FileText className="size-5" />} title="No payslips yet" description="A payslip appears here, and in your email, once a month's salary is approved." />
        )}
      </Card>
    </>
  );
}
