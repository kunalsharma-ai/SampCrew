'use client';
import { PAY_CATEGORIES, PAY_CATEGORY_LABEL, SALARY_DIVISOR_LABEL, SALARY_DIVISORS, SALARY_RULE_TYPE_LABEL, SALARY_RULE_TYPES, SALARY_STAGE_LABEL, SALARY_STAGES, type SalaryPolicy, type SalaryRule } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input, Select, Switch, Textarea } from '@crew/ui';
import { Field } from '../../field';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { savePolicyAction } from '../../actions';
import type { PolicyView } from '../../types';
import { dateLabel } from '../../ui';

const firstOfNextMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
};

export function PolicyForm({ data }: { data: PolicyView }) {
  const router = useRouter();
  const [p, setP] = useState<SalaryPolicy>({ ...data.policy, effectiveFrom: data.isDefault ? `${new Date().toISOString().slice(0, 7)}-01` : firstOfNextMonth(), note: null });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const can = data.can;
  const anyEdit = can['salary.pf'] || can['salary.esi'] || can['salary.other_deductions'] || can['salary.components_add'] || can['salary.components_edit'];
  const set = <K extends keyof SalaryPolicy>(k: K, v: SalaryPolicy[K]) => setP((x) => ({ ...x, [k]: v }));
  const basisOptions = data.components.filter((c) => c.kind === 'earning');
  const save = () => start(async () => {
    const r = await savePolicyAction(p);
    setMsg(r.ok ? { tone: 'success', text: `Saved from ${dateLabel(p.effectiveFrom)}. Months not yet final are recalculated with it when you next calculate them.` } : { tone: 'danger', text: r.message });
    if (r.ok) router.refresh();
  });
  const rule = (i: number, patch: Partial<SalaryRule>) => set('rules', p.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const basisPicker = (value: string[], onChange: (v: string[]) => void, disabled: boolean, allowGross = false) => (
    <div className="flex flex-wrap gap-1.5">
      {allowGross && <Chip on={value.includes('gross')} disabled={disabled} onClick={() => onChange(value.includes('gross') ? value.filter((x) => x !== 'gross') : ['gross'])}>All fixed earnings</Chip>}
      {basisOptions.map((c) => <Chip key={c.key} on={value.includes(c.key)} disabled={disabled} onClick={() => onChange(value.includes(c.key) ? value.filter((x) => x !== c.key) : [...value.filter((x) => x !== 'gross'), c.key])}>{c.label}</Chip>)}
    </div>
  );
  const ro = (k: keyof typeof can) => !can[k];
  return (
    <div className="grid gap-5" data-testid="salary-policy">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {!anyEdit && <Alert tone="info">You can see the salary policy. The Super Workspace has not allowed your HR Workspace to change it.</Alert>}
      <Card>
        <CardHeader title="Version" description={data.isDefault ? 'The standard policy is in use until you save your own.' : `In force from ${dateLabel(data.effectiveFrom)}${data.updatedBy ? `, saved by ${data.updatedBy}` : ''}.`} />
        <CardBody className="grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
          <Field label="Applies from" hint="Earlier months keep the version they were calculated with."><Input type="date" value={p.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} /></Field>
          <Field label="What changed (for the record)"><Input value={p.note ?? ''} maxLength={500} onChange={(e) => set('note', e.target.value || null)} placeholder="PF on Basic, payment on the 7th" /></Field>
          {data.versions.length > 0 && <div className="flex flex-wrap gap-1.5 sm:col-span-2">{data.versions.map((v) => <Badge key={v.id}>{dateLabel(v.effectiveFrom)}{v.note ? `: ${v.note}` : ''}</Badge>)}</div>}
        </CardBody>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Divisor and attendance" description="How a day's pay is worked out and which days are deducted." />
          <CardBody className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Payroll divisor"><Select value={p.divisor.method} disabled={ro('salary.other_deductions')} onChange={(e) => set('divisor', { ...p.divisor, method: e.target.value as SalaryPolicy['divisor']['method'] })}>{SALARY_DIVISORS.map((d) => <option key={d} value={d}>{SALARY_DIVISOR_LABEL[d]}</option>)}</Select></Field>
              {p.divisor.method === 'custom' && <Field label="Days"><Input type="number" min={20} max={31} value={p.divisor.customDays ?? ''} disabled={ro('salary.other_deductions')} onChange={(e) => set('divisor', { ...p.divisor, customDays: e.target.value ? Number(e.target.value) : null })} /></Field>}
              <Field label="A half day counts as (days)"><Input value={p.halfDayValue} disabled={ro('salary.other_deductions')} onChange={(e) => set('halfDayValue', e.target.value)} /></Field>
              <Field label="Variable pay (Internet, KRA)"><Select value={p.variablePay} disabled={ro('salary.other_deductions')} onChange={(e) => set('variablePay', e.target.value as SalaryPolicy['variablePay'])}><option value="on_approval">Only when HR adds the month's amount</option><option value="monthly">Every month as in the breakup</option></Select></Field>
              <Field label="Rounding"><Select value={p.rounding} disabled={ro('salary.other_deductions')} onChange={(e) => set('rounding', e.target.value as SalaryPolicy['rounding'])}><option value="rupee">To the rupee</option><option value="paise">Keep paise</option></Select></Field>
            </div>
            <Toggle label="Deduct working days with no attendance and no approved leave" checked={p.attendance.deductUnapprovedAbsence} disabled={ro('salary.other_deductions')} onChange={(v) => set('attendance', { ...p.attendance, deductUnapprovedAbsence: v })} />
            <Toggle label="Deduct half days from attendance without leave for the other half" checked={p.attendance.deductAttendanceHalfDays} disabled={ro('salary.other_deductions')} onChange={(v) => set('attendance', { ...p.attendance, deductAttendanceHalfDays: v })} />
            <p className="text-xs text-fg-muted">Paid leave types are never deducted. Unpaid leave types (Leave Without Pay) are deducted at the daily rate.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Provident Fund (PF)" description="Employee and employer PF, worked out on the month's earned PF wages." />
          <CardBody className="grid gap-3">
            <Toggle label="PF is on" checked={p.pf.enabled} disabled={ro('salary.pf')} onChange={(v) => set('pf', { ...p.pf, enabled: v })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Who has PF"><Select value={p.pf.applicability} disabled={ro('salary.pf')} onChange={(e) => set('pf', { ...p.pf, applicability: e.target.value as SalaryPolicy['pf']['applicability'] })}><option value="from_breakup">People with PF on Add Employee</option><option value="everyone">Everyone</option><option value="nobody">Nobody (unless set on a person)</option></Select></Field>
              <Field label="Wage ceiling"><Input value={p.pf.wageCeiling} disabled={ro('salary.pf')} inputMode="decimal" onChange={(e) => set('pf', { ...p.pf, wageCeiling: e.target.value })} /></Field>
              <Field label="Employee %"><Input value={p.pf.employeePercent} disabled={ro('salary.pf')} inputMode="decimal" onChange={(e) => set('pf', { ...p.pf, employeePercent: e.target.value })} /></Field>
              <Field label="Employer %"><Input value={p.pf.employerPercent} disabled={ro('salary.pf')} inputMode="decimal" onChange={(e) => set('pf', { ...p.pf, employerPercent: e.target.value })} /></Field>
            </div>
            <Field group label="PF wages are"><>{basisPicker(p.pf.basis, (v) => set('pf', { ...p.pf, basis: v.length ? v : ['basic'] }), ro('salary.pf'))}</></Field>
            <Toggle label="Limit PF wages to the ceiling" checked={p.pf.restrictToCeiling} disabled={ro('salary.pf')} onChange={(v) => set('pf', { ...p.pf, restrictToCeiling: v })} />
            <Toggle label="Employer PF comes out of the salary (CTC includes it)" checked={p.pf.employerFromSalary} disabled={ro('salary.pf')} onChange={(v) => set('pf', { ...p.pf, employerFromSalary: v })} />
            <Toggle label="Allow voluntary PF" checked={p.pf.allowVoluntary} disabled={ro('salary.pf')} onChange={(v) => set('pf', { ...p.pf, allowVoluntary: v })} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="ESI" description="Employees' State Insurance for people at or below the wage threshold." />
          <CardBody className="grid gap-3">
            <Toggle label="ESI is on" checked={p.esi.enabled} disabled={ro('salary.esi')} onChange={(v) => set('esi', { ...p.esi, enabled: v })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Who has ESI"><Select value={p.esi.applicability} disabled={ro('salary.esi')} onChange={(e) => set('esi', { ...p.esi, applicability: e.target.value as SalaryPolicy['esi']['applicability'] })}><option value="by_threshold">Gross at or below the threshold</option><option value="from_breakup">People with ESI on Add Employee</option><option value="nobody">Nobody (unless set on a person)</option></Select></Field>
              <Field label="Wage threshold"><Input value={p.esi.wageThreshold} disabled={ro('salary.esi')} inputMode="decimal" onChange={(e) => set('esi', { ...p.esi, wageThreshold: e.target.value })} /></Field>
              <Field label="Employee %"><Input value={p.esi.employeePercent} disabled={ro('salary.esi')} inputMode="decimal" onChange={(e) => set('esi', { ...p.esi, employeePercent: e.target.value })} /></Field>
              <Field label="Employer %"><Input value={p.esi.employerPercent} disabled={ro('salary.esi')} inputMode="decimal" onChange={(e) => set('esi', { ...p.esi, employerPercent: e.target.value })} /></Field>
            </div>
            <Field group label="ESI wages are"><>{basisPicker(p.esi.basis, (v) => set('esi', { ...p.esi, basis: v.length ? v : ['gross'] }), ro('salary.esi'), true)}</></Field>
            <Toggle label="Employer ESI comes out of the salary" checked={p.esi.employerFromSalary} disabled={ro('salary.esi')} onChange={(v) => set('esi', { ...p.esi, employerFromSalary: v })} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Professional tax" description="By the state of the person's work location, from the slabs you enter." />
          <CardBody className="grid gap-3">
            <Toggle label="Professional tax is on" checked={p.pt.enabled} disabled={ro('salary.other_deductions')} onChange={(v) => set('pt', { ...p.pt, enabled: v })} />
            <Field label="State when the location has none"><Input value={p.pt.defaultState ?? ''} disabled={ro('salary.other_deductions')} onChange={(e) => set('pt', { ...p.pt, defaultState: e.target.value || null })} placeholder="Maharashtra" /></Field>
            <Field label="Slabs (one line each: State, up to gross, amount, February amount)" hint="Example: Maharashtra, 7500, 0 · Maharashtra, 10000, 175 · Maharashtra, , 200, 300 (empty 'up to' means above)">
              <Textarea rows={4} disabled={ro('salary.other_deductions')} defaultValue={Object.entries(p.pt.states).flatMap(([st, slabs]) => slabs.map((s) => [st, s.upTo ?? '', s.amount, s.februaryAmount ?? ''].join(', '))).join('\n')}
                onBlur={(e) => {
                  const states: SalaryPolicy['pt']['states'] = {};
                  for (const line of e.target.value.split('\n').map((l) => l.trim()).filter(Boolean)) {
                    const [st, upTo, amount, feb] = line.split(',').map((x) => x.trim());
                    if (!st || !amount) continue;
                    (states[st] ??= []).push({ upTo: upTo || null, amount, februaryAmount: feb || null });
                  }
                  set('pt', { ...p.pt, states });
                }} />
            </Field>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Company components" description="Earnings, deductions and employer contributions added on top of each person's Add Employee breakup, such as health insurance or a meal card." action={can['salary.components_add'] ? <Button size="sm" variant="secondary" onClick={() => set('rules', [...p.rules, { key: `rule_${p.rules.length + 1}`, label: 'New component', type: 'deduction', calc: 'fixed', value: '0', basis: ['gross'], categories: [], maxGross: null, monthlyCap: null, prorate: false, taxTreatment: 'not_applicable', effectiveFrom: null, description: null, enabled: false }])}><Plus className="size-4" aria-hidden />Add component</Button> : undefined} />
        <CardBody className="grid gap-3">
          {p.rules.length === 0 && <p className="text-sm text-fg-muted">None yet.</p>}
          {p.rules.map((r, i) => {
            const dis = !can['salary.components_edit'] && !(can['salary.components_add'] && !data.policy.rules.some((x) => x.key === r.key));
            return (
              <div key={i} className="grid gap-2 rounded-xl border border-border p-3" data-testid={`rule-${r.key}`}>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_9rem_8rem_auto_auto]">
                  <Input aria-label="Name" value={r.label} disabled={dis} onChange={(e) => rule(i, { label: e.target.value, key: data.policy.rules.some((x) => x.key === r.key) ? r.key : e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || r.key })} />
                  <Select aria-label="Type" value={r.type} disabled={dis} onChange={(e) => rule(i, { type: e.target.value as SalaryRule['type'] })}>{SALARY_RULE_TYPES.map((t) => <option key={t} value={t}>{SALARY_RULE_TYPE_LABEL[t]}</option>)}</Select>
                  <Select aria-label="Worked out as" value={r.calc} disabled={dis} onChange={(e) => rule(i, { calc: e.target.value as SalaryRule['calc'] })}><option value="fixed">Amount a month</option><option value="percent">Percentage</option></Select>
                  <Input aria-label={r.calc === 'percent' ? 'Percent' : 'Amount'} value={r.value} disabled={dis} inputMode="decimal" onChange={(e) => rule(i, { value: e.target.value })} />
                  <Toggle label="On" checked={r.enabled} disabled={dis} onChange={(v) => rule(i, { enabled: v })} />
                  <button type="button" aria-label={`Remove ${r.label}`} disabled={dis} onClick={() => set('rules', p.rules.filter((_, j) => j !== i))} className="rounded p-1 text-fg-subtle hover:text-danger disabled:opacity-30"><Trash2 className="size-4" /></button>
                </div>
                {r.calc === 'percent' && basisPicker(r.basis, (v) => rule(i, { basis: v }), dis, true)}
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input aria-label="Only while fixed pay is at most" value={r.maxGross ?? ''} disabled={dis} placeholder="Only while fixed pay ≤ (optional)" onChange={(e) => rule(i, { maxGross: e.target.value || null })} />
                  <Input aria-label="Monthly cap" value={r.monthlyCap ?? ''} disabled={dis} placeholder="Monthly cap (optional)" onChange={(e) => rule(i, { monthlyCap: e.target.value || null })} />
                  <Toggle label="Reduce for unpaid days" checked={r.prorate} disabled={dis} onChange={(v) => rule(i, { prorate: v })} />
                </div>
              </div>
            );
          })}
        </CardBody>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Payment dates" description="The day of the month after which each salary is paid. A department or a person can have its own day." />
          <CardBody className="grid gap-3 sm:grid-cols-3">
            {PAY_CATEGORIES.map((c) => (
              <Field key={c} label={PAY_CATEGORY_LABEL[c]}><Select value={p.payDates[c]} disabled={ro('salary.other_deductions')} onChange={(e) => set('payDates', { ...p.payDates, [c]: Number(e.target.value) })}>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
            ))}
            {data.departments.length > 0 && (
              <div className="grid gap-2 sm:col-span-3">
                <div className="text-xs font-medium text-fg-muted">Departments with their own day</div>
                {data.departments.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 text-sm">
                    <span>{d.name}</span>
                    <Select className="w-40" value={p.payDates.departments[d.id] ?? ''} disabled={ro('salary.other_deductions')} onChange={(e) => { const next = { ...p.payDates.departments }; if (e.target.value) next[d.id] = Number(e.target.value); else delete next[d.id]; set('payDates', { ...p.payDates, departments: next }); }}>
                      <option value="">By category</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                    </Select>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Monthly cycle" description="When the month is calculated and who reviews it before it is final." />
          <CardBody className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Calculate last month on day"><Select value={p.cycle.generateOnDay} disabled={ro('salary.other_deductions')} onChange={(e) => set('cycle', { ...p.cycle, generateOnDay: Number(e.target.value) })}>{Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
              <Field label="Payment reminder (days before)"><Input type="number" min={0} max={10} value={p.cycle.reminderDaysBefore} disabled={ro('salary.other_deductions')} onChange={(e) => set('cycle', { ...p.cycle, reminderDaysBefore: Number(e.target.value) })} /></Field>
            </div>
            <div className="grid gap-1.5">
              <div className="text-xs font-medium text-fg-muted">Review stages, in order</div>
              {SALARY_STAGES.map((s) => (
                <Switch key={s} label={SALARY_STAGE_LABEL[s]} checked={p.cycle.stages.includes(s)} disabled={ro('salary.other_deductions')} onChange={(v) => set('cycle', { ...p.cycle, stages: SALARY_STAGES.filter((x) => (x === s ? v : p.cycle.stages.includes(x))) })} />
              ))}
            </div>
            <Toggle label="Email every payslip as soon as the month is finalised" checked={p.cycle.autoSendPayslips} disabled={ro('salary.other_deductions')} onChange={(v) => set('cycle', { ...p.cycle, autoSendPayslips: v })} />
          </CardBody>
        </Card>
      </div>

      {anyEdit && <div className="sticky bottom-4 flex justify-end"><Button size="lg" loading={pending} onClick={save} data-testid="policy-save">Save salary policy</Button></div>}
    </div>
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" disabled={disabled} onClick={onClick} aria-pressed={on} className={`rounded-full border px-2.5 py-1 text-xs font-medium ${on ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg'} disabled:opacity-60`}>{children}</button>;
}

function Toggle(props: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm text-fg">
      <span>{props.label}</span>
      <Switch {...props} />
    </label>
  );
}
