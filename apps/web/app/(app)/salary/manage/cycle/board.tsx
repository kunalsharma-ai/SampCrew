'use client';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, Input, Select, Table, TBody, TD, TH, THead, TR, Textarea } from '@crew/ui';
import { Field } from '../../field';
import { AlertTriangle, Download, Mail, PauseCircle, PlayCircle, Plus, RotateCcw } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/api';
import { addAdjustmentAction, advanceMonthAction, generateMonthAction, holdAction, recordPaymentsAction, resendAction, sendBackAction, sendPayslipsAction } from '../../actions';
import type { CycleStatement, CycleView } from '../../types';
import { EMAIL_LABEL, EMAIL_TONE, PAYMENT_TONE, dateLabel, money } from '../../ui';

const HISTORY_ACTION: Record<string, string> = { calculated: 'Calculated', recalculated: 'Recalculated', advanced: 'Moved on', sent_back: 'Sent back', payment: 'Payment' };

type Msg = { tone: 'success' | 'danger'; text: string } | null;

function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, ok?: (r: ActionResult<unknown>) => string | undefined, after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { tone: 'success', text: ok?.(r) ?? r.message ?? 'Done' } : { tone: 'danger', text: r.message });
    if (r.ok) {
      after?.();
      router.refresh();
    }
  });
  return { msg, setMsg, pending, run };
}

export function GenerateButton({ month, label }: { month: string; label: string }) {
  const { msg, pending, run } = useRun();
  return (
    <div className="grid justify-items-end gap-1">
      <Button size="sm" loading={pending} onClick={() => run(() => generateMonthAction(month))} data-testid="cycle-generate">{label}</Button>
      {msg?.tone === 'danger' && <span className="text-xs text-danger">{msg.text}</span>}
    </div>
  );
}

/** The month's statements with what the caller may do next: the next stage, send back, hold, adjust, pay, email. */
export function CycleBoard({ view }: { view: CycleView }) {
  const { msg, pending, run } = useRun();
  const can = view.can!;
  const c = view.cycle!;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [back, setBack] = useState<string | null>(null);
  const [adjustFor, setAdjustFor] = useState<CycleStatement | null>(null);
  const [holdFor, setHoldFor] = useState<CycleStatement | null>(null);
  const [resendFor, setResendFor] = useState<CycleStatement | null>(null);
  const [pay, setPay] = useState<{ open: boolean; status: 'processing' | 'paid' | 'on_hold'; reference: string; paidOn: string; note: string }>({ open: false, status: 'paid', reference: '', paidOn: new Date().toISOString().slice(0, 10), note: '' });
  const rows = view.statements;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const chosen = picked.size ? [...picked] : rows.map((r) => r.id);
  const issues = rows.filter((r) => r.exceptions.length || r.warnings.length);

  return (
    <>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card>
        <CardHeader title="Review and approve" description="Move the month to its next stage once it has been checked. Finalising locks it, numbers the payslips, tells everyone their pay date and emails the payslips." />
        <CardBody className="grid gap-3">
          {can.next && (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Note for the record (optional)" className="min-w-[14rem] flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Checked against attendance" /></Field>
              <Button loading={pending} disabled={!can.next.allowed} onClick={() => run(() => advanceMonthAction(view.month, note.trim() || null), (r) => {
                const d = (r as { data?: { status: string; payslips?: number; emailed?: number } }).data;
                return d?.status === 'finalised' ? `${view.monthLabel} is finalised: ${d.payslips} payslips generated, ${d.emailed ?? 0} emailed.` : 'Moved to the next stage.';
              }, () => setNote(''))} data-testid="cycle-advance">{can.next.label}</Button>
              {can.sendBack && <Button variant="secondary" onClick={() => setBack('')} data-testid="cycle-send-back"><RotateCcw className="size-4" aria-hidden />Send back</Button>}
              {can.recalculate && <Button variant="ghost" loading={pending} onClick={() => run(() => generateMonthAction(view.month), () => 'Recalculated with the latest leave, attendance and salaries.')} data-testid="cycle-recalculate">Recalculate</Button>}
            </div>
          )}
          {can.next && !can.next.allowed && <p className="text-xs text-fg-muted">The Super Workspace has not given your HR Workspace this step (Settings &gt; Workspace Permissions &gt; Salary Management).</p>}
          {!can.next && (
            <div className="flex flex-wrap gap-2">
              {can.pay && <Button onClick={() => setPay((p) => ({ ...p, open: true }))} data-testid="cycle-record-payment">Record payment{picked.size ? ` (${picked.size})` : ' for everyone'}</Button>}
              {can.email && <Button variant="secondary" loading={pending} onClick={() => run(() => sendPayslipsAction(view.month, picked.size ? [...picked] : null), (r) => { const d = (r as { data?: { queued: number; skipped: number } }).data; return `${d?.queued ?? 0} payslip email(s) on their way${d?.skipped ? `, ${d.skipped} already sent` : ''}.`; })} data-testid="cycle-send-payslips"><Mail className="size-4" aria-hidden />Email payslips{picked.size ? ` (${picked.size})` : ''}</Button>}
              {can.export && <a href={`/salary-export?from=${view.month}&to=${view.month}&format=xlsx`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3.5 text-sm font-medium hover:bg-bg-subtle"><Download className="size-4" aria-hidden />Excel</a>}
            </div>
          )}
          {issues.length > 0 && (
            <Alert tone="warning" title={`${issues.length} ${issues.length === 1 ? 'person needs' : 'people need'} a look`}>
              <ul className="list-disc pl-4">{issues.slice(0, 8).map((r) => <li key={r.id}><span className="font-medium">{r.name}:</span> {[...new Set([...r.exceptions, ...r.warnings])].join(" ")}</li>)}</ul>
            </Alert>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Salaries this month" description="Click a name for the full working. Select people to pay, hold or email only them." />
        <Table aria-label="Salaries this month">
          <THead>
            <tr>
              <TH className="w-8"><input type="checkbox" aria-label="Select everyone" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))} /></TH>
              <TH>Employee</TH><TH className="text-right">Paid days</TH><TH className="text-right">Gross</TH><TH className="text-right">Leave</TH><TH className="text-right">PF / ESI</TH><TH className="text-right">Net pay</TH><TH>Pay date</TH><TH>Payment</TH><TH>Payslip</TH><TH><span className="sr-only">Actions</span></TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} data-testid={`cycle-row-${r.code}`}>
                <TD><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></TD>
                <TD>
                  <Link href={`/salary/manage/employees/${r.employeeId}?month=${view.month}`} className="font-medium text-accent hover:underline">{r.name}</Link>
                  <div className="text-xs text-fg-muted"><span className="font-mono">{r.code}</span>{r.department ? ` · ${r.department}` : ''} · {r.categoryLabel}</div>
                  {r.status === 'on_hold' && <Badge tone="danger">On hold{r.holdReason ? `: ${r.holdReason}` : ''}</Badge>}
                  {(r.exceptions.length > 0 || r.warnings.length > 0) && <AlertTriangle className="ml-1 inline size-3.5 text-warning" aria-label="Needs a look" />}
                </TD>
                <TD className="text-right tabular-nums">{r.paidDays}</TD>
                <TD className="text-right tabular-nums">{money(r.gross, r.currency, { paise: true })}</TD>
                <TD className="text-right tabular-nums text-danger">{r.leaveDeduction !== '0.00' ? money(r.leaveDeduction, r.currency, { paise: true }) : '–'}</TD>
                <TD className="text-right tabular-nums">{money(r.pf, r.currency)}{r.esiApplies ? ` / ${money(r.esi, r.currency)}` : ''}</TD>
                <TD className="text-right font-semibold tabular-nums">{money(r.net, r.currency, { paise: true })}</TD>
                <TD className="text-fg-muted">{dateLabel(r.payDate)}</TD>
                <TD><Badge tone={PAYMENT_TONE[r.paymentStatus]} dot>{r.paymentStatus === 'paid' && r.paidOn ? `Paid ${dateLabel(r.paidOn)}` : r.paymentStatusLabel}</Badge></TD>
                <TD>
                  {r.payslipNumber ? <a href={`/salary-pdf/${r.id}`} className="font-mono text-xs text-accent hover:underline">{r.payslipNumber}</a> : <span className="text-xs text-fg-subtle">After approval</span>}
                  {r.payslipNumber && <div><Badge tone={EMAIL_TONE[r.emailStatus]}>{EMAIL_LABEL[r.emailStatus] ?? r.emailStatus}</Badge>{r.emailTo && <span className="ml-1 text-xs text-fg-muted">{r.emailTo}</span>}</div>}
                </TD>
                <TD>
                  <div className="flex justify-end gap-1">
                    {can.adjust && <Button size="sm" variant="ghost" onClick={() => setAdjustFor(r)} aria-label={`Add an adjustment for ${r.name}`}><Plus className="size-3.5" aria-hidden />Adjust</Button>}
                    {can.hold && (r.status === 'on_hold'
                      ? <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => holdAction(r.id, false, null))}><PlayCircle className="size-3.5" aria-hidden />Release</Button>
                      : <Button size="sm" variant="ghost" onClick={() => setHoldFor(r)}><PauseCircle className="size-3.5" aria-hidden />Hold</Button>)}
                    {can.email && r.payslipNumber && <Button size="sm" variant="ghost" onClick={() => setResendFor(r)}><Mail className="size-3.5" aria-hidden />Resend</Button>}
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      {c.history.length > 0 && (
        <Card>
          <CardHeader title="Payroll history" description="Every stage, send-back and payment for this month, newest first." />
          <CardBody>
            <ol className="grid gap-2 text-sm">
              {c.history.map((h, i) => (
                <li key={i} className="flex flex-wrap gap-x-2 border-b border-border/60 pb-2 text-fg-muted">
                  <span className="font-medium text-fg">{HISTORY_ACTION[h.action] ?? h.action}</span>
                  {h.from && h.to && h.from !== h.to && <span>{h.from.replace(/_/g, ' ')} → {h.to.replace(/_/g, ' ')}</span>}
                  {h.byName && <span>by {h.byName}</span>}
                  <span>{new Date(h.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  {h.note && <span className="w-full text-fg">“{h.note}”</span>}
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      )}

      <Dialog open={back !== null} onClose={() => setBack(null)} title="Send back for corrections" description="The month returns to Calculated. Say what needs changing."
        footer={<><Button variant="ghost" onClick={() => setBack(null)}>Cancel</Button><Button disabled={(back ?? '').trim().length < 3} loading={pending} onClick={() => run(() => sendBackAction(view.month, back!.trim()), undefined, () => setBack(null))}>Send back</Button></>}>
        <Field label="Reason" required><Textarea value={back ?? ''} onChange={(e) => setBack(e.target.value)} maxLength={500} rows={3} /></Field>
      </Dialog>

      <AdjustDialog row={adjustFor} month={view.month} onClose={() => setAdjustFor(null)} run={run} pending={pending} />

      <Dialog open={!!holdFor} onClose={() => setHoldFor(null)} title={`Hold ${holdFor?.name ?? ''}'s salary`} description="A held salary is left out of payment and payslips until it is released."
        footer={<HoldFooter row={holdFor} run={run} pending={pending} onDone={() => setHoldFor(null)} />}>
        <p className="text-sm text-fg-muted">Net pay {holdFor ? money(holdFor.net, holdFor.currency, { paise: true }) : ''}.</p>
      </Dialog>

      <Dialog open={!!resendFor} onClose={() => setResendFor(null)} title={`Resend ${resendFor?.name ?? ''}'s payslip`} description={`It goes to ${resendFor?.emailTo ?? 'their registered email'} again, and the resend is kept in the history.`}
        footer={<ReasonFooter label="Resend" pending={pending} onSubmit={(reason) => run(() => resendAction(resendFor!.id, reason), undefined, () => setResendFor(null))} />}>
        <span />
      </Dialog>

      <Dialog open={pay.open} onClose={() => setPay((p) => ({ ...p, open: false }))} title={`Record payment for ${picked.size || rows.length} ${(picked.size || rows.length) === 1 ? 'person' : 'people'}`} description="Mark the bank transfer. Paid salaries tell each person."
        footer={<><Button variant="ghost" onClick={() => setPay((p) => ({ ...p, open: false }))}>Cancel</Button><Button loading={pending} onClick={() => run(() => recordPaymentsAction({ statementIds: chosen, status: pay.status, reference: pay.reference.trim() || null, paidOn: pay.status === 'paid' ? pay.paidOn : null, note: pay.note.trim() || null }), undefined, () => { setPay((p) => ({ ...p, open: false })); setPicked(new Set()); })} data-testid="payment-save">Save</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status"><Select value={pay.status} onChange={(e) => setPay((p) => ({ ...p, status: e.target.value as typeof p.status }))}><option value="paid">Paid</option><option value="processing">Payment processing</option><option value="on_hold">On hold</option></Select></Field>
          {pay.status === 'paid' && <Field label="Paid on"><Input type="date" value={pay.paidOn} onChange={(e) => setPay((p) => ({ ...p, paidOn: e.target.value }))} /></Field>}
          <Field label="Bank reference (optional)"><Input value={pay.reference} maxLength={80} onChange={(e) => setPay((p) => ({ ...p, reference: e.target.value }))} placeholder="NEFT / UTR" /></Field>
          <Field label="Note (optional)"><Input value={pay.note} maxLength={300} onChange={(e) => setPay((p) => ({ ...p, note: e.target.value }))} /></Field>
        </div>
      </Dialog>
    </>
  );
}

type Run = ReturnType<typeof useRun>['run'];

function HoldFooter({ row, run, pending, onDone }: { row: CycleStatement | null; run: Run; pending: boolean; onDone: () => void }) {
  return <ReasonFooter label="Hold salary" pending={pending} onSubmit={(reason) => row && run(() => holdAction(row.id, true, reason), undefined, onDone)} />;
}

function ReasonFooter({ label, pending, onSubmit }: { label: string; pending: boolean; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="flex w-full flex-wrap items-end gap-2">
      <Field label="Reason" required className="min-w-[12rem] flex-1"><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      <Button disabled={reason.trim().length < 3} loading={pending} onClick={() => onSubmit(reason.trim())}>{label}</Button>
    </div>
  );
}

function AdjustDialog({ row, month, onClose, run, pending }: { row: CycleStatement | null; month: string; onClose: () => void; run: Run; pending: boolean }) {
  const [f, setF] = useState({ kind: 'earning' as 'earning' | 'deduction', label: '', amount: '', reason: '' });
  const ok = f.label.trim().length >= 2 && /^\d+(\.\d{1,2})?$/.test(f.amount) && Number(f.amount) > 0 && f.reason.trim().length >= 3;
  return (
    <Dialog open={!!row} onClose={onClose} title={`Adjustment for ${row?.name ?? ''}`} description="A one-off earning or deduction for this month (KRA, bonus, arrears, a recovery). The month is recalculated and the review starts again."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={pending} onClick={() => row && run(() => addAdjustmentAction({ employeeId: row.employeeId, month, kind: f.kind, label: f.label.trim(), amount: f.amount, reason: f.reason.trim() }), undefined, () => { setF({ kind: 'earning', label: '', amount: '', reason: '' }); onClose(); })} data-testid="adjust-save">Add</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'earning' | 'deduction' })}><option value="earning">Earning (added)</option><option value="deduction">Deduction (taken off)</option></Select></Field>
        <Field label="Name on the payslip" required><Input value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="KRA" list="adjust-labels" /></Field>
        <datalist id="adjust-labels"><option value="KRA" /><option value="Internet Allowance" /><option value="Bonus" /><option value="Arrears" /><option value="Advance recovery" /><option value="Health insurance" /></datalist>
        <Field label="Amount" required><Input value={f.amount} inputMode="decimal" onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="2500" /></Field>
        <Field label="Reason" required><Input value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="October KRA payout" /></Field>
      </div>
    </Dialog>
  );
}
