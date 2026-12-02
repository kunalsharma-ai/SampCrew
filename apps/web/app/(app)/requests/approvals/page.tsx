import { confirmationLabel, requestDateLabel, type RequestView } from '@crew/contracts';
import { Badge, Card, EmptyState, PageHeader, cn } from '@crew/ui';
import { ChevronRight, Inbox, Send } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import type { InboxItem } from '@/lib/types';
import { InboxView } from '../../approvals/inbox-view';
import type { ApprovalRow } from '../../approvals/types';
import { LiveRefresh } from '../[id]/request-actions';
import { KindTile, StatusChip } from '../kind-visual';
import type { ApprovalsList, RequestList } from '../types';
import { RowActions } from './row-actions';
import { EmailApprovalButton, EmailStatusChip } from './email-approval';
import { PersonTags } from '@/components/person-tags';

export const metadata: Metadata = { title: 'My Approvals' };

const STATUS_TONE: Record<string, 'warning' | 'success' | 'danger' | 'neutral'> = { pending: 'warning', approved: 'success', rejected: 'danger', cancelled: 'neutral' };
const STATUS_LABEL: Record<string, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
const day = (iso: string | null) => (iso ? requestDateLabel(iso.slice(0, 10)) : '—');

/**
 * One request in the list: the employee, the dates, who approved it and when, the remarks, and the action that is
 * the person's to take (approve, reject or ask for changes when it waits for them; the formal email once approved).
 */
function ApprovalCard({ r }: { r: RequestView }) {
  const approvedBy = r.approvers.filter((a) => a.status === 'approved');
  const decided = r.approvers.map((a) => a.decidedAt).filter((x): x is string => Boolean(x)).sort().at(-1) ?? r.decidedAt;
  const remarks = r.approvers.filter((a) => a.comment).map((a) => `${a.name}: “${a.comment}”`).join(' · ') || r.details.remarks || null;
  return (
    <li className="group relative overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop" data-testid="approval-row" data-request-id={r.id} data-status={r.status} data-waiting={r.can.decide ? '1' : undefined}>
      <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', r.status === 'approved' ? 'bg-success' : r.status === 'rejected' ? 'bg-danger' : r.status === 'pending' ? 'bg-warning' : 'bg-fg-subtle')} />
      <div className="grid gap-4 p-4 pl-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 gap-3">
          <KindTile kind={r.kind} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/requests/${r.id}`} className="truncate text-[0.9375rem] font-semibold text-fg hover:underline">{r.leave ? r.leave.leaveTypeName : r.kindLabel}</Link>
              <StatusChip status={r.status} />
              {r.can.decide && <Badge tone="warning">Waiting for your decision</Badge>}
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
        {r.can.decide ? (
          <div className="flex items-center border-t border-border pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0"><RowActions id={r.id} subject={`${r.ref}, ${r.requester.name}`} /></div>
        ) : r.can.email && (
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

/** An expense, document, profile update, payroll run or other approval the person asked for or decided. */
function OtherApprovalCard({ a }: { a: ApprovalRow }) {
  return (
    <li data-testid="other-approval-row" data-approval-id={a.id} data-status={a.status}>
      <Link href={`/approvals/${a.id}`} className="group relative flex items-center gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-4 pl-5 shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-pop">
        <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', a.status === 'approved' ? 'bg-success' : a.status === 'rejected' ? 'bg-danger' : a.status === 'pending' ? 'bg-warning' : 'bg-fg-subtle')} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[0.9375rem] font-semibold text-fg">{a.label}</span>
            <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status] ?? a.status}</Badge>
            <span className="font-mono text-[0.6875rem] text-fg-subtle">{a.ref}</span>
          </div>
          <p className="mt-1 truncate text-[0.8125rem] text-fg">{a.summary}</p>
          <p className="text-xs text-fg-muted">{a.statusMessage} · {day(a.createdAt)}</p>
        </div>
        <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
      </Link>
    </li>
  );
}

/**
 * My Approvals (1 December 2026, Kunal): one page and one list with every approval, no tabs, filters or sections.
 * What waits for the person's decision comes first: requests and leave (approve, reject or ask for changes in place),
 * then expenses, documents, profile updates, payroll and every other approval. After them, newest first, the
 * person's own requests with who approved them and when (and the formal email for an approved one), the requests
 * they approve, and the other approvals they asked for or decided. HR and the Super Workspace see everyone's requests.
 */
export default async function MyApprovalsPage() {
  const [decide, mine, inbox, otherMine, otherDecided] = await Promise.all([
    load<ApprovalsList>('/requests/approvals?view=all&limit=200'),
    load<RequestList>('/requests?limit=200'),
    loadOptional<InboxItem[]>('/approvals/inbox'),
    loadOptional<ApprovalRow[]>('/approvals/requests?view=mine&limit=100'),
    loadOptional<ApprovalRow[]>('/approvals/requests?view=decided&limit=100'),
  ]);
  // Requests and leave are listed with their full details below, so the general list keeps every other kind.
  const isOther = (x: { resourceType: string }) => x.resourceType !== 'staff_request';
  const byId = new Map<string, RequestView>();
  for (const r of [...decide.items, ...mine.items]) if (!byId.has(r.id) && !(r.kind === 'leave_cancellation' && r.status === 'cancelled')) byId.set(r.id, r);
  const requests = [...byId.values()];
  const waiting = requests.filter((r) => r.can.decide).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const waitingOther = (inbox ?? []).filter(isOther);
  const seen = new Set<string>();
  const others = [...(otherMine ?? []), ...(otherDecided ?? [])].filter((a) => isOther(a) && !seen.has(a.id) && seen.add(a.id) && !waitingOther.some((w) => w.id === a.id));
  const rest: ({ at: string; r: RequestView; a?: never } | { at: string; a: ApprovalRow; r?: never })[] = [
    ...requests.filter((r) => !r.can.decide).map((r) => ({ at: r.createdAt, r })),
    ...others.map((a) => ({ at: a.createdAt, a })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  const toEmail = requests.filter((r) => r.can.email && r.confirmation?.status !== 'sent').length;
  const waitingCount = waiting.length + waitingOther.length;
  const empty = !waitingCount && !rest.length;

  return (
    <>
      <LiveRefresh />
      <PageHeader title="My Approvals" eyebrow="Requests · Leave · Approvals"
        description="Every approval in one list. What waits for your decision comes first (requests, leave, expenses, documents, profile updates, payroll and more), then your own requests and past decisions. Approved requests can be emailed to your HR manager and reporting manager as a formal record." />
      {(waitingCount > 0 || toEmail > 0) && (
        <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-fg-muted" data-testid="approvals-summary">
          {waitingCount > 0 && <span><strong className="text-fg tabular">{waitingCount}</strong> waiting for your decision</span>}
          {toEmail > 0 && <span className="inline-flex items-center gap-1.5" data-testid="to-email-hint"><Send className="size-3.5 text-accent" /> {toEmail} approved request{toEmail === 1 ? '' : 's'} not emailed yet</span>}
        </p>
      )}
      {empty ? (
        <Card><EmptyState icon={<Inbox className="size-5" />} title="No approvals yet" description={<>Requests you raise, and approvals waiting for you, appear here. <Link href="/requests" className="font-medium text-accent hover:underline">Raise a request</Link>.</>} /></Card>
      ) : (
        <div className="grid gap-3" data-testid="approvals-list">
          {waiting.length > 0 && <ul className="grid gap-3">{waiting.map((r) => <ApprovalCard key={r.id} r={r} />)}</ul>}
          {waitingOther.length > 0 && <InboxView items={waitingOther} />}
          {rest.length > 0 && <ul className="grid gap-3">{rest.map((x) => (x.r ? <ApprovalCard key={x.r.id} r={x.r} /> : <OtherApprovalCard key={x.a.id} a={x.a} />))}</ul>}
        </div>
      )}
    </>
  );
}
