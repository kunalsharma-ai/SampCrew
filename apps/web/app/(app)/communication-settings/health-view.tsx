'use client';
import type { CommActivityRow, CommHealthRow, CommOAuthAppView, CommOAuthProvider } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, Select } from '@crew/ui';
import { Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import { removeOAuthAppAction, saveOAuthAppAction, syncImapAction, testImapAction, testSmtpAction } from './actions';
import { CheckLine, HealthBadge, Problems, ago } from './ui';

export function HealthTab({ rows }: { rows: CommHealthRow[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [filter, setFilter] = useState<'all' | 'failed'>('all');
  const shown = rows.filter((r) => filter === 'all' || r.health === 'failed' || r.problems.length);
  const retest = (r: CommHealthRow) => start(async () => {
    const res = r.kind === 'smtp' ? await testSmtpAction(r.id) : await testImapAction(r.id);
    setNotes((n) => ({ ...n, [r.id]: res.ok ? { ok: Boolean(res.data?.ok), text: res.data?.message ?? 'Tested.' } : { ok: false, text: res.message } }));
    router.refresh();
  });
  const testAll = () => start(async () => {
    for (const r of rows.filter((x) => x.canEdit && x.status === 'active')) {
      const res = r.kind === 'smtp' ? await testSmtpAction(r.id) : await testImapAction(r.id);
      setNotes((n) => ({ ...n, [r.id]: res.ok ? { ok: Boolean(res.data?.ok), text: res.data?.message ?? 'Tested.' } : { ok: false, text: res.message } }));
    }
    router.refresh();
  });
  return (
    <Card>
      <CardHeader
        title="Connection health"
        description="Every connection’s last test, last send and last sync, with what is wrong in plain words: wrong password, expired sign-in, server not answering, the provider limiting the account, or a full mailbox."
        action={<Button size="sm" variant="secondary" loading={busy} onClick={testAll} data-testid="health-test-all"><RefreshCw className="size-3.5" aria-hidden /> Test all</Button>}
      />
      <CardBody>
        <div className="mb-3 flex gap-2">
          <Select className="w-48" value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'failed')} aria-label="Show">
            <option value="all">All connections</option><option value="failed">Only problems</option>
          </Select>
        </div>
        {shown.length === 0 ? <p className="text-sm text-success">Every connection is working.</p> : (
          <ul className="divide-y divide-border">
            {shown.map((r) => (
              <li key={`${r.kind}-${r.id}`} className="space-y-1.5 py-3" data-testid="health-row" data-kind={r.kind} data-email={r.email}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="neutral">{r.kind.toUpperCase()}</Badge>
                    <span className="font-medium">{r.name}</span>
                    <span className="text-sm text-fg-muted">{r.email}</span>
                    <HealthBadge status={r.status} health={r.health} />
                    {r.authMethod === 'oauth2' && <Badge tone="info">OAuth</Badge>}
                  </div>
                  {r.canEdit && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => retest(r)}>Test</Button>
                      {r.kind === 'imap' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => start(async () => { const x = await syncImapAction(r.id); setNotes((n) => ({ ...n, [r.id]: x.ok ? { ok: Boolean(x.data?.ok), text: x.data?.message ?? '' } : { ok: false, text: x.message } })); router.refresh(); })}>Sync now</Button>}
                    </div>
                  )}
                </div>
                <p className="text-xs text-fg-subtle">
                  <CheckLine check={r.lastCheck} /> · last success {ago(r.lastSuccessAt)}{r.kind === 'smtp' ? ` · last sent ${ago(r.lastSentAt)}` : ` · last sync ${ago(r.lastSyncAt)} · last email ${ago(r.lastReceivedAt)}`}
                  {r.quota ? ` · mailbox ${r.quota.percent ?? '?'}% full (${Math.round(r.quota.usedKb / 1024)} MB${r.quota.limitKb ? ` of ${Math.round(r.quota.limitKb / 1024)} MB` : ''})` : ''}
                </p>
                <Problems problems={r.problems} />
                {r.lastCheck && !r.lastCheck.ok && r.lastCheck.raw && <details className="text-xs text-fg-muted"><summary className="cursor-pointer">The server&rsquo;s own answer</summary><code className="mt-1 block whitespace-pre-wrap break-all rounded bg-bg-subtle p-2">{r.lastCheck.raw}</code></details>}
                {notes[r.id] && <p role="status" className={notes[r.id]!.ok ? 'text-xs text-success' : 'text-xs text-danger'}>{notes[r.id]!.text}</p>}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

const KIND_LABEL: Record<CommActivityRow['kind'], string> = { smtp: 'Sending', imap: 'Receiving', access: 'Access', config: 'Settings', mail: 'Mailbox' };

export function ActivityTab({ data }: { data: { rows: CommActivityRow[]; queue: { id: string; to: string; subject: string; status: string; at: string; via: string | null; from: string | null; error: string | null }[] } }) {
  const [kind, setKind] = useState('all');
  const [outcome, setOutcome] = useState('all');
  const [q, setQ] = useState('');
  const rows = useMemo(() => data.rows.filter((r) => (kind === 'all' || r.kind === kind) && (outcome === 'all' || r.outcome === outcome) && (!q || `${r.summary} ${r.accountEmail ?? ''} ${r.actor ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [data.rows, kind, outcome, q]);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Activity log" description="Connections added and changed, tests, sends, syncs, failures, sign-in problems, access given and taken away, and mailboxes opened. Never passwords or email contents." />
        <CardBody>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the activity log" />
            <Select className="w-40" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
              <option value="all">Everything</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
            <Select className="w-36" value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome">
              <option value="all">Any outcome</option><option value="ok">Worked</option><option value="failed">Failed</option>
            </Select>
          </div>
          {rows.length === 0 ? <p className="text-sm text-fg-muted">Nothing here yet.</p> : (
            <ul className="divide-y divide-border text-sm" data-testid="activity-list">
              {rows.map((r) => (
                <li key={r.id} className="flex gap-3 py-2" data-testid="activity-row" data-event={r.event}>
                  <span className="w-20 shrink-0 text-xs text-fg-subtle" title={new Date(r.at).toLocaleString()}>{ago(r.at)}</span>
                  <span className="min-w-0 flex-1">
                    <Badge tone={r.outcome === 'failed' ? 'danger' : r.outcome === 'ok' ? 'success' : 'neutral'}>{KIND_LABEL[r.kind]}</Badge>{' '}
                    <span className={r.outcome === 'failed' ? 'text-danger' : undefined}>{r.summary}</span>
                    <span className="block text-xs text-fg-muted">{[r.accountEmail, r.connectionName, r.actor ? `by ${r.actor}` : null].filter(Boolean).join(' · ')}</span>
                    {r.detail && <span className="block break-all text-xs text-fg-subtle">{r.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      {data.queue.length > 0 && (
        <Card>
          <CardHeader title="Outgoing email queue" description="SampCrew’s latest emails of this company and how each one went out." />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {data.queue.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0"><span className="font-medium">{m.subject}</span> <span className="text-fg-muted">to {m.to}</span>{m.error && <span className="block text-xs text-danger">{m.error}</span>}</span>
                  <span className="text-xs text-fg-muted">{m.from ? `from ${m.from} · ` : ''}{ago(m.at)} <Badge tone={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : 'neutral'}>{m.status}</Badge></span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function OAuthAppCard({ app }: { app: CommOAuthAppView }) {
  const router = useRouter();
  const retryDelete = useDeleteRetry();
  const [clientId, setClientId] = useState(app.clientId ?? '');
  const [secret, setSecret] = useState('');
  const [directory, setDirectory] = useState(app.directory ?? 'organizations');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveOAuthAppAction({ provider: app.provider, clientId, ...(secret ? { clientSecret: secret } : {}), ...(app.provider === 'microsoft' ? { directory } : {}) });
    setMsg(r.ok ? { ok: true, text: r.message ?? 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) setSecret('');
    router.refresh();
  });
  const where: Record<CommOAuthProvider, string> = {
    google: 'Google Cloud console > APIs & Services > Credentials > OAuth client ID (Web application). Add the redirect address below, and the Gmail API scope https://mail.google.com/.',
    microsoft: 'Microsoft Entra admin center > App registrations > New registration (Web). Add the redirect address below and the delegated permissions SMTP.Send, IMAP.AccessAsUser.All and offline_access.',
  };
  return (
    <Card data-testid="oauth-app" data-provider={app.provider}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3">
        <span className="inline-flex items-center gap-2 font-medium"><KeyRound className="size-4" aria-hidden /> {app.label}</span>
        <Badge tone={app.configured ? 'success' : 'neutral'}>{app.configured ? 'Set up' : 'Not set up'}</Badge>
      </div>
      <CardBody className="space-y-3">
        <p className="text-xs text-fg-muted">{where[app.provider]}</p>
        <div className="flex items-center gap-2 rounded-lg bg-bg-subtle px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 break-all"><span className="text-fg-muted">Redirect address:</span> {app.redirectUri}</span>
          <button type="button" className="text-fg-muted hover:text-fg" aria-label="Copy the redirect address" onClick={() => void navigator.clipboard?.writeText(app.redirectUri)}><Copy className="size-3.5" aria-hidden /></button>
        </div>
        <Field label="Client ID">{(p) => <Input {...p} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" data-testid="oauth-client-id" />}</Field>
        <Field label="Client secret" hint={app.secretHint ? `Saved (${app.secretHint}). Leave empty to keep it.` : 'Stored encrypted; never shown again.'}>
          {(p) => <Input {...p} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" data-testid="oauth-client-secret" />}
        </Field>
        {app.provider === 'microsoft' && <Field label="Directory (tenant) ID" hint="Your tenant ID, or organizations for any work account.">{(p) => <Input {...p} value={directory} onChange={(e) => setDirectory(e.target.value)} />}</Field>}
        {msg && <Alert tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Alert>}
        <div className="flex gap-2">
          <Button size="sm" loading={busy} disabled={!clientId} onClick={save} data-testid="oauth-save">Save keys</Button>
          {app.configured && <Button size="sm" variant="ghost" onClick={() => start(async () => { const r = await retryDelete(() => removeOAuthAppAction(app.provider), `${app.label} sign-in keys`); setMsg(r.ok ? { ok: true, text: 'Removed.' } : { ok: false, text: r.message }); router.refresh(); })}><Trash2 className="size-3.5" aria-hidden /> Remove</Button>}
        </div>
      </CardBody>
    </Card>
  );
}

export function OAuthAppsTab({ apps }: { apps: CommOAuthAppView[] }) {
  return (
    <div className="space-y-4">
      <Alert tone="info" title="Sign in with Google or Microsoft instead of passwords">
        Enter your company&rsquo;s own OAuth app once. The wizard then offers Sign in with Google / Microsoft: no password is stored, only an encrypted sign-in token that the provider can withdraw. Zoho, Yahoo, GoDaddy, Hostinger and other servers use a password or app password.
      </Alert>
      <div className="grid gap-4 lg:grid-cols-2">{apps.map((a) => <OAuthAppCard key={a.provider} app={a} />)}</div>
    </div>
  );
}
