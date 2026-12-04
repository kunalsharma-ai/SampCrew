'use client';
import {
  blankBreakup, compensationTotals, INVITATION_STATUS_LABEL, INVITE_DELIVERY_LABEL, moneyLabel, payWindowLabel, toMinor,
  type CompensationLineInput, type CompensationSettings, type InvitationView, type InviteDelivery,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, Field, Input } from '@crew/ui';
import { Copy, Mail, Pencil, Wrench } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { correctCompensationAction, reviseCompensationAction, sendInvitationAction } from '../actions';
import { breakupError, CompensationAnnexure, DeliveryChoice, SalaryBreakupEditor } from '../hire-parts';

export interface CompensationView {
  id: string; currency: string; lines: { key: string; label: string; kind: string; monthly: string }[]; effectiveFrom: string; payDayFrom: number; payDayTo: number; note: string | null;
  totals: { grossMonthly: string; grossAnnual: string; variableMonthly: string; benefitsMonthly: string; deductionsMonthly: string; takeHomeMonthly: string; takeHomeAnnual?: string; ctcMonthly: string; ctcAnnual: string };
  createdBy: string | null; createdAt: string; correctedAt?: string | null; correctedBy?: string | null;
}

/** The salary breakup on the profile: the current one, earlier revisions, and a new revision from a date. */
export function CompensationCard({ employeeId, data, settings, canEdit, joining, person }: { employeeId: string; data: { current: CompensationView | null; history: CompensationView[] }; settings: CompensationSettings | null; canEdit: boolean; joining: string | null; person?: { name: string; joining: string | null; position: string | null; department: string | null } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Correcting a salary entered wrongly changes that revision itself (3 December 2026); revising starts a new one.
  const [fixing, setFixing] = useState<CompensationView | null>(null);
  const [reason, setReason] = useState('');
  const c = data.current;
  const startLines = (of: CompensationView | null = c): CompensationLineInput[] => {
    const base = settings ? blankBreakup(settings.components) : [];
    const cur = (of?.lines ?? []) as CompensationLineInput[];
    return [...base.map((b) => ({ ...b, monthly: cur.find((x) => x.key === b.key)?.monthly ?? '' })), ...cur.filter((x) => !base.some((b) => b.key === x.key))];
  };
  const [lines, setLines] = useState<CompensationLineInput[]>(startLines);
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  const [days, setDays] = useState({ from: c?.payDayFrom ?? settings?.payDayFrom ?? 1, to: c?.payDayTo ?? settings?.payDayTo ?? 7 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const money = (v: string) => moneyLabel(toMinor(v), c?.currency ?? settings?.currency ?? 'INR');
  const save = () => {
    const e = breakupError(lines, from, joining ?? '');
    if (!lines.some((l) => toMinor(l.monthly) > 0)) e.compensation = 'Enter the salary amounts';
    if (fixing && reason.trim().length < 3) e.note = 'Say what was wrong';
    setErrors(e);
    if (Object.keys(e).length) return;
    start(async () => {
      const body = { currency: (fixing ?? c)?.currency ?? settings?.currency ?? 'INR', effectiveFrom: from, payDayFrom: days.from, payDayTo: days.to, lines: lines.filter((l) => toMinor(l.monthly) > 0).map((l) => ({ ...l, monthly: l.monthly.replace(/[,\s]/g, '') })) };
      const r = fixing ? await correctCompensationAction(employeeId, fixing.id, { ...body, note: reason.trim() }) : await reviseCompensationAction(employeeId, body);
      if (!r.ok) { setError(r.message); return; }
      setOpen(false);
      setFixing(null);
      router.refresh();
    });
  };
  const openRevise = () => { setFixing(null); setError(null); setErrors({}); setLines(startLines()); setFrom(new Date().toISOString().slice(0, 10)); setOpen(true); };
  const openFix = (h: CompensationView) => {
    setFixing(h); setReason(''); setError(null); setErrors({}); setLines(startLines(h)); setFrom(h.effectiveFrom); setDays({ from: h.payDayFrom, to: h.payDayTo }); setOpen(true);
  };
  return (
    <Card data-testid="compensation-card">
      <CardHeader title="Compensation" description={c ? `${payWindowLabel(c.payDayFrom, c.payDayTo)} · effective ${c.effectiveFrom}` : 'No salary breakup recorded yet.'}
        action={canEdit ? (
          <span className="flex flex-wrap gap-2">
            {c && <Button size="sm" variant="secondary" onClick={() => openFix(c)} data-testid="salary-correct"><Wrench className="size-3.5" /> Correct</Button>}
            <Button size="sm" variant="secondary" onClick={openRevise} data-testid="salary-revise"><Pencil className="size-3.5" /> {c ? 'Revise' : 'Add salary'}</Button>
          </span>
        ) : undefined} />
      <CardBody className="grid gap-4 text-[0.8125rem]">
        {c && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([['Total CTC a year', c.totals.ctcAnnual], ['Fixed pay a year', c.totals.grossAnnual], ['Variable a month', c.totals.variableMonthly], ['In hand a month', c.totals.takeHomeMonthly]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-bg-subtle px-3 py-2"><p className="text-xs text-fg-subtle">{k}</p><p className="font-semibold tabular-nums">{money(v)}</p></div>
              ))}
            </div>
            <CompensationAnnexure lines={c.lines} currency={c.currency} components={settings?.components} person={person} />
            {c.correctedAt && <p className="text-xs text-fg-subtle" data-testid="salary-corrected">Corrected {new Date(c.correctedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}{c.correctedBy ? ` by ${c.correctedBy}` : ''}{c.note ? `: ${c.note}` : ''}</p>}
            {data.history.length > 1 && (
              <details>
                <summary className="cursor-pointer text-xs text-fg-subtle">Earlier revisions ({data.history.length - 1})</summary>
                <ul className="mt-2 grid gap-1 text-xs text-fg-muted">
                  {data.history.filter((h) => h.id !== c.id).map((h) => (
                    <li key={h.id}>From {h.effectiveFrom}: {money(h.totals.ctcAnnual)} a year ({money(h.totals.grossMonthly)} gross a month){h.createdBy ? `, by ${h.createdBy}` : ''}
                      {canEdit && <button type="button" className="ml-2 font-medium text-accent hover:underline" onClick={() => openFix(h)}>Correct</button>}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </CardBody>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title={fixing ? 'Correct the salary' : c ? 'Revise the salary' : 'Add the salary'}
        description={fixing ? `Fix amounts entered wrongly in the salary from ${fixing.effectiveFrom}. The salary itself is changed, not followed by a new revision; the change and its reason are kept in the audit trail.` : 'A revision starts on the date you choose; earlier ones stay in the history.'}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={pending} data-testid="salary-save">{fixing ? 'Save correction' : 'Save'}</Button></>}>
        {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
        {fixing && (
          <div className="mb-4">
            <Field label="What was wrong" required error={errors.note} hint="For example: Basic entered as 2500 instead of 25000">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} data-testid="salary-reason" />}</Field>
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SalaryBreakupEditor components={settings?.components} currency={c?.currency ?? settings?.currency ?? 'INR'} lines={lines} onLines={setLines} effectiveFrom={from} onEffectiveFrom={setFrom}
            payDayFrom={days.from} payDayTo={days.to} onPayDays={(f, t) => setDays({ from: f, to: t })} joining={joining ?? ''} errors={errors} canSetUp={settings?.canChange ?? false} />
        </div>
        <p className="mt-3 text-xs text-fg-subtle">New CTC: {moneyLabel(compensationTotals(lines).ctcAnnual, c?.currency ?? settings?.currency ?? 'INR')} a year.</p>
      </Dialog>
    </Card>
  );
}

const TONE = { sending: 'warning', sent: 'success', not_sent: 'warning', failed: 'danger' } as const;

/** The welcome emails sent to this person, their delivery, and sending it (again) with a new temporary password. */
export function InvitationCard({ e, data, canSend }: { e: { id: string; displayName: string; workEmail: string | null; personalEmail: string | null; signedIn: boolean }; data: { items: InvitationView[]; mailReady: boolean }; canSend: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deliverTo, setDeliverTo] = useState<InviteDelivery>('work');
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    setError(null);
    const r = await sendInvitationAction(e.id, deliverTo);
    if (!r.ok || !r.data) { setError(r.ok ? 'Not sent' : r.message); return; }
    setOpen(false);
    if (!r.data.mailReady) setPassword(r.data.temporaryPassword);
    router.refresh();
  });
  return (
    <Card data-testid="invitation-card">
      <CardHeader title="Welcome email" description={data.items.length ? `Sent ${data.items.length} ${data.items.length === 1 ? 'time' : 'times'}` : 'Not sent yet.'}
        action={canSend && !e.signedIn && e.workEmail ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="send-invitation"><Mail className="size-3.5" /> {data.items.length ? 'Send again' : 'Send invitation'}</Button> : undefined} />
      <CardBody className="grid gap-3 text-[0.8125rem]">
        {!data.mailReady && <Alert tone="warning">Email is not set up for your company yet, so welcome emails wait. Set it up in Settings &gt; Email.</Alert>}
        {e.signedIn && <p className="text-fg-muted">{e.displayName} has signed in with their own password.</p>}
        {password && (
          <Alert tone="info" title="Temporary password">
            Hand this over: <code className="font-mono">{password}</code>{' '}
            <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => navigator.clipboard.writeText(password)}><Copy className="size-3" /> Copy</button>. It is not shown again.
          </Alert>
        )}
        {data.items.length > 0 && (
          <ul className="grid gap-2">
            {data.items.map((inv) => (
              <li key={inv.id} className="rounded-lg border border-border px-3 py-2">
                <p className="text-xs text-fg-subtle">{new Date(inv.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{inv.sentBy ? ` · by ${inv.sentBy}` : ''} · {INVITE_DELIVERY_LABEL[inv.deliverTo]}{inv.documents.length ? ` · ${inv.documents.length} documents` : ''}</p>
                {inv.emails.map((m) => <p key={m.email} className="mt-1 flex flex-wrap items-center gap-2"><span>{m.email}</span><Badge tone={TONE[m.status]}>{INVITATION_STATUS_LABEL[m.status]}</Badge>{m.error && <span className="text-xs text-danger">{m.error}</span>}</p>)}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <Dialog open={open} onClose={() => setOpen(false)} title="Send the welcome email" description="A new temporary password is set and sent with their sign-in name, how to sign in and the documents to upload."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={send} loading={pending}><Mail className="size-4" /> Send</Button></>}>
        {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
        <DeliveryChoice value={deliverTo} onChange={setDeliverTo} workEmail={e.workEmail ?? ''} personalEmail={e.personalEmail ?? ''} />
      </Dialog>
    </Card>
  );
}
