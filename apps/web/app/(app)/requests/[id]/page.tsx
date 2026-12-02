import type { RequestView } from '@crew/contracts';
import { REQUEST_CORRECTION_LABELS, REQUEST_FORM_PROFILES, REQUEST_WORKFLOW_LABELS, confirmationLabel, requestDateLabel, requestTimeLabel, type RequestFormKey } from '@crew/contracts';
import { Alert, Avatar, cn } from '@crew/ui';
import { ArrowLeft, ArrowRight, Check, Clock3, Eye, Paperclip, X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { KindTile, StatusChip } from '../kind-visual';
import { at, EVENT, Progress } from '../request-timeline';
import { EmailApprovalButton, EmailStatusChip } from '../approvals/email-approval';
import { AddComment, CancelApprovedLeave, CancelRequest, DecisionBar, LiveRefresh, ResubmitRequest } from './request-actions';
import { PersonTags } from '@/components/person-tags';

export const metadata: Metadata = { title: 'Request' };

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const r = await load<RequestView>(`/requests/${id}`);
  const p = r.requester;
  return (
    <>
      <LiveRefresh />
      <Link href="/requests" className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg"><ArrowLeft className="size-3.5" /> Requests</Link>
      {sp.sent && <Alert tone="success" className="mb-4" title={`${r.ref} submitted`}>It went to {r.approvers.map((a) => a.name).join(', ')}{r.cc.length ? `, with ${r.cc.map((c) => c.name).join(', ')} in CC` : ''}. You are told as it is decided.</Alert>}

      <header className="mb-5 flex flex-wrap items-start gap-4">
        <KindTile kind={r.kind} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-fg">{r.title}</h1>
            <StatusChip status={r.status} />
          </div>
          <p className="mt-1 text-[0.8125rem] text-fg-muted"><span className="font-mono font-semibold text-fg" data-testid="request-ref">{r.ref}</span> · Raised by {p.name} ({p.levelLabel}) on {at(r.createdAt)}{r.round > 1 ? ` · Round ${r.round}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.can.resubmit && <ResubmitRequest r={r} />}
          {r.can.cancelApprovedLeave && <CancelApprovedLeave id={r.id} direct={false} />}
          {r.can.cancel && <CancelRequest id={r.id} />}
          {r.can.email && <EmailApprovalButton requestId={r.id} latest={r.confirmation} size="md" />}
        </div>
      </header>

      <div className="mb-5 grid gap-4 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
        <Progress r={r} />
        <div className={cn('rounded-xl p-3 text-[0.8125rem]', r.status === 'approved' ? 'bg-success-subtle text-success' : r.status === 'rejected' ? 'bg-danger-subtle text-danger' : r.status === 'changes_requested' ? 'bg-info-subtle text-info' : r.status === 'pending' ? 'bg-warning-subtle text-warning' : 'bg-bg-subtle text-fg-muted')} data-testid="request-status-message">{r.statusMessage}</div>
        {r.can.email && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#7c3aed]/30 bg-[#7c3aed]/5 p-3" data-testid="email-panel">
            <p className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-fg">
              {r.confirmation && <EmailStatusChip status={r.confirmation.status} />}
              <span>{r.confirmation ? confirmationLabel(r.confirmation) : 'Approved. Send the formal record to your HR manager, with your reporting manager in CC.'}</span>
            </p>
            <span className="text-xs text-fg-muted">{REQUEST_FORM_PROFILES[r.formKey as RequestFormKey]?.email.title ?? 'Approval confirmation'} · documentation only</span>
          </div>
        )}
        {r.can.decide && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-subtle/50 p-3">
            <p className="text-[0.8125rem] font-medium text-fg">This request is waiting for your decision.</p>
            <DecisionBar id={r.id} />
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 content-start gap-5">
          <section aria-labelledby="details" className="rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 id="details" className="mb-4 text-[0.9375rem] font-semibold text-fg">Request details</h2>
            <dl className="grid gap-4 text-[0.8125rem] sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Request ID" value={<span className="font-mono">{r.ref}</span>} />
              <Item label="Type" value={r.kindLabel} />
              <Item label="When" value={r.when} />
              <Item label="Employee" value={<span className="inline-flex flex-wrap items-center gap-1.5">{`${p.name}${p.employeeCode ? ` (${p.employeeCode})` : ''}`}<PersonTags membershipId={p.membershipId} name={p.name} /></span>} />
              <Item label="Designation" value={p.designation ?? '—'} />
              <Item label="Department" value={p.department ?? '—'} />
              <Item label="Workspace" value={[p.levelLabel, p.workspace].filter(Boolean).join(', ')} />
              <Item label="Submitted" value={at(r.createdAt)} />
              {r.decidedAt && <Item label="Decided" value={at(r.decidedAt)} />}
              {r.workedOn && <Item label="Worked on" value={requestDateLabel(r.workedOn)} />}
              {r.details.workLocation && <Item label={r.kind === 'wfh' ? 'Work location' : 'Location'} value={r.details.workLocation} />}
              {r.details.correction && <Item label="Requested correction" value={REQUEST_CORRECTION_LABELS[r.details.correction]} />}
              {r.details.extraHours !== undefined && <Item label="Extra working hours" value={`${r.details.extraHours} h`} />}
              {r.leave && <Item label="Leave type" value={r.leave.leaveTypeName} />}
              {r.leave && <Item label="Duration" value={`${r.leave.duration === 'hours' ? `Hours${r.leave.startTime && r.leave.endTime ? `, ${requestTimeLabel(r.leave.startTime)} to ${requestTimeLabel(r.leave.endTime)}` : ''}` : r.leave.duration === 'half' ? 'Half day' : 'Full day'} · ${r.leave.days} day(s)`} />}
              {r.leave && <Item label="Leave status" value={<span className="capitalize">{r.leave.status}</span>} />}
              {r.leave?.contactDuringLeave && <Item label="Contact while on leave" value={r.leave.contactDuringLeave} />}
              {r.leave?.handoverTo && <Item label="Handover details" value={r.leave.handoverTo} />}
              {r.cancelsLeave && <Item label="Cancels leave" value={`${r.cancelsLeave.ref}, ${r.cancelsLeave.when}`} />}
              {(r.formExtras ?? []).map((x) => <Item key={x.key} label={x.label} value={x.value} />)}
              {r.reason && <div className="sm:col-span-2 lg:col-span-3"><dt className="text-xs text-fg-subtle">Reason</dt><dd className="mt-0.5 whitespace-pre-line break-words font-medium text-fg">{r.reason}</dd></div>}
              {r.details.remarks && <div className="sm:col-span-2 lg:col-span-3"><dt className="text-xs text-fg-subtle">Additional remarks</dt><dd className="mt-0.5 whitespace-pre-line break-words text-fg">{r.details.remarks}</dd></div>}
              {r.cancelReason && <div className="sm:col-span-2 lg:col-span-3"><dt className="text-xs text-fg-subtle">Why it was cancelled</dt><dd className="font-medium">{r.cancelReason}</dd></div>}
            </dl>
            {r.attachments.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-1.5 text-xs text-fg-subtle">Supporting documents</h3>
                <ul className="flex flex-wrap gap-2">
                  {r.attachments.map((f) => <li key={f.id}><a href={f.href} className="inline-flex items-center gap-1.5 rounded-full bg-bg-subtle px-2.5 py-1 text-xs font-medium text-fg hover:bg-border"><Paperclip className="size-3.5" />{f.name}</a></li>)}
                </ul>
              </div>
            )}
          </section>

          <section aria-labelledby="history" className="rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 id="history" className="mb-4 text-[0.9375rem] font-semibold text-fg">History and comments</h2>
            <ol className="relative grid gap-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border" data-testid="request-timeline">
              {r.events.map((e) => {
                const v = EVENT[e.action];
                const Icon = v.icon;
                return (
                  <li key={e.id} className="relative flex gap-3" data-testid={`event-${e.action}`}>
                    <span className={cn('relative z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-surface', v.cls)}><Icon className="size-3.5" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[0.8125rem]"><span className="font-semibold text-fg">{v.label}</span>{e.by ? <span className="text-fg-muted"> · {e.by}{e.byLevel ? ` (${e.byLevel})` : ''}</span> : null}</div>
                      <div className="text-[0.6875rem] text-fg-subtle">{at(e.at)}</div>
                      {e.comment && <blockquote className="mt-1.5 whitespace-pre-line break-words rounded-lg rounded-tl-none bg-bg-subtle px-3 py-2 text-[0.8125rem] text-fg">{e.comment}</blockquote>}
                    </div>
                  </li>
                );
              })}
            </ol>
            {r.can.comment && <AddComment id={r.id} />}
          </section>
        </div>

        <div className="grid content-start gap-5">
          <section aria-labelledby="approvers" className="rounded-2xl border border-border bg-surface p-5 shadow-card">
            <h2 id="approvers" className="text-[0.9375rem] font-semibold text-fg">Approvers</h2>
            <p className="mb-4 text-xs text-fg-muted">{REQUEST_WORKFLOW_LABELS[r.workflow]}</p>
            <ol className="grid gap-4" data-testid="request-approvers">
              {r.approvers.map((a) => (
                <li key={a.membershipId} className="flex gap-3">
                  <span className="relative shrink-0">
                    <Avatar name={a.name} size={36} />
                    <span className={cn('absolute -bottom-0.5 -right-0.5 inline-flex size-4 items-center justify-center rounded-full text-white ring-2 ring-surface', a.status === 'approved' ? 'bg-success' : a.status === 'rejected' ? 'bg-danger' : a.status === 'changes_requested' ? 'bg-info' : a.status === 'pending' ? 'bg-warning' : 'bg-fg-subtle')}>
                      {a.status === 'approved' ? <Check className="size-2.5" strokeWidth={3} /> : a.status === 'rejected' ? <X className="size-2.5" strokeWidth={3} /> : <Clock3 className="size-2.5" strokeWidth={3} />}
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate text-[0.8125rem] font-semibold text-fg">{a.name}</span>
                      <PersonTags membershipId={a.membershipId} name={a.name} />
                      <StatusChip status={a.status} />
                    </div>
                    <div className="truncate text-[0.6875rem] text-fg-muted">{a.part === 'primary' ? 'Primary approver' : 'Additional approver'} · {[a.levelLabel, a.designation].filter(Boolean).join(' · ')}{a.decidedAt ? ` · ${at(a.decidedAt)}` : ''}</div>
                    {a.comment && <blockquote className="mt-1.5 rounded-lg rounded-tl-none bg-bg-subtle px-3 py-2 text-[0.8125rem] text-fg" data-testid="approver-comment">“{a.comment}”</blockquote>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {r.cc.length > 0 && (
            <section aria-labelledby="cc" className="rounded-2xl border border-border bg-surface p-5 shadow-card">
              <h2 id="cc" className="mb-1 flex items-center gap-1.5 text-[0.9375rem] font-semibold text-fg"><Eye className="size-4 text-fg-subtle" /> CC participants</h2>
              <p className="mb-3 text-xs text-fg-muted">Told about the request and its decision; they do not approve.</p>
              <ul className="grid gap-2" data-testid="request-cc">
                {r.cc.map((c) => (
                  <li key={c.membershipId} className="flex items-center gap-2"><Avatar name={c.name} size={28} /><span className="min-w-0"><span className="block truncate text-[0.8125rem] font-medium">{c.name}</span><span className="block truncate text-[0.6875rem] text-fg-muted">{c.levelLabel}</span></span></li>
                ))}
              </ul>
            </section>
          )}
          {r.approvalId && (
            <Link href={`/approvals/${r.approvalId}`} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Open in Approvals <ArrowRight className="size-3.5" /></Link>
          )}
        </div>
      </div>
    </>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-fg-subtle">{label}</dt><dd className="mt-0.5 break-words font-medium text-fg">{value}</dd></div>;
}
