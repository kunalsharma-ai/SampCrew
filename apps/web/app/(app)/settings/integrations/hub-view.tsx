'use client';
import { DEFAULT_HUB_SHARE, HUB_ACTION_LABEL, type HubCatalogueItem, type HubConnectionView, type HubLogView, type HubShare } from '@crew/contracts';
import { Alert, Badge, Button, buttonClass, Card, CardBody, CardHeader, cn, Dialog, EmptyState, Field, Input, Stat } from '@crew/ui';
import { ArrowRight, BookOpen, Check, ExternalLink, Plug, Search, ShieldCheck } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { useMfaRetry } from '@/components/mfa-step-up';
import { hubConnectAction, hubTestAction, type HubTestResult } from './hub-actions';
import { AccessBadge, BuildBadge, ConnStatus, FieldsForm, limitText, LogTable, ProviderTile, ShareEditor, shareSummary } from './hub-parts';
import { when } from './labels';
import { SecretOnce } from './secret-once';

export interface HubCatalogue {
  categories: { key: string; name: string; description: string; count: number }[];
  items: HubCatalogueItem[];
  limits: { maxConnections: number; connections: number; monthlyCalls: number; callsThisMonth: number };
  planKey: string;
}
export interface HubUsage {
  monthlyCalls: number; callsThisMonth: number; maxConnections: number; connections: number;
  days: { day: string; calls: number; errors: number }[];
  byConnection: { connectionId: string; name: string; provider: string; calls: number; errors: number }[];
}
type Tab = 'connected' | 'browse' | 'activity' | 'usage' | 'developer';
const TABS: { key: Tab; label: string }[] = [
  { key: 'connected', label: 'Your integrations' }, { key: 'browse', label: 'Browse catalogue' }, { key: 'activity', label: 'Activity & errors' }, { key: 'usage', label: 'Usage' }, { key: 'developer', label: 'Developer' },
];
const allowed = (a: string) => a === 'included' || a === 'granted';

export function HubView({ catalogue, connections, activity, usage, workspaces, initialTab, connectKey, apiBase }: {
  catalogue: HubCatalogue; connections: HubConnectionView[]; activity: HubLogView[]; usage: HubUsage; workspaces: { id: string; name: string }[];
  initialTab: Tab; connectKey: string | null; apiBase: string;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [connecting, setConnecting] = useState<HubCatalogueItem | null>(() => catalogue.items.find((i) => i.key === connectKey) ?? null);
  const live = connections.filter((c) => c.status !== 'disconnected');
  const gone = connections.filter((c) => c.status === 'disconnected');
  const errors = live.filter((c) => c.status === 'error').length;
  const offered = catalogue.items.filter((i) => allowed(i.access)).length;
  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Connected" value={<span data-testid="hub-connected-count">{live.length}</span>} hint={`of ${limitText(catalogue.limits.maxConnections)} your plan allows`} />
        <Stat label="Calls this month" value={catalogue.limits.callsThisMonth.toLocaleString()} hint={`of ${limitText(catalogue.limits.monthlyCalls)}`} />
        <Stat label="Need attention" value={errors} hint={errors ? 'Open them to test again' : 'All connections are working'} />
        <Stat label="Available to you" value={offered} hint={`of ${catalogue.items.length} in the catalogue`} />
      </div>
      <div role="tablist" aria-label="API & Integrations" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} data-testid={`hub-tab-${t.key}`} onClick={() => setTab(t.key)}
            className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium transition', tab === t.key ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg')}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'connected' && <Connected live={live} gone={gone} workspaces={workspaces} onBrowse={() => setTab('browse')} items={catalogue.items} />}
      {tab === 'browse' && <Browse catalogue={catalogue} onConnect={setConnecting} />}
      {tab === 'activity' && <Activity rows={activity} />}
      {tab === 'usage' && <UsageTab usage={usage} />}
      {tab === 'developer' && <Developer apiBase={apiBase} />}
      {connecting && <ConnectWizard item={connecting} workspaces={workspaces} onClose={() => setConnecting(null)} />}
    </div>
  );
}

function Connected({ live, gone, workspaces, onBrowse, items }: { live: HubConnectionView[]; gone: HubConnectionView[]; workspaces: { id: string; name: string }[]; onBrowse: () => void; items: HubCatalogueItem[] }) {
  const pages = items.filter((i) => i.build === 'page' && i.pageOn);
  return (
    <div className="grid gap-6">
      {live.length ? (
        <div className="grid gap-3 md:grid-cols-2" data-testid="hub-connected">
          {live.map((c) => (
            <Link key={c.id} href={`/settings/integrations/connections/${c.id}`} className="group" data-testid={`hub-conn-${c.provider}`}>
              <Card className="h-full transition group-hover:border-border-strong">
                <CardBody className="flex gap-3 pt-5">
                  <ProviderTile name={c.providerName} category={c.category} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-[0.9375rem] font-semibold text-fg">{c.name}</h3>
                      <ConnStatus status={c.status} />
                    </div>
                    <p className="text-[0.8125rem] text-fg-muted">{c.providerName} · {c.usageThisMonth.calls} calls this month{c.usageThisMonth.errors ? `, ${c.usageThisMonth.errors} failed` : ''}</p>
                    <p className="mt-1 text-xs text-fg-subtle">Shared: {shareSummary(c.share, workspaces)} · Last test {c.lastTest ? `${c.lastTest.ok ? 'passed' : 'failed'} ${when(c.lastTest.at)}` : 'never'}</p>
                    {c.status === 'error' && c.statusReason && <p className="mt-1 text-xs text-danger">{c.statusReason}</p>}
                  </div>
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card><EmptyState icon={<Plug className="size-5" />} title="Nothing connected yet" description="Pick a system from the catalogue. SampCrew walks you through it and tests the connection before anything is saved." action={<Button onClick={onBrowse}>Browse catalogue</Button>} /></Card>
      )}
      <div>
        <h2 className="mb-1 text-sm font-semibold text-fg">Built into SampCrew</h2>
        <p className="mb-3 text-[0.8125rem] text-fg-muted">Tools with pages of their own. Your other systems use them to read SampCrew and receive its events.</p>
        <div className="grid gap-3 md:grid-cols-3">
          {[
            { key: 'api_keys', href: '/settings/integrations/api-keys', name: 'REST API keys', text: 'Let other systems read SampCrew data, limited to scopes you choose.' },
            { key: 'webhooks', href: '/settings/integrations/webhooks', name: 'Outgoing webhooks', text: 'Signed events when people join, take leave, raise a case or get paid.' },
            { key: 'slack', href: '/settings/integrations/slack', name: 'Slack channels', text: 'Channels your workflows post to. Also connectable from the catalogue.' },
          ].map((t) => (
            <Link key={t.key} href={t.href} className="group" data-testid={`connector-${t.key}`}>
              <Card className="h-full transition group-hover:border-border-strong">
                <CardBody className="pt-5">
                  <h3 className="text-[0.9375rem] font-semibold text-fg">{t.name}</h3>
                  <p className="mt-1 text-[0.8125rem] text-fg-muted">{t.text}</p>
                  <p className="mt-3 text-[0.8125rem] font-medium text-accent group-hover:underline">Manage</p>
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      </div>
      {pages.length > 0 && (
        <div>
          <h2 className="mb-3 text-sm font-semibold text-fg">Set up on their own pages</h2>
          <div className="flex flex-wrap gap-2">
            {pages.map((p) => <Link key={p.key} href={p.manageHref ?? '#'} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-fg hover:border-border-strong"><Check className="size-3 text-success" /> {p.name}</Link>)}
          </div>
        </div>
      )}
      {gone.length > 0 && (
        <Card>
          <CardHeader title="Disconnected" description="Their details were deleted. The history stays, and you can reconnect with new details." />
          <CardBody className="grid gap-2">
            {gone.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 text-sm" data-testid={`hub-gone-${c.provider}`}>
                <span className="flex items-center gap-2"><ProviderTile name={c.providerName} category={c.category} size={24} /> {c.name} <span className="text-fg-muted">· {c.providerName}</span></span>
                <Link href={`/settings/integrations/connections/${c.id}`} className={buttonClass('ghost', 'sm')}>Reconnect</Link>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function Browse({ catalogue, onConnect }: { catalogue: HubCatalogue; onConnect: (i: HubCatalogueItem) => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [mine, setMine] = useState(false);
  const [all, setAll] = useState(false);
  const matched = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return catalogue.items.filter((i) => (cat === 'all' || i.category === cat) && (!mine || allowed(i.access)) && (!needle || `${i.name} ${i.description} ${i.tags.join(' ')} ${i.categoryName}`.toLowerCase().includes(needle)));
  }, [catalogue.items, q, cat, mine]);
  // The whole catalogue is long: show the first page until the person searches, picks a category or asks for all.
  const PAGE = 24;
  const shown = all || q.trim() || cat !== 'all' ? matched : matched.slice(0, PAGE);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input aria-label="Search integrations" data-testid="hub-search" className="pl-9" placeholder="Search: Teams, payroll, Zoho, webhook…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only what my plan includes</label>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Categories">
        {[{ key: 'all', name: 'All', count: catalogue.items.length }, ...catalogue.categories.filter((c) => c.count)].map((c) => (
          <button key={c.key} type="button" onClick={() => setCat(c.key)} data-testid={`hub-cat-${c.key}`}
            className={cn('rounded-full border px-3 py-1 text-xs transition', cat === c.key ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg')}>
            {c.name} <span className="opacity-60">{c.count}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-fg-subtle"><strong>Ready to use</strong>: SampCrew sends messages, events or AI through it. <strong>Own page</strong>: set up on a SampCrew page. <strong>API relay</strong>: store the key once and call the API through SampCrew, with every call logged.</p>
      {shown.length === 0 ? <Card><EmptyState title="No match" description="Try another word, or use Custom API to connect any system with an API." /></Card> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((i) => (
            <Card key={i.key} className="flex flex-col" data-testid={`hub-item-${i.key}`}>
              <CardBody className="flex flex-1 flex-col gap-2 pt-5">
                <div className="flex items-start gap-3">
                  <ProviderTile name={i.name} category={i.category} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[0.9375rem] font-semibold leading-tight text-fg">{i.name}</h3>
                    <p className="text-xs text-fg-subtle">{i.categoryName}</p>
                  </div>
                  {i.connected > 0 && <Badge tone="success">{i.connected} connected</Badge>}
                </div>
                <p className="flex-1 text-[0.8125rem] text-fg-muted">{i.description}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <BuildBadge build={i.build} label={i.buildLabel} />
                  <AccessBadge access={i.access} label={i.accessLabel} />
                  {i.custom && <Badge tone="info">Added by SampCrew</Badge>}
                </div>
                <div className="pt-1">
                  {!allowed(i.access) ? (
                    <p className="text-xs text-fg-subtle">{i.access === 'addon' || i.access === 'not_in_plan' ? 'Ask SampCrew Support or upgrade to use it.' : 'Not available for your company.'}</p>
                  ) : i.build === 'page' ? (
                    <Link href={i.manageHref ?? '#'} className={buttonClass('secondary', 'sm')}>{i.pageOn ? 'Manage' : 'Set up'} <ArrowRight className="size-3.5" /></Link>
                  ) : (
                    <Button size="sm" data-testid={`hub-connect-${i.key}`} onClick={() => onConnect(i)}>Connect</Button>
                  )}
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      {shown.length < matched.length && (
        <div className="flex justify-center"><Button variant="secondary" data-testid="hub-show-all" onClick={() => setAll(true)}>Show all {matched.length} integrations</Button></div>
      )}
    </div>
  );
}

/** Three steps: what to prepare, the details, then test and choose who may use it. Nothing is saved until the test passes. */
function ConnectWizard({ item, workspaces, onClose }: { item: HubCatalogueItem; workspaces: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const withMfa = useMfaRetry();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(item.name);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(item.fields.filter((f) => f.default).map((f) => [f.key, f.default!])));
  const [share, setShare] = useState<HubShare>(DEFAULT_HUB_SHARE);
  const [test, setTest] = useState<HubTestResult | null>(null);
  const [error, setError] = useState<{ text: string; fields?: Record<string, string> } | null>(null);
  const [made, setMade] = useState<{ id: string; inboundKey?: string; inboundUrl?: string | null } | null>(null);
  const [pending, start] = useTransition();
  const payload = () => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
  const fieldErrors = (fe: unknown) => (Array.isArray(fe) ? Object.fromEntries((fe as { path: string; message: string }[]).map((e) => [e.path, e.message])) : fe && typeof fe === 'object' ? (fe as Record<string, string>) : undefined);
  const runTest = () => start(async () => {
    setError(null);
    const r = await withMfa(() => hubTestAction({ provider: item.key, values: payload() }));
    if (r.ok) setTest(r.data!); else { setTest(null); setError({ text: r.message, fields: fieldErrors(r.fieldErrors) }); }
  });
  const connect = () => start(async () => {
    setError(null);
    const r = await withMfa(() => hubConnectAction({ provider: item.key, name: name.trim(), values: payload(), share }));
    if (!r.ok) return setError({ text: r.message, fields: fieldErrors(r.fieldErrors) });
    if (r.data!.inboundKey) setMade(r.data!);
    else { onClose(); router.push(`/settings/integrations/connections/${r.data!.id}?new=1`); }
  });
  const STEPS = ['Before you start', 'Enter the details', 'Test and share'];
  const canCall = item.actions.includes('call');
  const usable = item.actions.includes('message') || canCall;
  return (
    <Dialog open onClose={onClose} size="lg" title={<span className="flex items-center gap-3"><ProviderTile name={item.name} category={item.category} size={32} /> Connect {item.name}</span>} description={item.description}>
      {made ? (
        <div className="grid gap-4" data-testid="hub-inbound-made">
          <Alert tone="success" title={`${item.name} is connected`}>Give the address and key below to the other system. The key is shown only now.</Alert>
          <Field label="Address for the other system to call" help={false}>{(p) => <Input {...p} readOnly value={made.inboundUrl ?? ''} data-testid="hub-inbound-url" />}</Field>
          <SecretOnce label="key" value={made.inboundKey!} onDone={() => { onClose(); router.push(`/settings/integrations/connections/${made.id}`); }} />
          {item.key === 'sampconnect' && <Alert tone="info" title="Last step, in SampConnect">Open Integrations &gt; Sampledge modules &gt; SampCrew, paste this address as the API base URL and this key as the API key, then set the mode to Live.</Alert>}
        </div>
      ) : (
        <div className="grid gap-5">
          <ol className="flex flex-wrap gap-2 text-xs" aria-label="Steps">
            {STEPS.map((s, i) => (
              <li key={s} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1', i === step ? 'bg-accent-subtle font-medium text-accent' : i < step ? 'text-success' : 'text-fg-subtle')}>
                <span className={cn('inline-flex size-4 items-center justify-center rounded-full text-[0.625rem]', i < step ? 'bg-success text-on-success' : 'border border-current')}>{i < step ? '✓' : i + 1}</span>{s}
              </li>
            ))}
          </ol>
          {error && <Alert tone="danger" title="Not yet">{error.text}</Alert>}
          {step === 0 && (
            <div className="grid gap-3" data-testid="hub-wizard-steps">
              {item.steps.map((s, i) => (
                <div key={i} className="flex gap-3 rounded-lg border border-border p-3">
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-xs font-semibold text-accent">{i + 1}</span>
                  <div className="text-sm">
                    <p className="font-medium text-fg">{s.title}</p>
                    <p className="text-fg-muted">{s.body}</p>
                    {s.link && <a href={s.link.href} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline">{s.link.label} <ExternalLink className="size-3" /></a>}
                  </div>
                </div>
              ))}
              {item.docsUrl && <a href={item.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline"><BookOpen className="size-3.5" /> {item.name} documentation</a>}
              <p className="flex items-center gap-1.5 text-xs text-fg-subtle"><ShieldCheck className="size-3.5" /> Keys and passwords are encrypted. Nobody, including SampCrew staff, can read them back.</p>
              {item.actions.length > 0 && <p className="text-xs text-fg-subtle">Once connected: {item.actions.map((a) => HUB_ACTION_LABEL[a]).join(', ')}.</p>}
            </div>
          )}
          {step === 1 && (
            <div className="grid gap-4">
              <Field label="Name in SampCrew" required hint="So you can tell connections apart, e.g. the channel or account." help={false}>{(p) => <Input {...p} data-testid="hub-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
              {item.fields.length ? <FieldsForm fields={item.fields} values={values} errors={error?.fields} onChange={(k, v) => { setValues((x) => ({ ...x, [k]: v })); setTest(null); }} /> : <p className="text-sm text-fg-muted">Nothing to enter: SampCrew makes the address and key when you connect.</p>}
            </div>
          )}
          {step === 2 && (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" data-testid="hub-test" loading={pending} onClick={runTest}>Test connection</Button>
                {test && <span data-testid="hub-test-result" className={cn('text-sm', test.ok ? 'text-success' : 'text-danger')}>{test.ok ? '✓ ' : '✗ '}{test.message}</span>}
              </div>
              {usable && (
                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 text-sm font-medium text-fg">Who else may use it</p>
                  <ShareEditor share={share} onChange={setShare} workspaces={workspaces} canCall={canCall} />
                </div>
              )}
            </div>
          )}
          <div className="flex justify-between gap-2 border-t border-border pt-4">
            <Button variant="ghost" onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? 'Back' : 'Cancel'}</Button>
            {step < 2 ? (
              <Button data-testid="hub-next" disabled={step === 1 && name.trim().length < 3} onClick={() => { setError(null); setStep(step + 1); }}>Next</Button>
            ) : (
              <Button data-testid="hub-save" loading={pending} disabled={name.trim().length < 3} onClick={connect}>Connect</Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Activity({ rows }: { rows: HubLogView[] }) {
  const [failed, setFailed] = useState(false);
  const shown = failed ? rows.filter((r) => !r.ok) : rows;
  return (
    <Card>
      <CardHeader title="Activity & errors" description="Tests, connects, messages, API calls, events and incoming calls, newest first." action={<label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" data-testid="hub-failed-only" checked={failed} onChange={(e) => setFailed(e.target.checked)} /> Failed only</label>} />
      <LogTable rows={shown} />
    </Card>
  );
}

function UsageTab({ usage }: { usage: HubUsage }) {
  const max = Math.max(1, ...usage.days.map((d) => d.calls));
  const pct = usage.monthlyCalls > 0 ? Math.min(100, Math.round((usage.callsThisMonth / usage.monthlyCalls) * 100)) : 0;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Calls per day" description="Messages, API calls, events and incoming calls in the last 30 days. Tests are not counted." />
        <CardBody>
          {usage.days.length === 0 ? <p className="text-sm text-fg-muted">No calls yet.</p> : (
            <div className="flex h-40 items-end gap-1" role="img" aria-label="Calls per day">
              {usage.days.map((d) => (
                <div key={d.day} className="flex flex-1 flex-col justify-end" title={`${d.day}: ${d.calls} calls, ${d.errors} failed`}>
                  <div className="rounded-t bg-accent" style={{ height: `${Math.max(4, ((d.calls - d.errors) / max) * 100)}%` }} />
                  {d.errors > 0 && <div className="bg-danger" style={{ height: `${(d.errors / max) * 100}%` }} />}
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="This month" />
        <CardBody className="grid gap-3 text-sm">
          <div>
            <div className="flex justify-between"><span>Calls</span><span className="tabular-nums">{usage.callsThisMonth.toLocaleString()} / {limitText(usage.monthlyCalls)}</span></div>
            {usage.monthlyCalls > 0 && <div className="mt-1 h-2 rounded-full bg-bg-subtle"><div className={cn('h-2 rounded-full', pct > 90 ? 'bg-danger' : 'bg-accent')} style={{ width: `${pct}%` }} /></div>}
          </div>
          <div className="flex justify-between"><span>Connections</span><span className="tabular-nums">{usage.connections} / {limitText(usage.maxConnections)}</span></div>
          <div className="grid gap-1 border-t border-border pt-3">
            {usage.byConnection.length === 0 && <span className="text-fg-muted">No use yet.</span>}
            {usage.byConnection.map((c) => <div key={c.connectionId} className="flex justify-between"><span className="truncate">{c.name}</span><span className="tabular-nums text-fg-muted">{c.calls}{c.errors ? ` (${c.errors} failed)` : ''}</span></div>)}
          </div>
          <p className="text-xs text-fg-subtle">Limits come from your plan. SampCrew Support can raise them.</p>
        </CardBody>
      </Card>
    </div>
  );
}

function Developer({ apiBase }: { apiBase: string }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader title="Read SampCrew from your systems" />
        <CardBody className="grid gap-2 text-[0.8125rem] text-fg-muted">
          <p>Create a REST API key with only the scopes you need, then call <code className="font-mono text-fg">{apiBase}/api/v1/…</code> with <code className="font-mono text-fg">Authorization: Bearer &lt;key&gt;</code>.</p>
          <Link href="/settings/integrations/api-keys" className="text-accent hover:underline">Manage API keys</Link>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Receive SampCrew events" />
        <CardBody className="grid gap-2 text-[0.8125rem] text-fg-muted">
          <p>Outgoing webhooks post signed JSON events (<code className="font-mono">Sampledge-Signature: t=…,v1=…</code>, HMAC-SHA256 of <code className="font-mono">t.body</code>). Deliveries retry and are logged.</p>
          <Link href="/settings/integrations/webhooks" className="text-accent hover:underline">Manage outgoing webhooks</Link>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Send data into SampCrew" />
        <CardBody className="text-[0.8125rem] text-fg-muted">Connect an <strong>Incoming webhook</strong> from the catalogue: SampCrew makes a private address and key. Each call is checked, logged and shown under Activity.</CardBody>
      </Card>
      <Card>
        <CardHeader title="Call any API through SampCrew" />
        <CardBody className="text-[0.8125rem] text-fg-muted">Connect a <strong>Custom API</strong> or any API relay provider. The key stays encrypted on the server; HR Workspace people you share it with can call it without ever seeing the key, and every call counts toward your monthly limit.</CardBody>
      </Card>
    </div>
  );
}
