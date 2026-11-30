'use client';
import { CUSTOM_AUTH, type CustomProviderInput, HUB_ACTION_LABEL, type HubAction, type HubPlanRule } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, cn, Dialog, Field, Input, Select, Switch, Table, TBody, TD, Textarea, TH, THead, TR } from '@crew/ui';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { createProviderAction, setPlanRuleAction, setProviderStateAction, updateProviderAction } from './actions';

export interface ConsoleProvider {
  key: string; name: string; category: string; categoryName: string; description: string; build: string; buildLabel: string; tier: 'basic' | 'advanced';
  actions: HubAction[]; state: 'offered' | 'hidden'; custom: boolean; companies: number; errors: number; input?: CustomProviderInput | null;
}
export interface ConsoleHubCatalogue {
  categories: readonly { key: string; name: string; description: string }[];
  providers: ConsoleProvider[];
  plans: { key: string; name: string; rule: HubPlanRule }[];
}
type Tab = 'catalogue' | 'plans' | 'new';
type Flash = { tone: 'success' | 'danger'; text: string } | null;

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<Flash>(null);
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) => start(async () => {
    const r = await fn();
    setFlash({ tone: r.ok ? 'success' : 'danger', text: r.message ?? (r.ok ? 'Saved.' : 'Not saved.') });
    if (r.ok) { after?.(); router.refresh(); }
  });
  return { pending, flash, run };
}

export function CatalogueView({ data, canManage, initialTab }: { data: ConsoleHubCatalogue; canManage: boolean; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const offered = data.providers.filter((p) => p.state === 'offered').length;
  const used = data.providers.filter((p) => p.companies > 0).length;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {[['Providers', data.providers.length], ['Offered', offered], ['In use by companies', used], ['Made in the Console', data.providers.filter((p) => p.custom).length]].map(([k, v]) => (
          <Card key={k as string}><CardBody className="pt-5"><p className="text-xs text-fg-muted">{k}</p><p className="text-2xl font-semibold tabular-nums">{v}</p></CardBody></Card>
        ))}
      </div>
      <nav role="tablist" className="flex gap-1 border-b border-border">
        {([['catalogue', 'Master catalogue'], ['plans', 'Plans'], ['new', 'New connection type']] as const).filter(([k]) => k !== 'new' || canManage).map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} data-testid={`cat-tab-${k}`} onClick={() => setTab(k)} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === k ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg')}>{label}</button>
        ))}
      </nav>
      {tab === 'catalogue' && <Master data={data} canManage={canManage} />}
      {tab === 'plans' && <Plans data={data} canManage={canManage} />}
      {tab === 'new' && canManage && <ProviderForm categories={data.categories} onDone={() => setTab('catalogue')} />}
    </div>
  );
}

function Master({ data, canManage }: { data: ConsoleHubCatalogue; canManage: boolean }) {
  const { pending, flash, run } = useRun();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [editing, setEditing] = useState<ConsoleProvider | null>(null);
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return data.providers.filter((p) => (cat === 'all' || p.category === cat) && (!n || `${p.name} ${p.key} ${p.description}`.toLowerCase().includes(n)));
  }, [data.providers, q, cat]);
  return (
    <Card>
      <CardHeader title="Master catalogue" description="Hidden providers disappear for every company and their existing connections stop being usable until offered again." />
      <CardBody className="grid gap-3">
        {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-60 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" /><Input aria-label="Search providers" data-testid="cat-search" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search providers" /></div>
          <Select aria-label="Category" className="w-60" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">All categories</option>
            {data.categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </Select>
        </div>
      </CardBody>
      <Table aria-label="Providers">
        <THead><tr><TH>Provider</TH><TH>Category</TH><TH>Built</TH><TH>Tier</TH><TH className="text-right">Companies</TH><TH className="text-right">Offered</TH></tr></THead>
        <TBody>
          {rows.map((p) => (
            <TR key={p.key} data-testid={`cat-row-${p.key}`}>
              <TD>
                <div className="flex items-center gap-2 font-medium text-fg">{p.name}{p.custom && <Badge tone="info">Console-made</Badge>}</div>
                <div className="max-w-md text-xs text-fg-subtle">{p.description}</div>
                {p.custom && canManage && <button type="button" className="mt-1 text-xs text-accent hover:underline" onClick={() => setEditing(p)}>Edit</button>}
              </TD>
              <TD className="text-xs text-fg-muted">{p.categoryName}</TD>
              <TD><Badge tone={p.build === 'native' ? 'accent' : p.build === 'page' ? 'info' : 'neutral'}>{p.buildLabel}</Badge></TD>
              <TD className="text-xs capitalize text-fg-muted">{p.tier}</TD>
              <TD className="text-right tabular-nums">{p.companies}{p.errors ? <span className="ml-1 text-xs text-danger">({p.errors} failing)</span> : null}</TD>
              <TD className="text-right"><Switch checked={p.state === 'offered'} label={`${p.name} offered`} testId={`cat-offer-${p.key}`} disabled={!canManage || pending}
                onChange={(next) => { if (!next && p.companies && !confirm(`Hide ${p.name}? ${p.companies} compan${p.companies === 1 ? 'y uses' : 'ies use'} it; their connections stop working until it is offered again.`)) return; run(() => setProviderStateAction(p.key, next ? 'offered' : 'hidden')); }} /></TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {editing && (
        <Dialog open onClose={() => setEditing(null)} size="lg" title={`Edit ${editing.name}`}>
          <ProviderForm categories={data.categories} existing={editing} onDone={() => setEditing(null)} />
        </Dialog>
      )}
    </Card>
  );
}

function Plans({ data, canManage }: { data: ConsoleHubCatalogue; canManage: boolean }) {
  const [open, setOpen] = useState(data.plans[0]?.key ?? '');
  const plan = data.plans.find((p) => p.key === open);
  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <div className="grid content-start gap-2">
        {data.plans.map((p) => (
          <button key={p.key} type="button" data-testid={`cat-plan-${p.key}`} onClick={() => setOpen(p.key)} className={cn('rounded-lg border px-3 py-2 text-left text-sm', p.key === open ? 'border-accent bg-accent-subtle' : 'border-border hover:border-border-strong')}>
            <div className="font-medium">{p.name}</div>
            <div className="text-xs text-fg-muted">{p.rule.mode === 'all' ? 'Every offered provider' : `${p.rule.categories.length} categories, ${p.rule.providers.length} providers`}{p.rule.isDefault ? ' (default)' : ''}</div>
          </button>
        ))}
      </div>
      <div className="lg:col-span-3">{plan && <PlanRuleEditor key={plan.key} plan={plan} data={data} canManage={canManage} />}</div>
    </div>
  );
}

function PlanRuleEditor({ plan, data, canManage }: { plan: ConsoleHubCatalogue['plans'][number]; data: ConsoleHubCatalogue; canManage: boolean }) {
  const { pending, flash, run } = useRun();
  const [r, setR] = useState(plan.rule);
  const [pick, setPick] = useState('');
  const toggle = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const providerName = (k: string) => data.providers.find((p) => p.key === k)?.name ?? k;
  const chips = (list: string[], field: 'providers' | 'addonProviders') => (
    <div className="flex flex-wrap gap-1.5">
      {list.map((k) => <button key={k} type="button" disabled={!canManage} onClick={() => setR({ ...r, [field]: list.filter((x) => x !== k) })} className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:border-danger">{providerName(k)} ×</button>)}
      {!list.length && <span className="text-xs text-fg-subtle">None</span>}
    </div>
  );
  return (
    <Card>
      <CardHeader title={`${plan.name}: integrations`} description="Companies on this plan see the result at once. A company's own grants and blocks (on its Integrations tab) come on top." />
      <CardBody className="grid gap-5">
        {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
        <fieldset disabled={!canManage} className="grid gap-5">
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={r.mode === 'all'} onChange={() => setR({ ...r, mode: 'all' })} /> Every offered provider</label>
            <label className="flex items-center gap-2"><input type="radio" data-testid="plan-mode-selected" checked={r.mode === 'selected'} onChange={() => setR({ ...r, mode: 'selected' })} /> Only the categories and providers below</label>
          </div>
          {r.mode === 'selected' && (
            <div className="grid gap-2">
              <p className="text-[0.8125rem] font-medium">Included categories</p>
              <div className="flex flex-wrap gap-1.5">
                {data.categories.map((c) => (
                  <button key={c.key} type="button" data-testid={`plan-cat-${c.key}`} onClick={() => setR({ ...r, categories: toggle(r.categories, c.key) })} className={cn('rounded-full border px-2.5 py-0.5 text-xs', r.categories.includes(c.key) ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted')}>{c.name}</button>
                ))}
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2"><p className="text-[0.8125rem] font-medium">Also included</p>{chips(r.providers, 'providers')}</div>
            <div className="grid gap-2"><p className="text-[0.8125rem] font-medium">Paid add-ons (shown, not usable until granted)</p>{chips(r.addonProviders, 'addonProviders')}</div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Provider" help={false} className="min-w-64 flex-1">{(p) => (
              <Select {...p} data-testid="plan-pick" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a provider…</option>
                {data.providers.map((x) => <option key={x.key} value={x.key}>{x.name} ({x.categoryName})</option>)}
              </Select>
            )}</Field>
            <Button variant="secondary" size="sm" data-testid="plan-add-included" disabled={!pick} onClick={() => { setR({ ...r, providers: [...new Set([...r.providers, pick])], addonProviders: r.addonProviders.filter((x) => x !== pick) }); setPick(''); }}>Add as included</Button>
            <Button variant="secondary" size="sm" data-testid="plan-add-addon" disabled={!pick} onClick={() => { setR({ ...r, addonProviders: [...new Set([...r.addonProviders, pick])], providers: r.providers.filter((x) => x !== pick) }); setPick(''); }}>Add as paid add-on</Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Connections allowed" hint="-1 for unlimited" help={false}>{(p) => <Input {...p} data-testid="plan-max-connections" type="number" min={-1} value={r.maxConnections} onChange={(e) => setR({ ...r, maxConnections: Number(e.target.value) })} />}</Field>
            <Field label="Integration calls per month" hint="Messages, API calls, events and incoming calls. -1 for unlimited" help={false}>{(p) => <Input {...p} data-testid="plan-monthly-calls" type="number" min={-1} value={r.monthlyCalls} onChange={(e) => setR({ ...r, monthlyCalls: Number(e.target.value) })} />}</Field>
          </div>
        </fieldset>
        {canManage && <div><Button data-testid="plan-save" loading={pending} onClick={() => run(() => setPlanRuleAction(plan.key, { mode: r.mode, categories: r.categories, providers: r.providers, addonProviders: r.addonProviders, maxConnections: r.maxConnections, monthlyCalls: r.monthlyCalls }))}>Save plan rule</Button></div>}
      </CardBody>
    </Card>
  );
}

const EMPTY: CustomProviderInput = { name: '', category: 'custom', description: '', baseUrl: '', auth: 'bearer', authName: '', testPath: '', docsUrl: '', instructions: '', extraFields: [] };
const AUTH_LABEL: Record<(typeof CUSTOM_AUTH)[number], string> = { bearer: 'Bearer token', header: 'API key in a header', query: 'API key in the address', basic: 'User name and password', none: 'None' };

/** A new connection type companies can then connect themselves. SampCrew never holds a company's key for it. */
function ProviderForm({ categories, existing, onDone }: { categories: ConsoleHubCatalogue['categories']; existing?: ConsoleProvider; onDone: () => void }) {
  const { pending, flash, run } = useRun();
  const [f, setF] = useState<CustomProviderInput>(existing?.input ?? EMPTY);
  const set = <K extends keyof CustomProviderInput>(k: K, v: CustomProviderInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = () => run(() => (existing ? updateProviderAction(existing.key, f) : createProviderAction(f)), onDone);
  return (
    <Card>
      <CardHeader title={existing ? 'Connection type' : 'New connection type'} description="Define a system SampCrew does not list yet. It starts hidden: offer it, then include it in plans or grant it to companies. Each company enters its own key; the Console never does." />
      <CardBody className="grid gap-4 sm:grid-cols-2">
        {flash && <div className="sm:col-span-2"><Alert tone={flash.tone}>{flash.text}</Alert></div>}
        <Field label="Name" required help={false}>{(p) => <Input {...p} data-testid="np-name" value={f.name} maxLength={60} onChange={(e) => set('name', e.target.value)} placeholder="Acme ERP" />}</Field>
        <Field label="Category" help={false}>{(p) => <Select {...p} data-testid="np-category" value={f.category} onChange={(e) => set('category', e.target.value as CustomProviderInput['category'])}>{categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</Select>}</Field>
        <Field label="Description" required className="sm:col-span-2" help={false}>{(p) => <Input {...p} data-testid="np-description" value={f.description} maxLength={300} onChange={(e) => set('description', e.target.value)} placeholder="What companies use it for" />}</Field>
        <Field label="API address" hint="Leave empty when each company has its own address (they enter it when connecting)." help={false}>{(p) => <Input {...p} data-testid="np-base" value={f.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} placeholder="https://api.acme.com/v1" />}</Field>
        <Field label="Authentication" help={false}>{(p) => <Select {...p} data-testid="np-auth" value={f.auth} onChange={(e) => set('auth', e.target.value as CustomProviderInput['auth'])}>{CUSTOM_AUTH.map((a) => <option key={a} value={a}>{AUTH_LABEL[a]}</option>)}</Select>}</Field>
        {(f.auth === 'header' || f.auth === 'query') && <Field label={f.auth === 'header' ? 'Header name' : 'Parameter name'} help={false}>{(p) => <Input {...p} value={f.authName} onChange={(e) => set('authName', e.target.value)} placeholder={f.auth === 'header' ? 'X-API-Key' : 'api_key'} />}</Field>}
        <Field label="Test request path" hint="A read-only GET, relative to the address, such as /me" help={false}>{(p) => <Input {...p} data-testid="np-test" value={f.testPath} onChange={(e) => set('testPath', e.target.value)} placeholder="/me" />}</Field>
        <Field label="Documentation address" help={false}>{(p) => <Input {...p} value={f.docsUrl} onChange={(e) => set('docsUrl', e.target.value)} placeholder="https://docs.acme.com/api" />}</Field>
        <Field label="Setup instructions for the company" hint="One step per line. Shown in the connect wizard." className="sm:col-span-2" help={false}>{(p) => <Textarea {...p} data-testid="np-instructions" rows={3} value={f.instructions} onChange={(e) => set('instructions', e.target.value)} />}</Field>
        <div className="grid gap-2 sm:col-span-2">
          <p className="text-[0.8125rem] font-medium">Extra values each company enters</p>
          {f.extraFields.map((x, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input aria-label="Key" className="w-40 font-mono" value={x.key} onChange={(e) => set('extraFields', f.extraFields.map((y, j) => (j === i ? { ...y, key: e.target.value } : y)))} placeholder="accountId" />
              <Input aria-label="Label" className="flex-1" value={x.label} onChange={(e) => set('extraFields', f.extraFields.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} placeholder="Account id" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={x.secret} onChange={(e) => set('extraFields', f.extraFields.map((y, j) => (j === i ? { ...y, secret: e.target.checked } : y)))} /> Secret</label>
              <Button size="sm" variant="ghost" onClick={() => set('extraFields', f.extraFields.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          {f.extraFields.length < 5 && <div><Button size="sm" variant="ghost" onClick={() => set('extraFields', [...f.extraFields, { key: '', label: '', secret: false }])}>Add a value</Button></div>}
        </div>
        <div className="sm:col-span-2"><Button data-testid="np-save" loading={pending} disabled={f.name.trim().length < 2 || f.description.trim().length < 5} onClick={save}>{existing ? 'Save' : 'Create (hidden)'}</Button></div>
        {existing && <p className="text-xs text-fg-subtle sm:col-span-2">Can be used for: {(existing.actions.length ? existing.actions : ['call' as HubAction]).map((a) => HUB_ACTION_LABEL[a]).join(', ')}.</p>}
      </CardBody>
    </Card>
  );
}
