'use client';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Textarea, buttonClass } from '@crew/ui';
import { Award, Download, ExternalLink, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useRunner } from '../../../recruitment/use-runner';
import { revokeCertificateAction } from '../../actions';
import { dateLabel } from '../../labels';
import type { IssuedCertificate } from '../../types';

function RevokeDialog({ cert, onClose }: { cert: IssuedCertificate; onClose: () => void }) {
  const { pending, notice, run } = useRunner();
  const [reason, setReason] = useState('');
  const restore = !!cert.revokedAt;
  return (
    <Dialog open onClose={onClose} title={restore ? 'Restore this certificate?' : 'Withdraw this certificate?'} description={`${cert.employeeName} · ${cert.courseTitle} · ${cert.certificateNo}`}>
      <div className="grid gap-3">
        <p className="text-sm text-fg-muted">{restore ? 'The verification page will show it as valid again.' : 'Its verification page will say it was withdrawn, and the learner can no longer download it.'}</p>
        {!restore && <Field label="Reason" hint="At least 3 characters. Kept in the activity log.">{(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="revoke-reason" />}</Field>}
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={restore ? 'primary' : 'danger'} loading={pending} disabled={!restore && reason.trim().length < 3} data-testid="confirm-revoke"
            onClick={() => run(async () => { const r = await revokeCertificateAction(cert.id, reason.trim(), restore); if (r.ok) onClose(); return r; })}>
            {restore ? 'Restore' : 'Withdraw'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Every certificate issued to the people you may report on, with download, verification and (Super Workspace) withdraw. */
export function CertificateList({ items, canRevoke }: { items: IssuedCertificate[]; canRevoke: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<IssuedCertificate | null>(null);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? items.filter((c) => `${c.employeeName} ${c.courseTitle} ${c.certificateNo} ${c.category}`.toLowerCase().includes(t)) : items;
  }, [items, q]);
  const active = items.filter((c) => !c.revokedAt).length;
  if (!items.length) return <EmptyState icon={<Award className="size-5" />} title="No certificates yet" description="When someone completes a course that gives a certificate, it shows here with its verification link." />;
  return (
    <Card data-testid="certificate-list">
      <CardHeader title={`${active} certificate${active === 1 ? '' : 's'} issued`} description={items.length > active ? `${items.length - active} withdrawn` : 'Each one has a QR code and a public page that confirms it is genuine.'} action={
        <label className="relative block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Employee, course or number" aria-label="Search certificates" className="pl-8" />
        </label>
      } />
      <CardBody className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((c, i) => (
          <div key={c.id} className={`ln-rise ln-card relative grid gap-2 overflow-hidden rounded-xl border border-border bg-bg-elevated p-4 ${c.revokedAt ? 'opacity-70' : ''}`} style={{ ['--i' as string]: i }} data-testid="issued-certificate">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent"><Award className="size-5" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{c.employeeName}</p>
                <p className="truncate text-sm text-fg-muted">{c.courseTitle}</p>
              </div>
              {c.revokedAt ? <Badge tone="danger">Withdrawn</Badge> : <Badge tone="success">Valid</Badge>}
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <dt className="text-fg-muted">Number</dt><dd className="font-mono">{c.certificateNo}</dd>
              <dt className="text-fg-muted">Completed</dt><dd>{dateLabel(c.completedOn)}</dd>
              {c.scorePercent !== null && <><dt className="text-fg-muted">Score</dt><dd>{c.scorePercent}%</dd></>}
              {c.revokedAt && <><dt className="text-fg-muted">Reason</dt><dd>{c.revokedReason}</dd></>}
            </dl>
            <div className="mt-1 flex flex-wrap gap-2">
              {!c.revokedAt && <a href={`/learning-certificates/${c.enrolmentId}?for=learner`} className={buttonClass('secondary', 'sm')} data-testid="download-issued"><Download className="size-4" aria-hidden />PDF</a>}
              <a href={`/certificates/${c.verifyCode}`} target="_blank" rel="noreferrer" className={buttonClass('ghost', 'sm')}><ExternalLink className="size-4" aria-hidden />Verify page</a>
              {canRevoke && <Button size="sm" variant="ghost" onClick={() => setOpen(c)} data-testid="revoke-certificate">{c.revokedAt ? 'Restore' : 'Withdraw'}</Button>}
            </div>
          </div>
        ))}
        {!shown.length && <p className="text-sm text-fg-muted">Nothing matches “{q}”.</p>}
      </CardBody>
      {open && <RevokeDialog cert={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}
