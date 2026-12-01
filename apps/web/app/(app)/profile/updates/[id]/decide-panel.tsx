'use client';
import { Alert, Button, Card, CardHeader, Field, Textarea } from '@crew/ui';
import { CheckCheck, MessageCircleQuestion, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { allDecisions, type FieldDecision, ProfileChangeList } from '@/components/profile-changes';
import type { ProfileUpdateDetail } from '@/lib/types';
import { cancelProfileUpdateAction, decideProfileUpdateAction } from '../../actions';

/**
 * A profile update as HR decides it (and the employee follows it): every change old against new. HR approves all,
 * rejects all with a reason, or marks single changes rejected (each with its reason) and approves the rest in one go.
 */
export function UpdateReview({ u, photoSrc }: { u: ProfileUpdateDetail; photoSrc?: { old: string | null; new: string | null } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [decisions, setDecisions] = useState<Record<string, FieldDecision>>(() => allDecisions(u.changes));
  const [remarks, setRemarks] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const list = Object.values(decisions);
  const rejected = list.filter((d) => d.decision === 'reject').length;
  const approved = list.length - rejected;
  const missingReason = rejected > 0 && !remarks.trim() && list.some((d) => d.decision === 'reject' && !d.reason.trim());

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) => start(async () => {
    const r = await fn();
    setNotice(r.ok ? { tone: 'success', text: r.message ?? 'Done.' } : { tone: 'danger', text: r.message ?? 'Something went wrong.' });
    if (r.ok) router.refresh();
  });
  const submit = () => {
    if (missingReason) { setNotice({ tone: 'danger', text: 'Give a reason for each rejected change, or write remarks for all of them.' }); return; }
    if (!approved) {
      const why = remarks.trim() || list.map((d) => d.reason.trim()).filter(Boolean).join('; ');
      run(() => decideProfileUpdateAction(u.id, 'reject', why));
      return;
    }
    const fields = rejected ? Object.fromEntries(Object.entries(decisions).map(([k, d]) => [k, { decision: d.decision, reason: d.reason.trim() || null }])) : undefined;
    run(() => decideProfileUpdateAction(u.id, 'approve', remarks.trim() || undefined, fields));
  };
  const label = !rejected ? `Approve all ${u.counts.total === 1 ? 'the change' : `${u.counts.total} changes`}` : !approved ? `Reject all ${u.counts.total === 1 ? 'the change' : `${u.counts.total} changes`}` : `Approve ${approved}, reject ${rejected}`;

  return (
    <>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {u.mine && u.status === 'pending' && <Alert tone="info">Waiting for HR. Your profile keeps its current details until HR approves. You can still add more changes from your profile: they join this request.</Alert>}
      {u.mine && u.status === 'info_requested' && <Alert tone="warning" title="HR needs more information">{u.remarks} Update your profile and press Submit again: your changes go back to HR in this same request.</Alert>}
      {u.outcome && <Alert tone={u.status === 'approved' ? 'success' : u.status === 'rejected' ? 'danger' : 'warning'} title={u.outcome}>{u.remarks ? `HR remarks: ${u.remarks}` : u.status === 'approved' ? 'Everything is on the record now.' : 'The approved changes are on the record; the rejected ones show HR\'s reason below.'}</Alert>}
      <Card>
        <CardHeader
          title={u.canDecide ? 'Review every change' : 'Changes'}
          description={u.canDecide ? 'Old against new for every field the employee changed. Open any file or photo to check it. Each change is approved unless you reject it.' : 'Bank and identity numbers show their last characters only.'}
          action={u.canDecide ? (
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => setDecisions(allDecisions(u.changes, 'approve'))}><CheckCheck className="size-4" />Mark all approved</Button>
              <Button size="sm" variant="secondary" onClick={() => setDecisions(allDecisions(u.changes, 'reject'))}><XCircle className="size-4" />Mark all rejected</Button>
            </div>
          ) : undefined}
        />
        <div className="px-5 pb-5">
          <ProfileChangeList changes={u.changes} photoSrc={photoSrc} decisions={u.canDecide ? decisions : undefined} onDecide={u.canDecide ? (id, d) => setDecisions((x) => ({ ...x, [id]: d })) : undefined} />
          {u.note && <p className="mt-4 rounded-lg bg-bg-subtle px-3 py-2 text-sm"><b>Note from {u.employee.name.split(' ')[0]}:</b> {u.note}</p>}
        </div>
      </Card>
      {u.canDecide && (
        <Card data-testid="decision-panel">
          <CardHeader title="Your decision" description="Approved changes go on the official record at once. The employee sees the outcome of every change, with your reasons." />
          <div className="grid gap-4 px-5 pb-5">
            <p className="text-sm" data-testid="decision-summary"><b className="text-success">{approved} to approve</b>{' · '}<b className={rejected ? 'text-danger' : 'text-fg-muted'}>{rejected} to reject</b></p>
            <Field label="Remarks for the employee" hint={rejected ? 'Needed when a rejected change has no reason of its own, and to ask for information.' : 'Optional. Needed to ask for information.'}>
              {(p) => <Textarea {...p} rows={3} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />}
            </Field>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" disabled={remarks.trim().length < 3 || pending} onClick={() => run(() => decideProfileUpdateAction(u.id, 'request_info', remarks.trim()))}><MessageCircleQuestion className="size-4" />Ask for information</Button>
              <Button variant={approved ? 'primary' : 'danger'} loading={pending} onClick={submit} data-testid="decide-submit">{label}</Button>
            </div>
          </div>
        </Card>
      )}
      {u.mine && (u.status === 'pending' || u.status === 'info_requested') && (
        <div className="flex justify-end">
          <Button variant="ghost" loading={pending} onClick={() => run(() => cancelProfileUpdateAction(u.id))}>Withdraw this request</Button>
        </div>
      )}
    </>
  );
}
