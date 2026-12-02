'use client';
import type { ClearEmployeeFieldsResult, DeleteCentreItem, EmployeeFieldsView as OneEmployee } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input } from '@crew/ui';
import { Eraser, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { clearFieldsAction, employeeFieldsAction, findEmployeesAction } from './actions';

type Catalogue = { fields: { key: string; label: string; group: string; sensitive: boolean }[]; kept: { label: string; why: string }[] };

/**
 * Employee fields: clear single values (a phone number, bank details, an address, a custom field) on one employee, on
 * the employees picked here, or on everyone, with one password. Name, employee code, joining date, legal entity and
 * status stay (listed with why).
 */
export function EmployeeFieldsView({ catalogue }: { catalogue: Catalogue }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<DeleteCentreItem[] | null>(null);
  const [picked, setPicked] = useState<DeleteCentreItem[]>([]);
  const [everyone, setEveryone] = useState(false);
  const [fields, setFields] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<OneEmployee | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; failed?: ClearEmployeeFieldsResult['failed'] } | null>(null);
  const [pending, start] = useTransition();
  const groups = [...new Set(catalogue.fields.map((f) => f.group))];
  const valueOf = (key: string) => current?.fields.find((f) => f.key === key)?.value ?? null;

  const find = () => start(async () => {
    const r = await findEmployeesAction(q.trim());
    setFound(r.ok && r.data ? r.data.items : []);
    if (!r.ok) setMsg({ ok: false, text: r.message ?? 'Could not search employees' });
  });
  const showValues = (e: DeleteCentreItem) => start(async () => {
    const r = await employeeFieldsAction(e.id);
    if (r.ok && r.data) setCurrent(r.data);
  });
  const pick = (e: DeleteCentreItem) => {
    setEveryone(false);
    setPicked((p) => (p.some((x) => x.id === e.id) ? p : [...p, e]));
    if (!picked.length) showValues(e);
  };
  const unpick = (id: string) => {
    setPicked((p) => p.filter((x) => x.id !== id));
    if (current?.employee.id === id) setCurrent(null);
  };
  const toggle = (key: string, on: boolean) => setFields((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });
  const who = everyone ? 'every employee' : picked.length === 1 ? picked[0]!.name : `${picked.length} employees`;
  const what = `${fields.size} field${fields.size === 1 ? '' : 's'} on ${who}`;
  const clear = () => start(async () => {
    setMsg(null);
    const r = await clearFieldsAction({ fields: [...fields], ...(everyone ? { all: true as const } : { employeeIds: picked.map((p) => p.id) }) });
    if (!r.ok || !r.data) { setMsg({ ok: false, text: r.message ?? 'Nothing was cleared' }); return; }
    setMsg({ ok: !r.data.failed.length, text: `Cleared ${r.data.cleared} value${r.data.cleared === 1 ? '' : 's'} on ${r.data.employees} employee${r.data.employees === 1 ? '' : 's'}.${r.data.cleared ? ' You can restore them from Recently deleted.' : ''}`, failed: r.data.failed });
    setFields(new Set());
    if (current) { const again = await employeeFieldsAction(current.employee.id); if (again.ok && again.data) setCurrent(again.data); }
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]" data-testid="dc-fields">
      <Card>
        <CardHeader title="1. Employees" description="Pick one or more, or everyone you can reach." />
        <CardBody className="grid gap-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); find(); }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or employee code" aria-label="Find employees" data-testid="dc-emp-search" />
            <Button size="sm" variant="secondary" type="submit" disabled={pending}>Find</Button>
          </form>
          {found && (
            <ul className="grid max-h-56 gap-1 overflow-auto" data-testid="dc-emp-found">
              {found.length ? found.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => pick(e)} className="w-full rounded-md px-2 py-1 text-left text-sm hover:bg-bg-subtle" data-testid="dc-emp-pick">
                    {e.name}{e.detail ? <span className="text-xs text-fg-subtle"> · {e.detail}</span> : null}
                  </button>
                </li>
              )) : <li className="text-xs text-fg-muted">No employee found.</li>}
            </ul>
          )}
          {!!picked.length && (
            <ul className="flex flex-wrap gap-1.5" data-testid="dc-emp-picked">
              {picked.map((p) => (
                <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2 py-0.5 text-xs">
                  <button type="button" className="hover:underline" onClick={() => showValues(p)}>{p.name}</button>
                  <button type="button" aria-label={`Remove ${p.name}`} onClick={() => unpick(p.id)}><X className="size-3" aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={everyone} onChange={(e) => { setEveryone(e.target.checked); if (e.target.checked) { setPicked([]); setCurrent(null); } }} data-testid="dc-emp-all" />
            Every employee I can reach
          </label>
          <div className="rounded-lg bg-bg-subtle/60 p-3 text-xs text-fg-muted">
            <p className="font-semibold text-fg">These always stay</p>
            <ul className="mt-1 grid gap-1">{catalogue.kept.map((k) => <li key={k.label}><strong>{k.label}</strong>: {k.why}</li>)}</ul>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="2. Fields to clear"
          description={current ? `Showing what is saved for ${current.employee.name} (${current.employee.code}).` : 'Pick an employee to see what is saved in each field.'}
          action={(
            <Button variant="danger" size="sm" disabled={pending || !fields.size || (!everyone && !picked.length)} loading={pending}
              data-delete={what} data-delete-area="people" data-testid="dc-clear" onClick={clear}>
              <Eraser className="size-3.5" aria-hidden /> Clear {fields.size || ''} field{fields.size === 1 ? '' : 's'}
            </Button>
          )}
        />
        <CardBody className="grid gap-4">
          {msg && (
            <Alert tone={msg.ok ? 'success' : 'warning'} data-testid="dc-clear-result">
              {msg.text}
              {!!msg.failed?.length && <ul className="mt-1 list-disc pl-5 text-xs">{msg.failed.slice(0, 20).map((f) => <li key={f.id}><strong>{f.name ?? f.id}</strong>: {f.message}</li>)}</ul>}
            </Alert>
          )}
          {groups.map((g) => (
            <fieldset key={g}>
              <legend className="mb-1 text-sm font-semibold">{g}</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {catalogue.fields.filter((f) => f.group === g).map((f) => {
                  const v = valueOf(f.key);
                  return (
                    <label key={f.key} className="flex items-start gap-2 rounded-md px-2 py-1 text-sm hover:bg-bg-subtle">
                      <input type="checkbox" className="mt-1" checked={fields.has(f.key)} onChange={(e) => toggle(f.key, e.target.checked)} data-testid={`dc-field-${f.key}`} />
                      <span className="min-w-0">
                        <span className="block">{f.label} {f.sensitive && <Badge tone="info">Protected</Badge>}</span>
                        {current && <span className="block truncate text-xs text-fg-subtle" data-testid={`dc-value-${f.key}`}>{v ?? 'Empty'}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
