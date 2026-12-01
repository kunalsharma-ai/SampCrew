'use client';
import {
  COMPENSATION_KIND_HELP, COMPENSATION_KIND_LABEL, COMPENSATION_KINDS, componentKeyFromLabel, ordinal, payWindowLabel,
  type CompensationComponent, type CompensationKind, type CompensationSettings,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, cn } from '@crew/ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { saveCompensationSettingsAction } from './actions';

const CURRENCIES = ['INR', 'USD', 'GBP', 'EUR', 'AED', 'SAR', 'QAR', 'SGD', 'AUD'];

export function CompensationSettingsView({ initial }: { initial: CompensationSettings }) {
  const [rows, setRows] = useState<CompensationComponent[]>(initial.components);
  const [currency, setCurrency] = useState(initial.currency);
  const [days, setDays] = useState({ from: initial.payDayFrom, to: initial.payDayTo });
  const [draft, setDraft] = useState<{ label: string; kind: CompensationKind; description: string }>({ label: '', kind: 'earning', description: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ro = !initial.canChange;
  const patch = (i: number, p: Partial<CompensationComponent>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, by: number) => setRows((r) => { const n = [...r]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); return n; });
  const add = () => {
    const label = draft.label.trim();
    const key = componentKeyFromLabel(label);
    if (label.length < 2) { setMsg({ tone: 'danger', text: 'Give the component a name' }); return; }
    if (rows.some((r) => r.key === key || r.label.toLowerCase() === label.toLowerCase())) { setMsg({ tone: 'danger', text: `${label} is already a component` }); return; }
    setRows((r) => [...r, { key, label, kind: draft.kind, description: draft.description.trim() || null, enabled: true }]);
    setDraft({ label: '', kind: 'earning', description: '' });
    setMsg(null);
  };
  const save = () => start(async () => {
    const r = await saveCompensationSettingsAction({ currency, components: rows, payDayFrom: days.from, payDayTo: days.to });
    setMsg(r.ok ? { tone: 'success', text: 'Saved. Add Employee, imports and profiles use these components now.' } : { tone: 'danger', text: r.message });
  });
  const dayOptions = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <div className="grid gap-6" data-testid="compensation-settings">
      {ro && <Alert tone="info">Only the Super Workspace changes the salary components, or an HR Workspace it allowed to under Settings &gt; Workspace Permissions.</Alert>}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card>
        <CardHeader title="Components" description="Shown in this order on Add Employee. A component switched off stays on the salaries that already have it." />
        <CardBody className="grid gap-2">
          {rows.map((c, i) => (
            <div key={c.key} className={cn('grid grid-cols-1 items-center gap-2 rounded-xl border border-border p-3 sm:grid-cols-[auto_minmax(0,1fr)_12rem_auto_auto]', !c.enabled && 'opacity-60')} data-testid={`component-${c.key}`}>
              <div className="flex gap-1">
                <button type="button" aria-label={`Move ${c.label} up`} disabled={ro || i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-fg-subtle hover:bg-bg-subtle disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                <button type="button" aria-label={`Move ${c.label} down`} disabled={ro || i === rows.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-fg-subtle hover:bg-bg-subtle disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
              </div>
              <div className="grid gap-1">
                <Input aria-label="Component name" value={c.label} maxLength={60} disabled={ro} onChange={(e) => patch(i, { label: e.target.value })} />
                <Input aria-label={`What ${c.label} is for`} value={c.description ?? ''} maxLength={200} disabled={ro} placeholder="What it is for (optional)" onChange={(e) => patch(i, { description: e.target.value || null })} className="text-xs" />
              </div>
              <Select aria-label={`How ${c.label} counts`} value={c.kind} disabled={ro} onChange={(e) => patch(i, { kind: e.target.value as CompensationKind })}>
                {COMPENSATION_KINDS.map((k) => <option key={k} value={k}>{COMPENSATION_KIND_LABEL[k]}</option>)}
              </Select>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={c.enabled} disabled={ro} onChange={(e) => patch(i, { enabled: e.target.checked })} /> On the form</label>
              <button type="button" aria-label={`Remove ${c.label}`} disabled={ro} onClick={() => setRows((r) => r.filter((_, j) => j !== i))} className="justify-self-end rounded p-1 text-fg-subtle hover:text-danger disabled:opacity-30"><Trash2 className="size-4" /></button>
            </div>
          ))}
          {!ro && (
            <div className="mt-2 grid grid-cols-1 items-end gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
              <Field label="New component">{(f) => <Input {...f} value={draft.label} maxLength={60} placeholder="e.g. Shift allowance" onChange={(e) => setDraft({ ...draft, label: e.target.value })} data-testid="new-component" />}</Field>
              <Field label="Counts as">{(f) => <Select {...f} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as CompensationKind })}>{COMPENSATION_KINDS.map((k) => <option key={k} value={k}>{COMPENSATION_KIND_LABEL[k]}</option>)}</Select>}</Field>
              <Button variant="secondary" onClick={add}><Plus className="size-4" /> Add</Button>
            </div>
          )}
          <ul className="mt-2 grid gap-1 text-xs text-fg-subtle sm:grid-cols-2">
            {COMPENSATION_KINDS.map((k) => <li key={k}><Badge tone="neutral">{COMPENSATION_KIND_LABEL[k]}</Badge> {COMPENSATION_KIND_HELP[k]}</li>)}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Currency and pay days" description={payWindowLabel(days.from, days.to)} />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Currency">{(f) => <Select {...f} value={currency} disabled={ro} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select>}</Field>
          <Field label="Salary paid from">{(f) => <Select {...f} value={String(days.from)} disabled={ro} onChange={(e) => { const from = Number(e.target.value); setDays((d) => ({ from, to: Math.max(from, d.to) })); }}>{dayOptions.map((d) => <option key={d} value={d}>{ordinal(d)} of the month</option>)}</Select>}</Field>
          <Field label="Salary paid by">{(f) => <Select {...f} value={String(days.to)} disabled={ro} onChange={(e) => setDays((d) => ({ ...d, to: Number(e.target.value) }))}>{dayOptions.filter((d) => d >= days.from).map((d) => <option key={d} value={d}>{ordinal(d)} of the month</option>)}</Select>}</Field>
        </CardBody>
      </Card>
      {!ro && <div><Button onClick={save} loading={pending} data-testid="save-components">Save salary components</Button></div>}
      {initial.updatedAt && <p className="text-xs text-fg-subtle">Last changed {new Date(initial.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{initial.updatedBy ? ` by ${initial.updatedBy}` : ''}.</p>}
    </div>
  );
}
