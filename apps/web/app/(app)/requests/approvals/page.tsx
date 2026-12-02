import { confirmationLabel, requestDateLabel, type RequestView } from '@crew/contracts';
import { EmptyState, PageHeader, cn } from '@crew/ui';
import { BadgeCheck, CalendarDays, CheckCircle2, Clock3, Inbox, ListChecks, Send, XCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { LiveRefresh } from '../[id]/request-actions';
import { KindTile, StatusChip } from '../kind-visual';
import type { ApprovalsList, RequestList, RequestSummary } from '../types';
import { DecideView } from './decide-view';
import { EmailApprovalButton, EmailStatusChip } from './email-approval';
import { PersonTags } from '@/components/person-tags';

export const metadata: Metadata = { title: 'My Approvals' };

const FILTERS = [
  { key: '', label: 'All', icon: ListChecks, tone: 'from-indigo-500 to-violet-500' },
  { key: 'approved', label: 'Approved', icon: CheckCircle2, tone: 'from-emerald-500 to-teal-500' },
  { key: 'pending', label: 'Pending', icon: Clock3, tone: 'from-amber-500 to-orange-500' },
  { key: 'rejected', label: 'Rejected', icon: XCircle, tone: 'from-rose-500 to-red-500' },
] as const;
const day = (iso: string | null) => (iso ? requestDateLabel(iso.slice(0, 10)) : '—');

/** One approval received: the request, who approved it and when, and the email to send as a record. */
function ApprovalCard({ r }: { r: RequestView }) {
  const approvedBy = r.approvers.filter((a) => a.status === 'approved');
  const decided = r.approvers.map((a) => a.decidedAt).filter((x): x is string => Boolean(x)).sort().at(-1) ?? r.decidedAt;
  const remarks = r.approvers.filter((a) => a.comment).map((a) => `${a.name}: “${a.comment}”`).join(' · ') || r.details.remarks || null;
  return (
    <li className="group relative overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop" data-testid="received-approval" data-request-id={r.id} data-status={r.status}>
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', r.status === 'approved' ? 'bg-success' : r.status === 'rejected' ? 'bg-danger' : r.status === 'pending' ? 'bg-warning' : 'bg-fg-subtle')} />
      <div className="grid gap-4 p-4 pl-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 gap-3">
          <KindTile kind={r.kind} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/requests/${r.id}`} className="truncate text-[0.9375rem] font-semibold text-fg hover:underline">{r.leave ? r.leave.leaveTypeName : r.kindLabel}</Link>
              <StatusChip status={r.status} />
              <span className="font-mono text-[0.6875rem] text-fg-subtle" data-testid="received-ref">{r.ref}</span>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1.5 text-[0.8125rem] sm:grid-cols-2 xl:grid-cols-3">
              <div><dt className="text-[0.6875rem] text-fg-subtle">Employee</dt><dd className="font-medium text-fg">{r.requester.name}<PersonTags membershipId={r.requester.membershipId} name={r.requester.name} className="ml-1.5" />{r.requester.employeeCode ? <span className="font-mono text-xs text-fg-muted"> · {r.requester.employeeCode}</span> : null}</dd></div>
              <div><dt className="text-[0.6875rem] text-fg-subtle">Request date</dt><dd className="text-fg">{day(r.createdAt)}</dd></div>
              <div><dt className="text-[0.6875rem] text-fg-subtle">Requested for</dt><dd className="text-fg">{r.when}{r.leave ? ` · ${r.leave.days} day${r.leave.days === '1' || r.leave.days === '1.00' ? '' : 's'}` : ''}</dd></div>
              <div><dt className="text-[0.6875rem] text-fg-subtle">{r.status === 'rejected' ? 'Rejected by' : 'Approved by'}</dt><dd className="text-fg" data-testid="approved-by">
                {r.status === 'rejected' ? r.approvers.filter((a) => a.status === 'rejected').map((a) => a.name).join(', ') || '—' : approvedBy.length ? approvedBy.map((a) => a.name).join(', ') : r.pendingWith ? <span className="text-fg-muted">Waiting for {r.pendingWith}</span> : '—'}
              </dd></div>
              <div><dt className="text-[0.6875rem] text-fg-subtle">{r.status === 'pending' ? 'Last decision' : 'Approval date'}</dt><dd className="text-fg">{day(decided)}</dd></div>
              <div><dt className="text-[0.6875rem] text-fg-subtle">Status</dt><dd className="text-fg">{r.statusMessage}</dd></div>
            </dl>
            {remarks && <p className="mt-2 line-clamp-2 break-words rounded-lg bg-bg-subtle px-3 py-1.5 text-xs text-fg-muted"><span className="font-semibold text-fg">Remarks: </span>{remarks}</p>}
          </div>
        </div>
        {r.can.email && (
          <div className="flex flex-row items-center justify-between gap-2 border-t border-border pt-3 lg:flex-col lg:items-end lg:justify-center lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <span className="flex items-center gap-1.5 text-xs text-fg-muted" data-testid="email-label">
              {r.confirmation ? <EmailStatusChip status={r.confirmation.status} /> : null}{confirmationLabel(r.confirmation ? { status: r.confirmation.status, sentAt: r.confirmation.sentAt } : null)}
            </span>
            <EmailApprovalButton requestId={r.id} latest={r.confirmation} />
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * My Approvals (30 November 2026, Kunal's spec): the one place for approvals. "Approvals I received" lists every
 * request the person raised with its decision (All, Approved, Pending, Rejected): who approved it and when, the
 * remarks, and for an approved request the email to send as a formal record (a different email for every request
 * type; it never starts another approval). People who approve others' requests find "Waiting for my decision" in the
 * same section, not in another menu entry.
 */
export default async function MyApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [summary, decideCounts] = await Promise.all([
    load<RequestSummary>('/requests/summary'),
    load<ApprovalsList>('/requests/approvals?view=pending&limit=1'),
  ]);
  const approver = decideCounts.counts.all > 0 || decideCounts.oversees;
  // Older links (?view=...) open the decide view, as they did before. With no tab asked for (the Requests & leave menu
  // tab), HR and the Super Workspace, and anyone with decisions waiting, land on the requests to decide (issue #102:
  // the list looked empty because it opened on their own requests).
  const decideFirst = decideCounts.oversees || decideCounts.counts.pending > 0;
  const tab = approver && (sp.tab === 'decide' || (sp.view && sp.tab !== 'received') || (!sp.tab && !sp.view && decideFirst)) ? 'decide' : 'received';
  const status = FILTERS.some((f) => f.key === sp.status) ? sp.status! : '';
  const list = tab === 'received' ? await load<RequestList>(`/requests?limit=200${status ? `&status=${status}` : ''}`) : null;
  const items = list?.items.filter((r) => r.kind !== 'leave_cancellation' || r.status !== 'cancelled') ?? [];
  const toEmail = list?.items.filter((r) => r.can.email && r.confirmation?.status !== 'sent').length ?? 0;

  return (
    <>
      <LiveRefresh />
      <PageHeader title="My Approvals" eyebrow="Requests · Approvals · Leave"
        description="Every decision on your requests in one place. Approved requests can be emailed to your HR manager and reporting manager as a formal record." />

      {approver && (
        <nav aria-label="My Approvals" className="mb-5 inline-flex gap-1 rounded-xl border border-border bg-surface p-1 shadow-card" data-testid="approvals-tabs">
          <Link href="/requests/approvals?tab=received" aria-current={tab === 'received' ? 'page' : undefined} data-testid="tab-received"
            className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', tab === 'received' ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted hover:bg-bg-subtle')}>
            <BadgeCheck className="size-4" /> Approvals I received
          </Link>
          <Link href="/requests/approvals?tab=decide" aria-current={tab === 'decide' ? 'page' : undefined} data-testid="tab-decide"
            className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', tab === 'decide' ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted hover:bg-bg-subtle')}>
            <Inbox className="size-4" /> Waiting for my decision {summary.toDecide > 0 && <span className="rounded-full bg-danger px-1.5 text-[0.6875rem] font-bold text-white tabular">{summary.toDecide}</span>}
          </Link>
        </nav>
      )}

      {tab === 'decide' ? <DecideView sp={sp} /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="received-filters">
            {FILTERS.map((f) => {
              const n = f.key ? list!.counts[f.key as 'approved' | 'pending' | 'rejected'] : list!.counts.all;
              const Icon = f.icon;
              const active = status === f.key;
              return (
                <Link key={f.key || 'all'} href={`/requests/approvals?tab=received${f.key ? `&status=${f.key}` : ''}`} aria-current={active ? 'page' : undefined} data-testid={`received-filter-${f.key || 'all'}`}
                  className={cn('group relative overflow-hidden rounded-2xl border p-4 shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop', active ? 'border-transparent text-white' : 'border-border bg-surface text-fg')}>
                  {active && <span aria-hidden className={cn('absolute inset-0 bg-gradient-to-br', f.tone)} />}
                  <span aria-hidden className={cn('absolute -right-6 -top-6 size-20 rounded-full bg-gradient-to-br opacity-20 blur-xl', f.tone)} />
                  <span className="relative flex items-center justify-between">
                    <span className={cn('inline-flex size-9 items-center justify-center rounded-xl', active ? 'bg-white/20' : `bg-gradient-to-br ${f.tone} text-white`)}><Icon className="size-5" /></span>
                    <span className="text-2xl font-bold tabular">{n}</span>
                  </span>
                  <span className={cn('relative mt-2 block text-[0.8125rem] font-semibold', active ? 'text-white' : 'text-fg')}>{f.label}</span>
                </Link>
              );
            })}
          </div>
          {toEmail > 0 && !status && (
            <p className="mb-4 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-subtle/60 px-4 py-2.5 text-[0.8125rem] text-fg" data-testid="to-email-hint">
              <Send className="size-4 text-accent" /> {toEmail} approved request{toEmail === 1 ? ' is' : 's are'} not emailed yet. Send the formal record with <strong>Email approved request</strong>.
            </p>
          )}
          {items.length ? (
            <ul className="grid gap-3" data-testid="received-list">{items.map((r) => <ApprovalCard key={r.id} r={r} />)}</ul>
          ) : (
            <EmptyState icon={<CalendarDays className="size-5" />} title={status ? `No ${status} requests` : 'No requests yet'}
              description={<>Requests you raise appear here with their approvals. <Link href="/requests" className="font-medium text-accent hover:underline">Raise a request</Link>.</>} />
          )}
        </>
      )}
    </>
  );
}
