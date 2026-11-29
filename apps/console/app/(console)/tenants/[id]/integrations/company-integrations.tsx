'use client';
import { HUB_ACTION_LABEL, HUB_CATEGORIES, type HubAccess, type HubAction, type HubCompanyAccess, type HubPlanRule } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, cn, Field, Input, Select, Table, TBody, TD, TH, THead, TR, type Tone } from '@crew/ui';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { setCompanyAccessAction } from '../../../integration-catalogue/actions';

export interface CompanyHub {
  tenantId: string; name: string; planKey: string | null; rule: HubPlanRule; company: HubCompanyAccess;
  limits: { maxConnections: number; monthlyCalls: number; connections: number; callsThisMonth: number };
  providers: { key: string; name: string; category: string; build: string; actions: HubAction[]; state: string; access: HubAccess; accessLabel: string; restricted: HubAction[]; connected: number; errors: number; custom: boolean }[];
}
const TONE: Record<HubAccess, Tone> = { included: 'success', granted: 'accent', addon: 'ember', not_in_plan: 'neutral', blocked: 'danger', withdrawn: 'neutral' };
const catName = (k: string) => HUB_CATEGORIES.find((c) => c.key === k)?.name ?? k;
const lim = (n: number) => (n < 0 ? 'Unlimited' : n.toLocaleString());

export function CompanyIntegrations({ data, canManage }: { data: CompanyHub; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [a, setA] = useState<HubCompanyAccess>(data.company);
  const [q, setQ] = useState('');
  const [onlyUsed, setOnlyUsed] = useState(false);
  const dirty = JSON.stringify(a) !== JSON.stringify(data.company);
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return data.providers.filter((p) => (!onlyUsed || p.connected || data.company.granted.includes(p.key) || data.company.blocked.includes(p.key)) && (!n || `${p.name} ${p.key} ${catName(p.category)}`.toLowerCase().includes(n)));
  }, [data, q, onlyUsed]);
  const toggle = (list: string[], k: string, on: boolean) => (on ? [...new Set([...list, k])] : list.filter((x) => x !== k));
  const save = () => start(async () => {
    const r = await setCompanyAccessAction(data.tenantId, a);
    setFlash({ tone: r.ok ? 'success' : 'danger', text: r.message ?? (r.ok ? 'Saved.' : 'Not saved.') });
    if (r.ok) router.refresh();
  });
  return (
    <div className="grid gap-6">
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-4">
        {[['Plan', data.planKey ?? '—'], ['Connected', `${data.limits.connections} / ${lim(data.limits.maxConnections)}`], ['Calls this month', `${data.limits.callsThisMonth.toLocaleString()} / ${lim(data.limits.monthlyCalls)}`], ['Failing connections', data.providers.reduce((n, p) => n + p.errors, 0)]].map(([k, v]) => (
          <Card key={k as string}><CardBody className="pt-5"><p className="text-xs text-fg-muted">{k}</p><p className="text-xl font-semibold tabular-nums" data-testid={`co-stat-${String(k).toLowerCase().replace(/\s+/g, '-')}`}>{v}</p></CardBody></Card>
        ))}
      </div>
      <Card>
        <CardHeader title="Limits and blocked categories" description={`Leave a limit empty to use the plan's (${lim(data.rule.maxConnections)} connections, ${lim(data.rule.monthlyCalls)} calls a month).`} />
        <CardBody className="grid gap-4">
          <fieldset disabled={!canManage} className="grid gap-4 sm:grid-cols-2">
            <Field label="Connections allowed" hint="-1 for unlimited" help={false}>{(p) => <Input {...p} data-testid="co-max" type="number" min={-1} value={a.maxConnections ?? ''} placeholder={String(data.rule.maxConnections)} onChange={(e) => setA({ ...a, maxConnections: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
            <Field label="Integration calls per month" hint="-1 for unlimited" help={false}>{(p) => <Input {...p} data-testid="co-calls" type="number" min={-1} value={a.monthlyCalls ?? ''} placeholder={String(data.rule.monthlyCalls)} onChange={(e) => setA({ ...a, monthlyCalls: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
            <div className="grid gap-2 sm:col-span-2">
              <p className="text-[0.8125rem] font-medium">Blocked categories</p>
              <div className="flex flex-wrap gap-1.5">
                {HUB_CATEGORIES.map((c) => (
                  <button key={c.key} type="button" data-testid={`co-blockcat-${c.key}`} onClick={() => setA({ ...a, blockedCategories: toggle(a.blockedCategories, c.key, !a.blockedCategories.includes(c.key)) })}
                    className={cn('rounded-full border px-2.5 py-0.5 text-xs', a.blockedCategories.includes(c.key) ? 'border-danger bg-danger-subtle text-danger' : 'border-border text-fg-muted')}>{c.name}</button>
                ))}
              </div>
            </div>
            <Field label="Note (why)" className="sm:col-span-2" help={false}>{(p) => <Input {...p} value={a.note} maxLength={500} onChange={(e) => setA({ ...a, note: e.target.value })} placeholder="e.g. Add-on bought on order 1042" />}</Field>
          </fieldset>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Providers" description="Grant gives a provider this plan does not include (an add-on). Block takes one away. Action switches turn off one use, such as API calls, while keeping the rest." />
        <CardBody className="flex flex-wrap gap-3">
          <div className="relative min-w-60 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" /><Input aria-label="Search providers" data-testid="co-search" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search providers" /></div>
          <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={onlyUsed} onChange={(e) => setOnlyUsed(e.target.checked)} /> Only connected or changed</label>
        </CardBody>
        <Table aria-label="Company providers">
          <THead><tr><TH>Provider</TH><TH>Now</TH><TH className="text-right">Connected</TH><TH>Choice for this company</TH><TH>Actions allowed</TH></tr></THead>
          <TBody>
            {rows.map((p) => {
              const choice = a.blocked.includes(p.key) ? 'blocked' : a.granted.includes(p.key) ? 'granted' : 'plan';
              const off = a.restricted[p.key] ?? [];
              return (
                <TR key={p.key} data-testid={`co-row-${p.key}`}>
                  <TD><div className="font-medium text-fg">{p.name}</div><div className="text-xs text-fg-subtle">{catName(p.category)}{p.state === 'hidden' ? ' · hidden in the catalogue' : ''}</div></TD>
                  <TD><Badge tone={TONE[p.access]}>{p.accessLabel}</Badge></TD>
                  <TD className="text-right tabular-nums">{p.connected}{p.errors ? <span className="ml-1 text-xs text-danger">({p.errors} failing)</span> : null}</TD>
                  <TD>
                    <Select aria-label={`${p.name} for this company`} data-testid={`co-choice-${p.key}`} className="w-44" disabled={!canManage} value={choice}
                      onChange={(e) => { const v = e.target.value; setA({ ...a, granted: toggle(a.granted, p.key, v === 'granted'), blocked: toggle(a.blocked, p.key, v === 'blocked') }); }}>
                      <option value="plan">As the plan says</option>
                      <option value="granted">Grant (add-on)</option>
                      <option value="blocked">Block</option>
                    </Select>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      {p.actions.map((x) => (
                        <button key={x} type="button" disabled={!canManage} data-testid={`co-action-${p.key}-${x}`} onClick={() => setA({ ...a, restricted: { ...a.restricted, [p.key]: off.includes(x) ? off.filter((y) => y !== x) : [...off, x] } })}
                          className={cn('rounded-full border px-2 py-0.5 text-[0.6875rem]', off.includes(x) ? 'border-danger text-danger line-through' : 'border-border text-fg-muted')} title={off.includes(x) ? 'Switched off: press to allow' : 'Allowed: press to switch off'}>
                          {HUB_ACTION_LABEL[x]}
                        </button>
                      ))}
                      {!p.actions.length && <span className="text-xs text-fg-subtle">Set up on its own page</span>}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>
      {canManage && (
        <div className="sticky bottom-4 flex justify-end">
          <Button data-testid="co-save" loading={pending} disabled={!dirty} onClick={save}>Save changes</Button>
        </div>
      )}
    </div>
  );
}
