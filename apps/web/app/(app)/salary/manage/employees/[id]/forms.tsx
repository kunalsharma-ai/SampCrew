'use client';
import { PAY_CATEGORIES, PAY_CATEGORY_LABEL, type SalaryProfile } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Input, Select } from '@crew/ui';
import { Field } from '../../../field';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import { removeAdjustmentAction, saveProfileAction } from '../../../actions';
import { money } from '../../../ui';

const TRI: Record<string, string> = { auto: 'By the salary policy', yes: 'Always', no: 'Never' };

/** The person's payroll settings: category, own pay day, PF / ESI / PT switches, UAN and ESI numbers. Every save needs a reason. */
export function ProfileForm({ employeeId, initial, canEdit }: { employeeId: string; initial: SalaryProfile; canEdit: boolean }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ro = !canEdit;
  const save = () => start(async () => {
    const r = await saveProfileAction(employeeId, { ...p, reason });
    setMsg(r.ok ? { tone: 'success', text: 'Saved. Months not yet final use these settings.' } : { tone: 'danger', text: r.message });
    if (r.ok) { setReason(''); router.refresh(); }
  });
  return (
    <Card data-testid="salary-profile">
      <CardHeader title="Payroll settings for this person" description="Exceptions to the company salary policy for this person only. Leave on “By the salary policy” unless they differ." />
      <CardBody className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {ro && <Alert tone="info">The Super Workspace has not allowed your HR Workspace to edit employee salaries.</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pay category"><Select value={p.category ?? ''} disabled={ro} onChange={(e) => setP({ ...p, category: (e.target.value || null) as SalaryProfile['category'] })}><option value="">From their status and employment type</option>{PAY_CATEGORIES.map((c) => <option key={c} value={c}>{PAY_CATEGORY_LABEL[c]}</option>)}</Select></Field>
          <Field label="Own pay day"><Select value={p.payDay ?? ''} disabled={ro} onChange={(e) => setP({ ...p, payDay: e.target.value ? Number(e.target.value) : null })}><option value="">From the salary policy</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
          <Field label="Provident Fund"><Select value={p.pf} disabled={ro} onChange={(e) => setP({ ...p, pf: e.target.value as SalaryProfile['pf'] })}>{Object.entries(TRI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="ESI"><Select value={p.esi} disabled={ro} onChange={(e) => setP({ ...p, esi: e.target.value as SalaryProfile['esi'] })}>{Object.entries(TRI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Professional tax"><Select value={p.pt} disabled={ro} onChange={(e) => setP({ ...p, pt: e.target.value as SalaryProfile['pt'] })}>{Object.entries(TRI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Voluntary PF (% of PF wages)"><Input value={p.vpfPercent ?? ''} disabled={ro} inputMode="decimal" onChange={(e) => setP({ ...p, vpfPercent: e.target.value || null })} placeholder="None" /></Field>
          <Field label="UAN"><Input value={p.uan ?? ''} disabled={ro} maxLength={20} onChange={(e) => setP({ ...p, uan: e.target.value || null })} /></Field>
          <Field label="ESI number"><Input value={p.esiNumber ?? ''} disabled={ro} maxLength={20} onChange={(e) => setP({ ...p, esiNumber: e.target.value || null })} /></Field>
        </div>
        {!ro && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Reason for the change" required className="min-w-[14rem] flex-1"><Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Opted out of PF (declaration on file)" /></Field>
            <Button loading={pending} disabled={reason.trim().length < 3} onClick={save} data-testid="profile-save">Save</Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function AdjustmentList({ month, items, canAdd }: { month: string; items: { id: string; kind: string; label: string; amount: string; reason: string }[]; canAdd: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const retryDelete = useDeleteRetry();
  return (
    <Card>
      <CardHeader title="Adjustments this month" description={canAdd ? 'One-off earnings and deductions. Add one from Monthly payroll.' : 'One-off earnings and deductions in this month.'} />
      <CardBody>
        {err && <Alert tone="danger">{err}</Alert>}
        {items.length ? (
          <ul className="divide-y divide-border text-sm">
            {items.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{a.label}</span> <span className="text-xs text-fg-muted">{a.reason}</span></span>
                <span className="flex items-center gap-2 tabular-nums"><span className={a.kind === 'deduction' ? 'text-danger' : 'text-success'}>{a.kind === 'deduction' ? '−' : '+'}{money(a.amount)}</span>
                  {canAdd && <button type="button" aria-label={`Remove ${a.label}`} disabled={pending} onClick={() => start(async () => { const r = await retryDelete(() => removeAdjustmentAction(a.id), a.label); if (!r.ok) setErr(r.message); else router.refresh(); })} className="rounded p-1 text-fg-subtle hover:text-danger"><Trash2 className="size-4" /></button>}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-fg-muted">None in {month}.</p>}
      </CardBody>
    </Card>
  );
}
