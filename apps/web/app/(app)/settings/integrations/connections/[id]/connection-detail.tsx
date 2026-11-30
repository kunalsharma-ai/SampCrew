'use client';
import { HUB_ACTION_LABEL, type HubCatalogueItem, type HubConnectionView, type HubLogView, type HubShare } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, cn, Field, Input, Select, Textarea } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useMfaRetry } from '@/components/mfa-step-up';
import type { ActionResult } from '@/lib/api';
import { hubCallAction, hubDisconnectAction, hubMessageAction, hubRotateAction, hubShareAction, hubTestAction, hubTestSavedAction, type HubTestResult, hubUpdateAction } from '../../hub-actions';
import { FieldsForm, LogTable, ShareEditor, shareSummary } from '../../hub-parts';
import { when } from '../../labels';
import { SecretOnce } from '../../secret-once';

type Notice = { tone: 'success' | 'danger'; text: string } | null;

export function ConnectionDetail({ connection: c, logs, item, workspaces, justMade }: { connection: HubConnectionView; logs: HubLogView[]; item: HubCatalogueItem | null; workspaces: { id: string; name: string }[]; justMade: boolean }) {
  const router = useRouter();
  const withMfa = useMfaRetry();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<Notice>(justMade ? { tone: 'success', text: `${c.providerName} is connected and its test passed.` } : null);
  const [test, setTest] = useState<HubTestResult | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const run = <T,>(fn: () => Promise<ActionResult<T>>, after?: (d: T | undefined) => void) => start(async () => {
    const r = await withMfa(fn);
    setNotice(r.ok ? (r.message ? { tone: 'success', text: r.message } : null) : { tone: 'danger', text: r.message });
    if (r.ok) { after?.(r.data); router.refresh(); }
  });
  const gone = c.status === 'disconnected';
  const fields = item?.fields ?? [];
  const usable = c.actions.includes('message') || c.actions.includes('call');
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="grid content-start gap-6 lg:col-span-2">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {key && <SecretOnce label="key" value={key} onDone={() => setKey(null)} />}
        {gone ? (
          <Reconnect c={c} item={item} pending={pending} onSave={(values) => run(() => hubUpdateAction(c.id, { values }), (d) => d?.inboundKey && setKey(d.inboundKey))} />
        ) : (
          <>
            <Card>
              <CardHeader title="Connection test" description="One small read-only request (or a short test message) with the saved details." action={<Button size="sm" variant="secondary" data-testid="hub-test-saved" loading={pending} onClick={() => run(() => hubTestSavedAction(c.id), (d) => d && setTest(d))}>Test now</Button>} />
              <CardBody className="text-sm">
                {(() => {
                  const t = test ?? c.lastTest;
                  if (!t) return <p className="text-fg-muted">Not tested yet.</p>;
                  return <p data-testid="hub-last-test" className={t.ok ? 'text-success' : 'text-danger'}>{t.ok ? '✓' : '✗'} {t.message}{'at' in t ? <span className="ml-2 text-xs text-fg-subtle">{when(t.at)}</span> : null}</p>;
                })()}
                {c.status === 'error' && c.statusReason && <p className="mt-2 text-xs text-danger">{c.statusReason}</p>}
              </CardBody>
            </Card>
            {fields.length > 0 && <EditDetails c={c} item={item!} pending={pending} onSave={(body) => run(() => hubUpdateAction(c.id, body))} />}
            {usable && <TryIt id={c.id} actions={c.actions} name={item?.name ?? c.providerName} toLabel={item?.toLabel ?? null} />}
          </>
        )}
        <Card>
          <CardHeader title="Activity" description="Everything this connection did, newest first. Failed calls show what the other system answered (secrets are hidden)." />
          <LogTable rows={logs} showConnection={false} />
        </Card>
      </div>
      <div className="grid content-start gap-6">
        <Card>
          <CardHeader title="At a glance" />
          <CardBody className="grid gap-2 text-sm">
            <Row k="Calls this month" v={`${c.usageThisMonth.calls}${c.usageThisMonth.errors ? ` (${c.usageThisMonth.errors} failed)` : ''}`} />
            <Row k="Last used" v={when(c.lastUsedAt)} />
            <Row k="Connected" v={when(c.createdAt)} />
            {c.actions.length > 0 && <Row k="Can" v={c.actions.map((a) => HUB_ACTION_LABEL[a]).join(', ')} />}
            {Object.entries(c.secrets).filter(([, v]) => v).map(([k, v]) => <Row key={k} k={fields.find((f) => f.key === k)?.label ?? k} v={<span className="font-mono">{v}</span>} />)}
          </CardBody>
        </Card>
        {!gone && usable && <Sharing c={c} workspaces={workspaces} pending={pending} onSave={(s) => run(() => hubShareAction(c.id, s))} />}
        {!gone && c.inboundUrl && (
          <Card data-testid="hub-inbound">
            <CardHeader title={c.provider === 'sampconnect' ? 'SampConnect calls SampCrew at' : 'Your private address'} description="The other system sends Authorization: Bearer <key>. Every call is checked and logged." />
            <CardBody className="grid gap-3">
              <Input aria-label="Address" readOnly value={c.inboundUrl} className="font-mono text-xs" />
              {c.extra.sampcrewKeyHint && <p className="text-xs text-fg-muted">Key ends {c.extra.sampcrewKeyHint}</p>}
              <Button size="sm" variant="secondary" loading={pending} onClick={() => { if (confirm('Make a new key? The old key stops working at once.')) run(() => hubRotateAction(c.id), (d) => d && setKey(d.inboundKey)); }}>Make a new key</Button>
              {c.provider === 'sampconnect' && <p className="text-xs text-fg-subtle">In SampConnect: Integrations &gt; Sampledge modules &gt; SampCrew. Paste this address as the API base URL and the key as the API key, then set the mode to Live.</p>}
            </CardBody>
          </Card>
        )}
        {!gone && (
          <Card>
            <CardHeader title="Disconnect" description="Deletes the stored details at once. The history stays and you can reconnect later." />
            <CardBody>
              <Button variant="danger" size="sm" data-testid="hub-disconnect" loading={pending} onClick={() => { if (confirm(`Disconnect "${c.name}"? Its stored details are deleted.`)) run(() => hubDisconnectAction(c.id)); }}>Disconnect</Button>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-3"><span className="text-fg-muted">{k}</span><span className="text-right">{v}</span></div>;

function EditDetails({ c, item, pending, onSave }: { c: HubConnectionView; item: HubCatalogueItem; pending: boolean; onSave: (b: { name?: string; values?: Record<string, string | null> }) => void }) {
  const [name, setName] = useState(c.name);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(c.settings).map(([k, v]) => [k, String(v ?? '')])));
  const [checked, setChecked] = useState<HubTestResult | null>(null);
  const [testing, start] = useTransition();
  const withMfa = useMfaRetry();
  const changed = item.fields.some((f) => (values[f.key] ?? '') !== (f.kind === 'secret' ? '' : String(c.settings[f.key] ?? '')));
  return (
    <Card>
      <CardHeader title="Details" description="Secrets show their last characters only. New details are tested before they are saved; a secret left empty keeps the saved one." />
      <CardBody className="grid gap-4">
        <Field label="Name in SampCrew" help={false}>{(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
        <FieldsForm fields={item.fields} values={values} hints={c.secrets} onChange={(k, v) => { setValues((x) => ({ ...x, [k]: v })); setChecked(null); }} idPrefix="edit" />
        <div className="flex flex-wrap items-center gap-2">
          <Button data-testid="hub-edit-save" loading={pending} disabled={name.trim().length < 3 || (!changed && name === c.name)} onClick={() => onSave({ ...(name !== c.name ? { name: name.trim() } : {}), ...(changed ? { values } : {}) })}>Test and save</Button>
          <Button variant="ghost" loading={testing} disabled={!changed} onClick={() => start(async () => { const r = await withMfa(() => hubTestAction({ provider: c.provider, connectionId: c.id, values })); setChecked(r.ok ? r.data! : { ok: false, message: r.message, status: null, durationMs: 0 }); })}>Test without saving</Button>
          {checked && <span className={cn('text-sm', checked.ok ? 'text-success' : 'text-danger')}>{checked.message}</span>}
        </div>
      </CardBody>
    </Card>
  );
}

function Reconnect({ c, item, pending, onSave }: { c: HubConnectionView; item: HubCatalogueItem | null; pending: boolean; onSave: (v: Record<string, string>) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(c.settings).map(([k, v]) => [k, String(v ?? '')])));
  if (!item) return <Alert tone="warning">This integration is no longer offered to your company, so it cannot be reconnected.</Alert>;
  return (
    <Card>
      <CardHeader title="Reconnect" description="This connection's details were deleted when it was disconnected. Enter them again; they are tested before anything is saved." />
      <CardBody className="grid gap-4">
        {item.fields.length ? <FieldsForm fields={item.fields} values={values} onChange={(k, v) => setValues((x) => ({ ...x, [k]: v }))} idPrefix="re" /> : <p className="text-sm text-fg-muted">SampCrew makes a new address key when you reconnect.</p>}
        <div><Button data-testid="hub-reconnect" loading={pending} onClick={() => onSave(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')))}>Test and reconnect</Button></div>
      </CardBody>
    </Card>
  );
}

function Sharing({ c, workspaces, pending, onSave }: { c: HubConnectionView; workspaces: { id: string; name: string }[]; pending: boolean; onSave: (s: HubShare) => void }) {
  const [share, setShare] = useState<HubShare>(c.share);
  const dirty = JSON.stringify(share) !== JSON.stringify(c.share);
  return (
    <Card data-testid="hub-sharing">
      <CardHeader title="Who may use it" description={`Now: ${shareSummary(c.share, workspaces)}. They use it through SampCrew and never see its details.`} />
      <CardBody className="grid gap-4">
        <ShareEditor share={share} onChange={setShare} workspaces={workspaces} canCall={c.actions.includes('call')} />
        <div><Button size="sm" data-testid="hub-share-save" loading={pending} disabled={!dirty} onClick={() => onSave(share)}>Save sharing</Button></div>
      </CardBody>
    </Card>
  );
}

/** Send a message or make an API call right here, the way shared users do (also a quick check after setup). */
export function TryIt({ id, actions, name, toLabel }: { id: string; actions: string[]; name: string; toLabel: string | null }) {
  const withMfa = useMfaRetry();
  const [pending, start] = useTransition();
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [method, setMethod] = useState('GET');
  const [path, setPath] = useState('/');
  const [body, setBody] = useState('');
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const canMessage = actions.includes('message');
  const canCall = actions.includes('call');
  const send = () => start(async () => {
    const r = await withMfa(() => hubMessageAction(id, { text, ...(to ? { to } : {}) }));
    setOut(r.ok ? { ok: true, text: `Sent in ${r.data?.durationMs ?? 0} ms.` } : { ok: false, text: r.message });
    if (r.ok) setText('');
  });
  const call = () => start(async () => {
    let parsed: unknown;
    if (body.trim()) { try { parsed = JSON.parse(body); } catch { return setOut({ ok: false, text: 'The body is not valid JSON.' }); } }
    const r = await withMfa(() => hubCallAction(id, { method, path, ...(parsed !== undefined ? { body: parsed } : {}) }));
    setOut(r.ok ? { ok: r.data!.ok, text: `HTTP ${r.data!.status} in ${r.data!.durationMs} ms\n${typeof r.data!.body === 'string' ? r.data!.body : JSON.stringify(r.data!.body, null, 2)}`.slice(0, 6000) } : { ok: false, text: r.message });
  });
  return (
    <Card data-testid="hub-try">
      <CardHeader title={canMessage ? 'Send a message' : 'Call the API'} description={canMessage ? `Through ${name}, as SampCrew.` : 'The key is added on the server; the answer comes back with secrets hidden. Every call is logged and counted.'} />
      <CardBody className="grid gap-3">
        {canMessage && (
          <>
            {toLabel && <Field label={toLabel} hint="Phone number with country code, e.g. +91 98200 33344" help={false}>{(p) => <Input {...p} value={to} onChange={(e) => setTo(e.target.value)} />}</Field>}
            <Field label="Message" help={false}>{(p) => <Textarea {...p} data-testid="hub-try-text" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
            <div><Button size="sm" data-testid="hub-try-send" loading={pending} disabled={!text.trim()} onClick={send}>Send</Button></div>
          </>
        )}
        {canCall && (
          <>
            <div className="flex gap-2">
              <Select aria-label="Method" className="w-28" value={method} onChange={(e) => setMethod(e.target.value)}>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <option key={m}>{m}</option>)}</Select>
              <Input aria-label="Path" data-testid="hub-try-path" className="font-mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/v1/contacts?limit=5" />
              <Button size="sm" data-testid="hub-try-call" loading={pending} disabled={!path.startsWith('/')} onClick={call}>Send</Button>
            </div>
            {method !== 'GET' && <Textarea aria-label="JSON body" rows={3} className="font-mono text-xs" value={body} onChange={(e) => setBody(e.target.value)} placeholder='{"name":"…"}' />}
          </>
        )}
        {out && <pre data-testid="hub-try-out" className={cn('max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-bg-subtle p-3 font-mono text-xs', out.ok ? 'text-fg' : 'text-danger')}>{out.text}</pre>}
      </CardBody>
    </Card>
  );
}
