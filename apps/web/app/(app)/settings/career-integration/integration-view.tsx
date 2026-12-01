'use client';
import { CAREER_CAP_LABEL, CAREER_CAPS, CAREER_STAGE_KINDS, type CareerCap, type CareerStage } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, Select, Switch, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { ArrowDown, ArrowUp, CheckCircle2, Copy, Globe, KeyRound, Plug, Plus, RefreshCw, ShieldCheck, Trash2, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { NoticeBar } from '../../recruitment/crm/crm-ui';
import { useRunner } from '../../recruitment/use-runner';
import { CareerHero } from '../../career-enquiry/career-art';
import {
  fetchNowAction, generateKeysAction, retryAction, saveFetchAction, saveAccessAction, saveIntegrationAction, saveMappingAction, saveStagesAction, testConnectionAction,
} from '../../career-enquiry/career-actions';
import type { CareerContext } from '../../career-enquiry/career-types';
import { ago, when } from '../../career-enquiry/career-ui';

export interface IntegrationSettings {
  integration: null | {
    id: string; websiteName: string; websiteUrl: string; statusWebhookUrl: string | null; enabled: boolean; sendStatusUpdates: boolean; defaultHrWorkspaceId: string | null;
    defaultHrMembershipId: string | null; defaultRecruiterMembershipId: string | null; autoMoveToCrm: boolean; candidateAcknowledgement: boolean; notifyOnNew: boolean; notifySuperWorkspace: boolean;
    apiUrl: string; endpoint: string; hasApiKey: boolean; apiKeyHint: string | null; apiKeyCreatedAt: string | null; hasWebhookSecret: boolean; lastReceivedAt: string | null; lastSuccessAt: string | null;
    lastError: string | null; lastErrorAt: string | null; receivedCount: number; lastFields: string[]; lastTest: { ok: boolean; message: string; inbound: string; at: string } | null;
    mapping: Record<string, string>; status: 'not_connected' | 'paused' | 'error' | 'connected' | 'waiting';
    intakeProblem: string | null;
    pull: {
      hasKey: boolean; keyHint: string | null; enabled: boolean; baseUrl: string; customBaseUrl: boolean; lastPullAt: string | null; pulledCount: number; everyMinutes: number;
      lastPull: { ok: boolean; message: string; read: number; imported: number; alreadyHere: number; failed: number; at: string } | null;
    } | null;
  };
  fields: readonly { key: string; label: string; default: string; group: string }[];
  stages: CareerStage[];
  counts: { failed: number; pending: number; succeeded7d: number };
}
export interface AccessRows { rows: { key: string; name: string; central: boolean; enabled: boolean; scope: 'all' | 'assigned'; caps: CareerCap[]; applications: number; updatedAt: string | null; updatedBy: string | null }[] }
export interface SyncLog { rows: { id: string; direction: string; status: string; attempts: number; applicationCode: string | null; applicationId: string | null; lastError: string | null; lastStatusCode: number | null; nextAttemptAt: string | null; createdAt: string; doneAt: string | null; what: string }[] }

const TABS: [string, string][] = [['connection', 'Connection'], ['mapping', 'Field mapping'], ['stages', 'Pipeline stages'], ['access', 'Who works on it'], ['log', 'Sync log']];
const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  connected: { label: 'Connected', tone: 'success' }, waiting: { label: 'Keys made · waiting for the first application', tone: 'info' }, error: { label: 'Error', tone: 'danger' },
  paused: { label: 'Paused', tone: 'warning' }, not_connected: { label: 'Not connected', tone: 'neutral' },
};
const KIND_LABEL: Record<string, string> = { open: 'In progress', won: 'Positive', lost: 'Closed', paused: 'On hold' };

/** A switch with its words beside it (the shared Switch carries its label for screen readers only). */
function LabeledSwitch(props: Parameters<typeof Switch>[0] & { strong?: boolean }) {
  const { strong, ...rest } = props;
  return (
    <span className="inline-flex items-center gap-2.5">
      <Switch {...rest} />
      <span aria-hidden className={`text-[0.8125rem] ${strong ? 'font-medium text-fg' : 'text-fg-muted'} ${rest.disabled ? 'opacity-60' : ''}`} onClick={() => !rest.disabled && rest.onChange(!rest.checked)}>{rest.label}</span>
    </span>
  );
}

function CopyField({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label}>
      {() => (<div className="flex gap-2">
        <Input readOnly value={value} className="font-mono text-xs" data-testid={testId} onFocus={(e) => e.target.select()} />
        <Button type="button" variant="secondary" size="md" onClick={() => { void navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }} aria-label={`Copy ${label}`}>
          {copied ? <CheckCircle2 className="size-4 text-success" /> : <Copy className="size-4" />}
        </Button>
      </div>)}
    </Field>
  );
}

export function IntegrationView({ ctx, settings, access, log, tab }: { ctx: CareerContext; settings: IntegrationSettings; access: AccessRows; log: SyncLog; tab: string }) {
  const { pending, notice, run } = useRunner();
  const [current, setCurrent] = useState(TABS.some(([k]) => k === tab) ? tab : 'connection');
  const i = settings.integration;
  const [form, setForm] = useState({
    websiteName: i?.websiteName ?? 'Frequent Research', websiteUrl: i?.websiteUrl ?? 'https://www.frequentresearch.com', statusWebhookUrl: i?.statusWebhookUrl ?? '',
    defaultHrWorkspaceId: i?.defaultHrWorkspaceId ?? '', defaultHrMembershipId: i?.defaultHrMembershipId ?? '', defaultRecruiterMembershipId: i?.defaultRecruiterMembershipId ?? '',
  });
  const [flags, setFlags] = useState({
    enabled: i?.enabled ?? true, sendStatusUpdates: i?.sendStatusUpdates ?? true, autoMoveToCrm: i?.autoMoveToCrm ?? false, candidateAcknowledgement: i?.candidateAcknowledgement ?? false,
    notifyOnNew: i?.notifyOnNew ?? true, notifySuperWorkspace: i?.notifySuperWorkspace ?? true,
  });
  const [keys, setKeys] = useState<{ name: string; value: string }[] | null>(null);
  const [confirmKeys, setConfirmKeys] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string>>(i?.mapping ?? Object.fromEntries(settings.fields.map((x) => [x.key, x.default])));
  const [stages, setStages] = useState(settings.stages.map((s) => ({ key: s.key, label: s.label, kind: s.kind, active: s.active, system: s.system })));
  const [rows, setRows] = useState(access.rows);
  const [readKey, setReadKey] = useState('');
  const [pullOn, setPullOn] = useState(i?.pull?.enabled ?? true);
  const setF = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const status = STATUS[i?.status ?? 'not_connected']!;

  const save = () => run(() => saveIntegrationAction({
    ...form, statusWebhookUrl: form.statusWebhookUrl || null, defaultHrWorkspaceId: form.defaultHrWorkspaceId || null, defaultHrMembershipId: form.defaultHrMembershipId || null,
    defaultRecruiterMembershipId: form.defaultRecruiterMembershipId || null, ...flags,
  }));
  const makeKeys = () => { setConfirmKeys(false); run(() => generateKeysAction(), (d) => setKeys((d as { websiteKeys: { name: string; value: string }[] }).websiteKeys)); };
  const move = (idx: number, by: number) => setStages((list) => {
    const next = [...list];
    const j = idx + by;
    if (j < 1 || j >= next.length || idx === 0) return list;
    [next[idx], next[j]] = [next[j]!, next[idx]!];
    return next;
  });

  return (
    <div className="grid gap-6">
      <section className="ce-rise relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-indigo-50 via-bg-elevated to-amber-50 p-5 dark:from-indigo-950/50 dark:to-amber-950/20">
        <div className="relative grid items-center gap-4 md:grid-cols-[1fr_16rem]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status.tone} dot>{status.label}</Badge>
              {i?.lastReceivedAt && <span className="text-xs text-fg-muted">Last application {ago(i.lastReceivedAt)} · {i.receivedCount} received</span>}
            </div>
            <h2 className="mt-2 flex items-center gap-2 text-lg font-semibold"><Globe className="size-5 text-accent" /> {i?.websiteName ?? 'Your website'}</h2>
            <p className="text-[0.8125rem] text-fg-muted">{i?.websiteUrl ?? 'Save the website details, make the keys, and paste them into the website’s super admin.'}</p>
            {i?.lastError && i.status === 'error' && <p className="mt-2 text-xs text-danger">Last error {ago(i.lastErrorAt)}: {i.lastError}</p>}
            <p className="mt-2 text-xs text-fg-muted">{settings.counts.succeeded7d} synced in 7 days · {settings.counts.pending} waiting · <span className={settings.counts.failed ? 'font-medium text-danger' : ''}>{settings.counts.failed} failed</span></p>
          </div>
          <CareerHero className="hidden h-auto w-full md:block" />
        </div>
      </section>

      <nav aria-label="Career Integration sections" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex w-max min-w-full gap-1 rounded-xl border border-border bg-bg-elevated p-1">
          {TABS.map(([k, label]) => (
            <li key={k}><button type="button" onClick={() => setCurrent(k)} aria-current={current === k ? 'page' : undefined}
              className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium ${current === k ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:bg-bg-subtle hover:text-fg'}`}>{label}{k === 'log' && settings.counts.failed ? <span className="ml-1.5 rounded-full bg-danger px-1.5 text-xs text-on-danger">{settings.counts.failed}</span> : null}</button></li>
          ))}
        </ul>
      </nav>
      <NoticeBar notice={notice} />

      {current === 'connection' && (
        <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <Card>
            <CardHeader title="Website" description="The website that sends applications." />
            <CardBody className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Website name">{(p) => <Input {...p} value={form.websiteName} onChange={setF('websiteName')} data-testid="career-website-name" />}</Field>
                <Field label="Website address">{(p) => <Input {...p} type="url" value={form.websiteUrl} onChange={setF('websiteUrl')} data-testid="career-website-url" />}</Field>
              </div>
              <Field label="Status update address" hint="Where SampCrew sends each status change. Leave empty for the website’s own SampCrew webhook.">
                {(p) => <Input {...p} type="url" value={form.statusWebhookUrl} onChange={setF('statusWebhookUrl')} placeholder={`${form.websiteUrl.replace(/\/+$/, '')}/api/v1/integrations/sampcrew/webhook`} />}
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="New applications go to">
                  {(p) => <Select {...p} value={form.defaultHrWorkspaceId} onChange={setF('defaultHrWorkspaceId')}><option value="">Company-wide HR team</option>{ctx.hrWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}
                </Field>
                <Field label="Default HR">{(p) => <Select {...p} value={form.defaultHrMembershipId} onChange={setF('defaultHrMembershipId')}><option value="">Nobody</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
                <Field label="Default recruiter">{(p) => <Select {...p} value={form.defaultRecruiterMembershipId} onChange={setF('defaultRecruiterMembershipId')}><option value="">Nobody</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
              </div>
              <div className="grid gap-2 rounded-lg border border-border p-3">
                {([
                  ['enabled', 'Receive applications from this website'], ['sendStatusUpdates', 'Send every status change back to the website’s super admin'],
                  ['notifyOnNew', 'Notify the assigned HR and recruiter of each new application'], ['notifySuperWorkspace', 'Also notify Super Workspace'],
                  ['candidateAcknowledgement', 'Email the candidate that their application was received'], ['autoMoveToCrm', 'Move every new application straight to Candidate CRM'],
                ] as const).map(([k, label]) => (
                  <LabeledSwitch key={k} label={label} checked={flags[k]} onChange={(v) => setFlags((x) => ({ ...x, [k]: v }))} />
                ))}
              </div>
              <div><Button loading={pending} onClick={save} data-testid="career-save-website">Save</Button></div>
            </CardBody>
          </Card>

          <div className="grid content-start gap-6">
            <Card className="border-accent/40 ring-1 ring-accent/20">
              <CardHeader title="Bring in every application from the website"
                description="Your website sends an application only once, at the moment it is submitted, and only while its keys are saved. With a read key, SampCrew also reads every application the website has ever received, and checks for new ones every few minutes. SampCrew never changes anything on the website." />
              <CardBody className="grid gap-3 text-[0.8125rem]">
                {!i ? <p className="text-fg-muted">Save the website first.</p> : (
                  <>
                    {i.pull?.lastPull && (
                      <div className={`flex gap-2 rounded-lg p-3 ${i.pull.lastPull.ok ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger'}`} data-testid="career-fetch-result">
                        {i.pull.lastPull.ok ? <Wifi className="size-4 shrink-0" /> : <WifiOff className="size-4 shrink-0" />}
                        <span><span className="block font-medium">{i.pull.lastPull.message}</span><span className="block text-xs opacity-80">Fetched {ago(i.pull.lastPull.at)} · {i.pull.pulledCount} brought in so far</span></span>
                      </div>
                    )}
                    <Field label="Website read key" hint={i.pull?.hasKey ? `Saved (${i.pull.keyHint}). Paste a new one to replace it.` : 'In the website super admin: System > Sampforce > Make an API key. Tick only “careers:read”, no IP limit. Paste the key that starts with sfk_.'}>
                      {(p) => <Input {...p} type="password" autoComplete="off" value={readKey} onChange={(e) => setReadKey(e.target.value)} placeholder={i.pull?.hasKey ? '••••••••••••' : 'sfk_…'} className="font-mono text-xs" data-testid="career-read-key" />}
                    </Field>
                    <LabeledSwitch label={`Check the website for new applications every ${i.pull?.everyMinutes ?? 5} minutes`} checked={pullOn} onChange={setPullOn} />
                    <p className="text-xs text-fg-subtle">Reads from <span className="font-mono">{i.pull?.baseUrl}</span></p>
                    <div className="flex flex-wrap gap-2">
                      <Button loading={pending} onClick={() => run(() => saveFetchAction({ apiKey: readKey.trim() || undefined, enabled: pullOn }), () => setReadKey(''))} data-testid="career-read-key-save">Save read key</Button>
                      <Button variant="secondary" loading={pending} disabled={!i.pull?.hasKey} onClick={() => run(fetchNowAction)} data-testid="career-fetch-now"><RefreshCw className="size-3.5" /> Fetch now</Button>
                      {i.pull?.hasKey && <Button variant="ghost" onClick={() => run(() => saveFetchAction({ apiKey: null, enabled: false }))}><Trash2 className="size-3.5" /> Remove key</Button>}
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
            {i?.intakeProblem && (
              <Alert tone="warning" title="The website cannot send applications to this SampCrew address">{i.intakeProblem} Until then, the read key above still brings every application in.</Alert>
            )}
            <Card>
              <CardHeader title="Keys for the website" description="Paste these three into the website’s super admin, under Connections & keys. SampCrew keeps only a fingerprint of the key and an encrypted secret." />
              <CardBody className="grid gap-3">
                {!i ? <p className="text-[0.8125rem] text-fg-muted">Save the website first.</p> : keys ? (
                  <>
                    <Alert tone="warning">Copy them now. They are not shown again; making new keys stops the old ones at once.</Alert>
                    {keys.map((k) => <CopyField key={k.name} label={k.name} value={k.value} testId={`career-key-${k.name}`} />)}
                  </>
                ) : (
                  <>
                    <dl className="grid gap-2 text-[0.8125rem]">
                      <div><dt className="text-xs text-fg-subtle">SAMPCREW_API_URL</dt><dd className="break-all font-mono text-xs">{i.apiUrl}</dd></div>
                      <div><dt className="text-xs text-fg-subtle">SAMPCREW_API_KEY</dt><dd className="font-mono text-xs">{i.hasApiKey ? `${i.apiKeyHint ?? 'scce_…'} (made ${ago(i.apiKeyCreatedAt)})` : 'Not made yet'}</dd></div>
                      <div><dt className="text-xs text-fg-subtle">SAMPCREW_WEBHOOK_SECRET</dt><dd className="font-mono text-xs">{i.hasWebhookSecret ? 'Saved (encrypted)' : 'Not made yet'}</dd></div>
                    </dl>
                    <div><Button variant={i.hasApiKey ? 'secondary' : 'primary'} onClick={() => (i.hasApiKey ? setConfirmKeys(true) : makeKeys())} loading={pending} data-testid="career-make-keys"><KeyRound className="size-3.5" /> {i.hasApiKey ? 'Make new keys' : 'Make the keys'}</Button></div>
                  </>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Test the connection" description="SampCrew sends the website a signed test update and reports what it answered." />
              <CardBody className="grid gap-3 text-[0.8125rem]">
                {i?.lastTest && (
                  <div className={`flex gap-2 rounded-lg p-3 ${i.lastTest.ok ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger'}`}>
                    {i.lastTest.ok ? <Wifi className="size-4 shrink-0" /> : <WifiOff className="size-4 shrink-0" />}
                    <span><span className="block font-medium">{i.lastTest.message}</span><span className="block text-xs opacity-80">{i.lastTest.inbound} Tested {ago(i.lastTest.at)}.</span></span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={!i} loading={pending} onClick={() => run(() => testConnectionAction())} data-testid="career-test"><Plug className="size-3.5" /> Test connection</Button>
                  <Button variant="ghost" disabled={!i || !settings.counts.failed} onClick={() => run(() => retryAction())}><RefreshCw className="size-3.5" /> Retry failed ({settings.counts.failed})</Button>
                </div>
                <ol className="grid list-decimal gap-1 pl-5 text-xs text-fg-muted">
                  <li>Save the website above and make the keys.</li>
                  <li>In the website’s super admin, open Connections &amp; keys and paste SAMPCREW_API_URL, SAMPCREW_API_KEY and SAMPCREW_WEBHOOK_SECRET.</li>
                  <li>Test the connection here, then submit a test application on the careers page (or use “Send again” on one in its super admin).</li>
                </ol>
              </CardBody>
            </Card>
          </div>
          <Dialog open={confirmKeys} onClose={() => setConfirmKeys(false)} title="Make new keys?" description="The website stops being able to send applications until you paste the new keys into its super admin."
            footer={<><Button variant="ghost" onClick={() => setConfirmKeys(false)}>Cancel</Button><Button variant="danger" onClick={makeKeys}>Make new keys</Button></>}>
            <p className="text-[0.8125rem]">Use this if a key may have leaked, or when moving to a new website.</p>
          </Dialog>
        </div>
      )}

      {current === 'mapping' && (
        <Card>
          <CardHeader title="Field mapping" description="Which website field fills each SampCrew field. The defaults match the Frequent Research website. Use dots for nested fields, such as cv.url." />
          {i?.lastFields.length ? <CardBody className="border-b border-border text-xs text-fg-muted">The last application had these fields: <span className="font-mono">{i.lastFields.join(', ')}</span></CardBody> : null}
          <Table>
            <THead><TR><TH>SampCrew field</TH><TH>Website field</TH><TH><span className="sr-only">Default</span></TH></TR></THead>
            <TBody>
              {settings.fields.map((x) => (
                <TR key={x.key}>
                  <TD><span className="block font-medium">{x.label}</span><span className="text-xs text-fg-subtle">{x.group}</span></TD>
                  <TD><Input aria-label={`Website field for ${x.label}`} value={mapping[x.key] ?? ''} onChange={(e) => setMapping((m) => ({ ...m, [x.key]: e.target.value }))} className="font-mono text-xs" placeholder="Not used" /></TD>
                  <TD className="text-xs text-fg-subtle">{mapping[x.key] !== x.default && <button type="button" className="text-accent hover:underline" onClick={() => setMapping((m) => ({ ...m, [x.key]: x.default }))}>Reset to {x.default}</button>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <CardBody><Button disabled={!i} loading={pending} onClick={() => run(() => saveMappingAction(mapping))}>Save mapping</Button></CardBody>
        </Card>
      )}

      {current === 'stages' && (
        <Card>
          <CardHeader title="Pipeline stages" description="Rename, reorder, add or switch off stages. New Application, Joined and Rejected always stay. A stage in use cannot be removed." />
          <ul className="divide-y divide-border">
            {stages.map((s, idx) => (
              <li key={s.key} className="grid items-center gap-2 px-5 py-2 sm:grid-cols-[2rem_1fr_10rem_auto_auto]">
                <span className="text-xs tabular-nums text-fg-subtle">{idx + 1}</span>
                <Input aria-label={`Name of stage ${idx + 1}`} value={s.label} onChange={(e) => setStages((l) => l.map((x, j) => (j === idx ? { ...x, label: e.target.value } : x)))} />
                <Select aria-label="Kind" value={s.kind} disabled={s.system} onChange={(e) => setStages((l) => l.map((x, j) => (j === idx ? { ...x, kind: e.target.value as CareerStage['kind'] } : x)))}>
                  {CAREER_STAGE_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </Select>
                <LabeledSwitch label="In use" checked={s.active} disabled={s.system} onChange={(v) => setStages((l) => l.map((x, j) => (j === idx ? { ...x, active: v } : x)))} />
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Up" disabled={idx <= 1} onClick={() => move(idx, -1)}><ArrowUp className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Down" disabled={idx === 0 || idx === stages.length - 1} onClick={() => move(idx, 1)}><ArrowDown className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Remove" disabled={s.system} onClick={() => setStages((l) => l.filter((_, j) => j !== idx))}><Trash2 className="size-3.5" /></Button>
                </span>
              </li>
            ))}
          </ul>
          <CardBody className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setStages((l) => [...l, { key: `stage_${Date.now().toString(36)}`, label: 'New stage', kind: 'open', active: true, system: false }])}><Plus className="size-3.5" /> Add stage</Button>
            <Button loading={pending} onClick={() => run(() => saveStagesAction(stages.map(({ key, label, kind, active }) => ({ key, label, kind, active }))))}>Save stages</Button>
          </CardBody>
        </Card>
      )}

      {current === 'access' && (
        <Card>
          <CardHeader title="Who works on applications" description="Super Workspace always sees every application. Each HR Workspace has Website Enquiries switched on by default and sees the company-wide applications plus its own. Switch one off, limit it to applications assigned to its people, or change what it may do." />
          <ul className="divide-y divide-border" data-testid="career-access">
            {rows.map((r, idx) => (
              <li key={r.key} className="grid gap-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <LabeledSwitch strong label={r.name} testId={`career-access-${r.central ? 'central' : r.name}`} checked={r.enabled} onChange={(v) => setRows((l) => l.map((x, j) => (j === idx ? { ...x, enabled: v, caps: v && !x.caps.length ? ['cv', 'contact', 'manage', 'interviews', 'crm'] : x.caps } : x)))} />
                  <span className="text-xs text-fg-subtle">{r.applications} application{r.applications === 1 ? '' : 's'}{r.updatedBy ? ` · changed by ${r.updatedBy} ${ago(r.updatedAt)}` : ''}</span>
                  {r.enabled && (
                    <Select aria-label={`What ${r.name} sees`} className="ml-auto w-auto" value={r.scope} onChange={(e) => setRows((l) => l.map((x, j) => (j === idx ? { ...x, scope: e.target.value as 'all' | 'assigned' } : x)))}>
                      <option value="all">All its applications</option><option value="assigned">Only those assigned to its people</option>
                    </Select>
                  )}
                </div>
                {r.enabled && (
                  <div className="flex flex-wrap gap-x-5 gap-y-2 pl-1">
                    {CAREER_CAPS.map((c) => (
                      <Checkbox key={c} label={CAREER_CAP_LABEL[c]} checked={r.caps.includes(c)}
                        onChange={(e) => setRows((l) => l.map((x, j) => (j === idx ? { ...x, caps: e.target.checked ? [...x.caps, c] : x.caps.filter((y) => y !== c) } : x)))} />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <CardBody className="flex items-center gap-3">
            <Button loading={pending} onClick={() => run(() => saveAccessAction(rows.map((r) => ({ key: r.key, enabled: r.enabled, scope: r.scope, caps: r.caps }))))} data-testid="career-access-save"><ShieldCheck className="size-3.5" /> Save access</Button>
            <span className="text-xs text-fg-muted">Employee Workspace never sees Career Enquiry.</span>
          </CardBody>
        </Card>
      )}

      {current === 'log' && (
        <Card>
          <CardHeader title="Sync log" description="Every application, CV and status update between the website and SampCrew. Failures are retried on their own, then wait here."
            action={settings.counts.failed ? <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => retryAction())}><RefreshCw className="size-3.5" /> Retry all failed</Button> : undefined} />
          {log.rows.length === 0 ? <EmptyState title="Nothing yet" description="The first application from the website shows up here." /> : (
            <Table>
              <THead><TR><TH>What</TH><TH>Application</TH><TH>Status</TH><TH>When</TH><TH><span className="sr-only">Retry</span></TH></TR></THead>
              <TBody>
                {log.rows.map((r) => (
                  <TR key={r.id}>
                    <TD><span className="block">{r.what}</span>{r.lastError && <span className="block text-xs text-danger">{r.lastError}{r.lastStatusCode ? ` (HTTP ${r.lastStatusCode})` : ''}</span>}</TD>
                    <TD>{r.applicationId ? <a href={`/career-enquiry/applications/${r.applicationId}`} className="text-accent hover:underline">{r.applicationCode}</a> : '—'}</TD>
                    <TD><Badge tone={r.status === 'succeeded' ? 'success' : r.status === 'failed' ? 'danger' : 'warning'}>{r.status === 'succeeded' ? 'Done' : r.status === 'failed' ? 'Failed' : r.status === 'running' ? 'Running' : 'Waiting'}</Badge><span className="ml-1 text-xs text-fg-subtle">{r.attempts} attempt{r.attempts === 1 ? '' : 's'}</span></TD>
                    <TD className="text-xs text-fg-muted">{when(r.createdAt)}{r.status === 'pending' && r.nextAttemptAt ? <span className="block">next try {when(r.nextAttemptAt)}</span> : null}</TD>
                    <TD>{r.status === 'failed' && <Button size="sm" variant="ghost" onClick={() => run(() => retryAction([r.id]))}>Retry</Button>}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
