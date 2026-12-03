'use client';
import type { CommImapView, CommScope, CommSmtpView, MailProviderKey } from '@crew/contracts';
import { MAIL_PROVIDER_KEYS, MAIL_PROVIDERS } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, Switch } from '@crew/ui';
import { Inbox, KeyRound, Pause, Play, Plus, RefreshCw, Send, Server, Star, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import {
  deleteImapAction, deleteSmtpAction, imapStatusAction, saveImapAction, saveSmtpAction, smtpDefaultAction, smtpStatusAction, syncImapAction, testImapAction, testSmtpAction,
} from './actions';
import { CheckLine, HealthBadge, Problems, ago } from './ui';

type Note = { tone: 'success' | 'danger' | 'info'; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return <p role="status" data-testid="comm-note" data-tone={note.tone} className={note.tone === 'danger' ? 'text-sm text-danger' : note.tone === 'success' ? 'text-sm text-success' : 'text-sm text-fg-muted'}>{note.text}</p>;
}

function ProviderSelect({ value, onChange }: { value: string; onChange: (v: MailProviderKey) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as MailProviderKey)} aria-label="Provider">
      {MAIL_PROVIDER_KEYS.map((k) => <option key={k} value={k}>{MAIL_PROVIDERS[k].name}</option>)}
    </Select>
  );
}

function OwnerSelect({ scope, value, onChange }: { scope: CommScope; value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Managed by">
      {scope.ownerChoices.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </Select>
  );
}

/** Shared row actions: test, switch on/off, delete. */
function useRowActions() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [note, setNote] = useState<Note>(null);
  const retryDelete = useDeleteRetry();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; data?: unknown }>, okText?: (d: unknown) => string) => start(async () => {
    setNote(null);
    const r = await fn();
    if (!r.ok) setNote({ tone: 'danger', text: r.message ?? 'That did not work.' });
    else setNote({ tone: 'success', text: okText ? okText(r.data) : r.message ?? 'Done.' });
    router.refresh();
  });
  return { busy, note, run, retryDelete, setNote };
}

// SMTP -------------------------------------------------------------------------------------------------------------

const emptySmtp = (scope: CommScope) => ({ name: '', email: '', displayName: '', provider: 'custom' as MailProviderKey, host: '', port: '587', security: 'starttls', username: '', password: '', replyTo: '', ownerGroup: scope.ownerChoices[0]?.id ?? 'super', isDefault: false });

function SmtpForm({ scope, row, onClose }: { scope: CommScope; row: CommSmtpView | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState(() => (row ? { name: row.name, email: row.email, displayName: row.displayName, provider: row.provider, host: row.host, port: String(row.port), security: row.security as string, username: row.username, password: '', replyTo: row.replyTo, ownerGroup: row.ownerGroup, isDefault: row.isDefault } : emptySmtp(scope)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const pickProvider = (p: MailProviderKey) => {
    const s = MAIL_PROVIDERS[p].server;
    setF((x) => ({ ...x, provider: p, ...(s && !row ? { host: s.host, port: String(s.port), security: s.security } : {}) }));
  };
  const save = () => start(async () => {
    setErrors({});
    setMsg(null);
    const input: Record<string, unknown> = {
      name: f.name, email: f.email, displayName: f.displayName, provider: f.provider, host: f.host.trim(), port: Number(f.port) || 587, security: f.security,
      username: f.username, replyTo: f.replyTo, ownerGroup: f.ownerGroup, ...(f.password ? { password: f.password } : {}), ...(scope.level === 'super' ? { isDefault: f.isDefault } : {}),
    };
    const r = await saveSmtpAction(row?.id ?? null, input);
    if (!r.ok) {
      setErrors(r.fieldErrors ?? {});
      setMsg(r.message);
      return;
    }
    router.refresh();
    onClose();
  });
  return (
    <div className="space-y-3" data-testid="smtp-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Connection name" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="HR team mail" data-testid="smtp-name" />}</Field>
        <Field label="Provider">{() => (<><ProviderSelect value={f.provider} onChange={pickProvider} /></>)}</Field>
        <Field label="Sender email" error={errors.email}>{(p) => <Input {...p} type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} data-testid="smtp-email" />}</Field>
        <Field label="Display name">{(p) => <Input {...p} value={f.displayName} onChange={(e) => set('displayName')(e.target.value)} placeholder="Acme HR" />}</Field>
        <Field label="SMTP host" error={errors.host}>{(p) => <Input {...p} value={f.host} onChange={(e) => set('host')(e.target.value)} placeholder="smtp.office365.com" data-testid="smtp-host" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Port" error={errors.port}>{(p) => <Input {...p} inputMode="numeric" value={f.port} onChange={(e) => set('port')(e.target.value)} data-testid="smtp-port" />}</Field>
          <Field label="Security">
            {(p) => (
<Select {...p} value={f.security} onChange={(e) => set('security')(e.target.value)} data-testid="smtp-security">
              <option value="starttls">STARTTLS</option><option value="tls">SSL/TLS</option><option value="none">None (test servers)</option>
            </Select>
)}
          </Field>
        </div>
        {row?.authMethod !== 'oauth2' && (
          <>
            <Field label="User name" hint="Usually the email address. Leave empty for a server that needs no sign-in.">{(p) => <Input {...p} value={f.username} onChange={(e) => set('username')(e.target.value)} autoComplete="off" data-testid="smtp-username" />}</Field>
            <Field label="Password or app password" error={errors.password} hint={row?.passwordHint ? `Saved (${row.passwordHint}). Leave empty to keep it.` : 'Stored encrypted; never shown again.'}>
              {(p) => <Input {...p} type="password" value={f.password} onChange={(e) => set('password')(e.target.value)} autoComplete="new-password" data-testid="smtp-password" />}
            </Field>
          </>
        )}
        <Field label="Reply-to address" error={errors.replyTo}>{(p) => <Input {...p} type="email" value={f.replyTo} onChange={(e) => set('replyTo')(e.target.value)} />}</Field>
        <Field label="Managed by">{() => (<><OwnerSelect scope={scope} value={f.ownerGroup} onChange={set('ownerGroup')} /></>)}</Field>
      </div>
      {scope.level === 'super' && <Switch checked={f.isDefault} onChange={set('isDefault')} label="Company default sending account" />}
      {msg && <Alert tone="danger">{msg}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={busy} data-testid="smtp-save">{row ? 'Save and test' : 'Add and test'}</Button>
      </div>
    </div>
  );
}

function SmtpRow({ r, scope, onEdit }: { r: CommSmtpView; scope: CommScope; onEdit: () => void }) {
  const { busy, note, run, retryDelete, setNote } = useRowActions();
  const [sendTo, setSendTo] = useState('');
  return (
    <li className="space-y-2 py-4" data-testid="smtp-row" data-email={r.email}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{r.name}</span>
            <HealthBadge status={r.status} health={r.health} testId="smtp-health" />
            {r.isDefault && <Badge tone="accent"><Star className="size-3.5" aria-hidden /> Default</Badge>}
            {r.authMethod === 'oauth2' && <Badge tone="info"><KeyRound className="size-3.5" aria-hidden /> Signed in with {r.provider === 'google' ? 'Google' : 'Microsoft'}</Badge>}
          </div>
          <p className="text-sm text-fg-muted">{r.displayName ? `${r.displayName} <${r.email}>` : r.email} · {r.providerName} · {r.host}:{r.port} {r.security.toUpperCase()}</p>
          <p className="text-xs text-fg-subtle">
            Managed by {r.ownerGroupName} · used by {r.workspaces.length ? r.workspaces.join(', ') : 'no workspace yet'} · {r.hrCount + r.employeeCount} people · <CheckLine check={r.lastCheck} /> · last sent {ago(r.lastSentAt)} · {r.sentToday} today
            {r.passwordHint ? ` · password ${r.passwordHint}` : ''}
          </p>
        </div>
        {r.canEdit && (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" loading={busy} onClick={() => run(() => testSmtpAction(r.id), (d) => (d as { message: string }).message)} data-testid="smtp-test"><RefreshCw className="size-3.5" aria-hidden /> Test</Button>
            <Button size="sm" variant="secondary" onClick={onEdit} data-testid="smtp-edit">Edit</Button>
            {r.status === 'active'
              ? <Button size="sm" variant="ghost" onClick={() => run(() => smtpStatusAction(r.id, 'disabled'))} data-testid="smtp-deactivate"><Pause className="size-3.5" aria-hidden /> Deactivate</Button>
              : <Button size="sm" variant="ghost" onClick={() => run(() => smtpStatusAction(r.id, 'active'))} data-testid="smtp-activate"><Play className="size-3.5" aria-hidden /> Activate</Button>}
            {scope.level === 'super' && !r.isDefault && r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => run(() => smtpDefaultAction(r.id))} data-testid="smtp-default"><Star className="size-3.5" aria-hidden /> Make default</Button>}
            <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => run(() => retryDelete(() => deleteSmtpAction(r.id), r.name))}><Trash2 className="size-3.5" aria-hidden /></Button>
          </div>
        )}
      </div>
      <Problems problems={r.problems} />
      {r.canEdit && r.status === 'active' && (
        <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (sendTo) run(() => testSmtpAction(r.id, sendTo), (d) => (d as { message: string }).message); else setNote({ tone: 'info', text: 'Type an address to send the test email to.' }); }}>
          <Input type="email" placeholder="Send a test email to…" value={sendTo} onChange={(e) => setSendTo(e.target.value)} aria-label="Send a test email to" />
          <Button size="sm" type="submit" variant="secondary" loading={busy}><Send className="size-3.5" aria-hidden /> Send test</Button>
        </form>
      )}
      <NoteLine note={note} />
    </li>
  );
}

export function SmtpTab({ rows, scope }: { rows: CommSmtpView[]; scope: CommScope }) {
  const [editing, setEditing] = useState<CommSmtpView | 'new' | null>(null);
  return (
    <Card>
      <CardHeader
        title="SMTP connections"
        description="Outgoing mail servers. Each one signs in with its own password, app password or Google / Microsoft sign-in, stored encrypted."
        action={<Button size="sm" onClick={() => setEditing('new')} data-testid="smtp-add"><Plus className="size-4" aria-hidden /> Add SMTP</Button>}
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState icon={<Server className="size-6" aria-hidden />} title="No SMTP connections yet" description="Connect an email account with the wizard, or add a server here." />
        ) : (
          <ul className="divide-y divide-border">{rows.map((r) => <SmtpRow key={r.id} r={r} scope={scope} onEdit={() => setEditing(r)} />)}</ul>
        )}
      </CardBody>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add SMTP connection' : 'Edit SMTP connection'} size="lg">
        {editing !== null && <SmtpForm scope={scope} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      </Dialog>
    </Card>
  );
}

// IMAP -------------------------------------------------------------------------------------------------------------

function ImapForm({ scope, row, onClose }: { scope: CommScope; row: CommImapView | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState(() => (row
    ? { name: row.name, email: row.email, provider: row.provider, host: row.host, port: String(row.port), security: row.security as string, username: row.username, password: '', ownerGroup: row.ownerGroup, syncFrequencyMin: String(row.syncFrequencyMin), syncSent: row.syncSent }
    : { name: '', email: '', provider: 'custom' as MailProviderKey, host: '', port: '993', security: 'tls', username: '', password: '', ownerGroup: scope.ownerChoices[0]?.id ?? 'super', syncFrequencyMin: '15', syncSent: true }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const save = () => start(async () => {
    setErrors({});
    setMsg(null);
    const r = await saveImapAction(row?.id ?? null, {
      name: f.name, email: f.email, provider: f.provider, host: f.host.trim(), port: Number(f.port) || 993, security: f.security, username: f.username,
      ownerGroup: f.ownerGroup, syncFrequencyMin: Number(f.syncFrequencyMin) || 15, syncSent: f.syncSent, ...(f.password ? { password: f.password } : {}),
    });
    if (!r.ok) {
      setErrors(r.fieldErrors ?? {});
      setMsg(r.message);
      return;
    }
    router.refresh();
    onClose();
  });
  return (
    <div className="space-y-3" data-testid="imap-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Connection name" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="Support inbox" />}</Field>
        <Field label="Provider">{() => (<><ProviderSelect value={f.provider} onChange={(p) => setF((x) => ({ ...x, provider: p }))} /></>)}</Field>
        <Field label="Email address" error={errors.email}>{(p) => <Input {...p} type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} />}</Field>
        <Field label="IMAP host" error={errors.host}>{(p) => <Input {...p} value={f.host} onChange={(e) => set('host')(e.target.value)} placeholder="outlook.office365.com" />}</Field>
        <Field label="Port">{(p) => <Input {...p} inputMode="numeric" value={f.port} onChange={(e) => set('port')(e.target.value)} />}</Field>
        <Field label="Security">
          {(p) => <Select {...p} value={f.security} onChange={(e) => set('security')(e.target.value)}><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option><option value="none">None (test servers)</option></Select>}
        </Field>
        {row?.authMethod !== 'oauth2' && (
          <>
            <Field label="User name" hint="Usually the email address.">{(p) => <Input {...p} value={f.username} onChange={(e) => set('username')(e.target.value)} autoComplete="off" />}</Field>
            <Field label="Password or app password" error={errors.password} hint={row?.passwordHint ? `Saved (${row.passwordHint}). Leave empty to keep it.` : 'Stored encrypted; never shown again.'}>
              {(p) => <Input {...p} type="password" value={f.password} onChange={(e) => set('password')(e.target.value)} autoComplete="new-password" />}
            </Field>
          </>
        )}
        <Field label="Sync every (minutes)">{(p) => <Input {...p} inputMode="numeric" value={f.syncFrequencyMin} onChange={(e) => set('syncFrequencyMin')(e.target.value)} />}</Field>
        <Field label="Managed by">{() => (<><OwnerSelect scope={scope} value={f.ownerGroup} onChange={set('ownerGroup')} /></>)}</Field>
      </div>
      <Switch checked={f.syncSent} onChange={set('syncSent')} label="Also sync the Sent folder" />
      {msg && <Alert tone="danger">{msg}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={busy}>{row ? 'Save and test' : 'Add and test'}</Button>
      </div>
    </div>
  );
}

function ImapRow({ r, onEdit }: { r: CommImapView; onEdit: () => void }) {
  const { busy, note, run, retryDelete } = useRowActions();
  return (
    <li className="space-y-2 py-4" data-testid="imap-row" data-email={r.email}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{r.name}</span>
            <HealthBadge status={r.status} health={r.health} testId="imap-health" />
            {r.syncStatus === 'syncing' && <Badge tone="info">Syncing…</Badge>}
            {r.authMethod === 'oauth2' && <Badge tone="info"><KeyRound className="size-3.5" aria-hidden /> OAuth</Badge>}
          </div>
          <p className="text-sm text-fg-muted">{r.email} · {r.providerName} · {r.host}:{r.port} {r.security.toUpperCase()} · every {r.syncFrequencyMin} min{r.syncSent ? ', Inbox and Sent' : ', Inbox'}</p>
          <p className="text-xs text-fg-subtle">
            Managed by {r.ownerGroupName} · {r.messageCount} emails copied · last sync {ago(r.lastSyncAt)} · next {ago(r.nextSyncAt)} · last email {ago(r.lastReceivedAt)}
            {r.quota ? ` · mailbox ${r.quota.percent ?? '?'}% full` : ''} · <CheckLine check={r.lastCheck} />
          </p>
          {r.folders.length > 0 && <p className="text-xs text-fg-subtle">Folders: {r.folders.slice(0, 8).map((f) => `${f.path} (${f.messages})`).join(', ')}{r.folders.length > 8 ? '…' : ''}</p>}
        </div>
        {r.canEdit && (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" loading={busy} onClick={() => run(() => syncImapAction(r.id), (d) => (d as { message: string }).message)} data-testid="imap-sync"><Inbox className="size-3.5" aria-hidden /> Sync now</Button>
            <Button size="sm" variant="secondary" onClick={() => run(() => testImapAction(r.id), (d) => (d as { message: string }).message)} data-testid="imap-test"><RefreshCw className="size-3.5" aria-hidden /> Test</Button>
            <Button size="sm" variant="secondary" onClick={onEdit}>Edit</Button>
            {r.status === 'active'
              ? <Button size="sm" variant="ghost" onClick={() => run(() => imapStatusAction(r.id, 'disabled'))}><Pause className="size-3.5" aria-hidden /> Deactivate</Button>
              : <Button size="sm" variant="ghost" onClick={() => run(() => imapStatusAction(r.id, 'active'))}><Play className="size-3.5" aria-hidden /> Activate</Button>}
            <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => run(() => retryDelete(() => deleteImapAction(r.id), r.name))}><Trash2 className="size-3.5" aria-hidden /></Button>
          </div>
        )}
      </div>
      <Problems problems={r.problems} />
      <NoteLine note={note} />
    </li>
  );
}

export function ImapTab({ rows, scope }: { rows: CommImapView[]; scope: CommScope }) {
  const [editing, setEditing] = useState<CommImapView | 'new' | null>(null);
  return (
    <Card>
      <CardHeader
        title="IMAP connections"
        description="Incoming mail servers. SampCrew copies the Inbox and Sent folders on a schedule (or when you press Sync now), with read and unread status, and keeps the conversations together."
        action={<Button size="sm" onClick={() => setEditing('new')} data-testid="imap-add"><Plus className="size-4" aria-hidden /> Add IMAP</Button>}
      />
      <CardBody>
        <p className="mb-3 text-xs text-fg-muted">Not available: live push (IMAP IDLE). New emails arrive with the next scheduled sync (5 minutes at the shortest) or Sync now.</p>
        {rows.length === 0 ? (
          <EmptyState icon={<Inbox className="size-6" aria-hidden />} title="No IMAP connections yet" description="Add one to read an account's emails in SampCrew." />
        ) : (
          <ul className="divide-y divide-border">{rows.map((r) => <ImapRow key={r.id} r={r} onEdit={() => setEditing(r)} />)}</ul>
        )}
      </CardBody>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add IMAP connection' : 'Edit IMAP connection'} size="lg">
        {editing !== null && <ImapForm scope={scope} row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      </Dialog>
    </Card>
  );
}
