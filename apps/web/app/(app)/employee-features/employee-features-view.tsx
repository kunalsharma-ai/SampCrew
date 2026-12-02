'use client';
import { isFeatureAction, type EmployeeFeatureRow, type EmployeeFeatureScope } from '@crew/contracts';
import { Alert, Card, CardBody, CardHeader, FeatureSwitchBoard, Field, Select } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { setEmployeeFeaturesAction } from './actions';

const COLUMN = [{ key: 'employee', label: 'Employee Workspace', target: 'Employee Workspace people here' }];

/** HR Workspace > Employee Workspace: one switch per module and page, within what the Super Workspace allows. */
export function EmployeeFeaturesView({ scopes, scope, rows, rev }: { scopes: EmployeeFeatureScope[]; scope: EmployeeFeatureScope; rows: EmployeeFeatureRow[]; rev: number }) {
  const router = useRouter();
  const [list, setList] = useState(rows);
  // Edit guard: the revision this screen is at. A save after someone else's is refused; the screen then reloads.
  const revRef = useRef(rev);
  useEffect(() => {
    setList(rows);
    revRef.current = rev;
  }, [rows, rev]);
  const after = (res: { ok: boolean; code?: string; data?: { rev?: number } }) => {
    if (res.ok && typeof res.data?.rev === 'number') revRef.current = res.data.rev;
    if (!res.ok && res.code === 'edit_conflict') router.refresh();
  };
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const change = (key: string, _column: string, enabled: boolean) => start(async () => {
    const name = list.find((r) => r.key === key)?.name ?? key;
    const res = await setEmployeeFeaturesAction(scope.id, [{ key, enabled }], revRef.current);
    after(res);
    if (res.ok && res.data) setList(res.data.items);
    setFlash({ tone: res.ok ? 'success' : 'danger', text: res.ok ? `${name}: ${res.message}` : res.message });
  });
  const changeMany = (changes: { key: string; on: boolean }[]) => start(async () => {
    if (!changes.length) return;
    // The API takes up to 200 switches at a time.
    let res!: Awaited<ReturnType<typeof setEmployeeFeaturesAction>>;
    for (let i = 0; i < changes.length; i += 200) {
      const part = changes.slice(i, i + 200);
      res = await setEmployeeFeaturesAction(scope.id, part.map((c) => ({ key: c.key, enabled: c.on })), revRef.current);
      after(res);
      if (!res.ok) break;
    }
    if (res.ok && res.data) setList(res.data.items);
    setFlash({ tone: res.ok ? 'success' : 'danger', text: res.ok ? `${changes.length} switches ${changes[0]!.on ? 'on' : 'off'}: ${res.message}` : res.message });
  });
  return (
    <Card>
      <CardHeader
        title={scope.id === 'central' ? 'Central group' : scope.name}
        description={scope.id === 'central' ? 'Everyone with Employee Workspace access who is not in an HR Workspace.' : `Everyone with Employee Workspace access in ${scope.name}.`}
        action={scopes.length > 1 ? (
          <Field label="Group">
            {(p) => (
              <Select {...p} value={scope.id} data-testid="feature-scope" onChange={(e) => router.push(`/employee-features?scope=${e.target.value}`)}>
                {scopes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
        ) : undefined}
      />
      <CardBody>
        <FeatureSwitchBoard
          rows={list.map((r) => ({ key: r.key, name: r.name, module: r.module, parent: r.parent, kind: isFeatureAction(r.key) ? 'action' as const : 'page' as const, audience: r.audience, cells: { employee: r.cell } }))}
          columns={COLUMN}
          busy={pending}
          onChange={change}
          onBulkChange={changeMany}
          intro={flash ? <Alert tone={flash.tone}>{flash.text}</Alert> : <p className="text-xs text-fg-subtle">Inherited: on, as the Super Workspace allows. Inactive: you switched it off. Restricted: switched off above you, by SAMPLEDGE, the plan or the Super Workspace. HR Workspace people keep their own access.</p>}
        />
      </CardBody>
    </Card>
  );
}
