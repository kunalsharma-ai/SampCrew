import type { RequestEventView, RequestView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { Ban, Bell, Check, CheckCheck, Mail, MessageSquare, RotateCcw, Send, X } from 'lucide-react';

/** The request's progress and history, shared by the request page and each request in the Requests list. */
export const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

export const EVENT: Record<RequestEventView['action'], { label: string; icon: typeof Check; cls: string }> = {
  submitted: { label: 'Submitted', icon: Send, cls: 'bg-accent text-accent-fg' },
  resubmitted: { label: 'Corrected and sent again', icon: Send, cls: 'bg-accent text-accent-fg' },
  approved: { label: 'Approved', icon: Check, cls: 'bg-success text-on-success' },
  rejected: { label: 'Rejected', icon: X, cls: 'bg-danger text-on-danger' },
  changes_requested: { label: 'Changes requested', icon: RotateCcw, cls: 'bg-info text-on-info' },
  commented: { label: 'Comment', icon: MessageSquare, cls: 'bg-bg-subtle text-fg-muted' },
  cancelled: { label: 'Cancelled', icon: Ban, cls: 'bg-fg-subtle text-white' },
  completed: { label: 'Fully approved', icon: CheckCheck, cls: 'bg-success text-on-success' },
  reminded: { label: 'Approvers reminded', icon: Bell, cls: 'bg-warning text-on-warning' },
  cancellation_requested: { label: 'Cancellation requested', icon: Ban, cls: 'bg-warning text-on-warning' },
  emailed: { label: 'Approval emailed (for records)', icon: Mail, cls: 'bg-[#7c3aed] text-white' },
};

/** Submitted, Pending, then Approved, Rejected or Changes Requested: where the request is now. */
export function Progress({ r }: { r: RequestView }) {
  const end = r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Rejected' : r.status === 'changes_requested' ? 'Changes requested' : r.status === 'cancelled' ? 'Cancelled' : 'Decision';
  const steps = [{ label: 'Submitted', done: true }, { label: 'Pending', done: r.status !== 'pending', current: r.status === 'pending' }, { label: end, done: r.status !== 'pending', current: r.status !== 'pending' }];
  const tone = r.status === 'approved' ? 'bg-success' : r.status === 'rejected' ? 'bg-danger' : r.status === 'changes_requested' ? 'bg-info' : r.status === 'cancelled' ? 'bg-fg-subtle' : 'bg-accent';
  return (
    <ol className="flex items-center gap-2" aria-label="Progress" data-testid="request-progress">
      {steps.map((s, i) => (
        <li key={s.label} className="flex min-w-0 flex-1 items-center gap-2">
          <span className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-bold', s.done || s.current ? `${i === 2 ? tone : 'bg-accent'} text-white` : 'bg-bg-subtle text-fg-muted')}>{i + 1}</span>
          <span className={cn('truncate text-xs font-medium', s.current ? 'text-fg' : 'text-fg-muted')}>{s.label}</span>
          {i < 2 && <span className={cn('h-0.5 flex-1 rounded', s.done ? 'bg-accent/60' : 'bg-border')} aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

