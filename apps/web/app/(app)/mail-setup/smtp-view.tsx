'use client';
import { EMAIL_CATEGORY_INFO, effectiveSmtpSecurity, MAIL_PRESETS, MAIL_PROVIDER_KEYS, MAIL_PROVIDERS, type CommSmtpView, type MailProviderKey } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, Switch } from '@crew/ui';
import { KeyRound, Pause, Play, Plus, RefreshCw, Send, Server, Star, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import { deleteSmtpAction, discoverAction, saveSmtpAction, smtpDefaultAction, smtpStatusAction, testSmtpAction } from './actions';
import { CheckLine, HealthBadge, Problems, ago } from './ui';

type Note = { tone: 'success' | 'danger' | 'info'; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return <p role="status" data-testid="comm-note" data-tone={note.tone} className={note.tone === 'danger' ? 'text-sm text-danger' : note.tone === 'success' ? 'text-sm text-success' : 'text-sm text-fg-muted'}>{note.text}</p>;
}

function ProviderSelect({ value, onChange }: { value: string; onChange: (v: MailProviderKey) => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as MailProviderKey)} aria-label="Provider" data-testid="smtp-provider">
      {MAIL_PROVIDER_KEYS.map((k) => <option key={k} value={k}>{MAIL_PROVIDERS[k].name}</option>)}
    </Select>
  );
}

/** Integrations hub presets (?preset=office365) to the provider of the form. */
const PRESET_PROVIDER: Record<string, MailProviderKey> = { office365: 'microsoft365', outlook: 'microsoft365', gmail: 'google', google_workspace: 'google', zoho: 'zoho' };

type FormState = { name: string; email: string; displayName: string; provider: MailProviderKey; host: string; port: string; security: string; username: string; password: string; replyTo: string; isDefault: boolean };

function initialForm(row: CommSmtpView | null, preset: string | null, first: boolean): FormState {
  if (row) return { name: row.name, email: row.email, displayName: row.displayName, provider: row.provider, host: row.host, port: String(row.port), security: row.security, username: row.username, password: '', replyTo: row.replyTo, isDefault: row.isDefault };
  const p = preset ? MAIL_PRESETS[preset] : undefined;
  return {
    name: p && preset !== 'smtp' ? p.name : '', email: '', displayName: '', provider: (preset && PRESET_PROVIDER[preset]) || 'custom',
    host: p?.host ?? '', port: String(p?.port ?? 587), security: p?.security ?? 'starttls', username: p?.username ?? '', password: '', replyTo: '', isDefault: first,
  };
}

function SmtpForm({ row, preset, first, onClose }: { row: CommSmtpView | null; preset: string | null; first: boolean; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState<FormState>(() => initialForm(row, preset, first));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [found, setFound] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof FormState) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  // Port 465 speaks SSL/TLS from the start and 587/25 use STARTTLS: picking the port picks the matching security, so
  // the two cannot disagree (465 with STARTTLS ends in "Greeting never received").
  const setPort = (v: string) => setF((x) => ({ ...x, port: v, security: effectiveSmtpSecurity(Number(v), x.security as 'starttls' | 'tls' | 'none') }));
  const hint = preset && !row ? MAIL_PRESETS[preset]?.hint : null;
  const pickProvider = (p: MailProviderKey) => {
    const s = MAIL_PROVIDERS[p].server;
    setF((x) => ({ ...x, provider: p, ...(s && !row ? { host: s.host, port: String(s.port), security: s.security } : {}) }));
  };
  // Typing the sender address fills in its provider's server (from the domain and its MX records), when still empty.
  const discover = async () => {
    if (row || f.host || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return;
    const r = await discoverAction(f.email);
    if (!r.ok || !r.data?.smtp) return;
    const s = r.data.smtp;
    setF((x) => (x.host ? x : { ...x, provider: r.data!.provider as MailProviderKey, host: s.host, port: String(s.port), security: s.security, username: x.username || x.email }));
    setFound(`${r.data.providerName}: ${s.host}:${s.port} filled in.`);
  };
  const save = () => start(async () => {
    setErrors({});
    setMsg(null);
    const input: Record<string, unknown> = {
      name: f.name, email: f.email, displayName: f.displayName, provider: f.provider, host: f.host.trim(), port: Number(f.port) || 587, security: f.security,
      username: f.username, replyTo: f.replyTo, isDefault: f.isDefault, ...(f.password ? { password: f.password } : {}),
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
      {hint && <Alert tone="info" title={MAIL_PRESETS[preset!]!.name}>{hint}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Connection name" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="Company notifications" data-testid="smtp-name" />}</Field>
        <Field label="Provider">{() => <ProviderSelect value={f.provider} onChange={pickProvider} />}</Field>
        <Field label="Sender email" error={errors.email} hint={found ?? 'The address emails come from, for example notifications@yourcompany.com'}>
          {(p) => <Input {...p} type="email" value={f.email} onChange={(e) => set('email')(e.target.value)} onBlur={() => void discover()} data-testid="smtp-email" />}
        </Field>
        <Field label="Sender name">{(p) => <Input {...p} value={f.displayName} onChange={(e) => set('displayName')(e.target.value)} placeholder="Acme HR" data-testid="smtp-display-name" />}</Field>
        <Field label="SMTP server" error={errors.host}>{(p) => <Input {...p} value={f.host} onChange={(e) => set('host')(e.target.value)} placeholder="smtp.office365.com" data-testid="smtp-host" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Port" error={errors.port}>{(p) => <Input {...p} inputMode="numeric" value={f.port} onChange={(e) => setPort(e.target.value)} data-testid="smtp-port" />}</Field>
          <Field label="Security" hint="465 = SSL/TLS, 587 = STARTTLS">
            {(p) => (
              <Select {...p} value={f.security} onChange={(e) => set('security')(e.target.value)} data-testid="smtp-security">
                <option value="starttls">STARTTLS</option><option value="tls">SSL/TLS</option><option value="none">None (test servers)</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label="User name" hint="Usually the sender email. Leave empty for a server that needs no sign-in.">{(p) => <Input {...p} value={f.username} onChange={(e) => set('username')(e.target.value)} autoComplete="off" data-testid="smtp-username" />}</Field>
        <Field
          label="Password or app password"
          error={errors.password}
          hint={row?.authMethod === 'oauth2' ? `${row.passwordHint ?? 'Signed in with the provider'}. Type a password to sign in with it instead.` : row?.passwordHint ? `Saved (${row.passwordHint}). Leave empty to keep it.` : 'Stored encrypted; never shown again.'}
        >
          {(p) => <Input {...p} type="password" value={f.password} onChange={(e) => set('password')(e.target.value)} autoComplete="new-password" data-testid="smtp-password" />}
        </Field>
        <Field label="Reply-to address" error={errors.replyTo} hint="Optional: where replies go">{(p) => <Input {...p} type="email" value={f.replyTo} onChange={(e) => set('replyTo')(e.target.value)} data-testid="smtp-reply-to" />}</Field>
      </div>
      <Switch checked={f.isDefault} onChange={set('isDefault')} label="Company connection: every email without a category connection of its own goes out from it" testId="smtp-is-default" />
      {msg && <Alert tone="danger">{msg}</Alert>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={busy} data-testid="smtp-save">{row ? 'Save and test' : 'Add and test'}</Button>
      </div>
    </div>
  );
}

function SmtpRow({ r, onEdit }: { r: CommSmtpView; onEdit: () => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [note, setNote] = useState<Note>(null);
  const retryDelete = useDeleteRetry();
  const [sendTo, setSendTo] = useState('');
  const run = (fn: () => Promise<{ ok: boolean; message?: string; data?: unknown }>, okText?: (d: unknown) => string) => start(async () => {
    setNote(null);
    const x = await fn();
    if (!x.ok) setNote({ tone: 'danger', text: x.message ?? 'That did not work.' });
    else setNote({ tone: 'success', text: okText ? okText(x.data) : x.message ?? 'Done.' });
    router.refresh();
  });
  const uses = [...(r.isDefault ? ['Everything without its own connection'] : []), ...r.categories.map((c) => EMAIL_CATEGORY_INFO[c].label), ...(r.activityLog ? ['Activity log email'] : [])];
  return (
    <li className="space-y-2 py-4" data-testid="smtp-row" data-email={r.email}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{r.name}</span>
            <HealthBadge status={r.status} health={r.health} testId="smtp-health" />
            {r.isDefault && <Badge tone="accent"><Star className="size-3.5" aria-hidden /> <span data-testid="smtp-company">Company connection</span></Badge>}
            {r.authMethod === 'oauth2' && <Badge tone="info"><KeyRound className="size-3.5" aria-hidden /> Signed in with {r.provider === 'google' ? 'Google' : 'Microsoft'}</Badge>}
          </div>
          <p className="text-sm text-fg-muted">{r.displayName ? `${r.displayName} <${r.email}>` : r.email} · {r.providerName} · {r.host}:{r.port} {r.security.toUpperCase()}</p>
          <p className="text-xs text-fg-subtle">
            <CheckLine check={r.lastCheck} /> · last sent {ago(r.lastSentAt)} · {r.sentToday} today{r.passwordHint ? ` · password ${r.passwordHint}` : ''}
          </p>
          <p className="text-xs text-fg-muted" data-testid="smtp-uses">Sends: {uses.length ? uses.join(', ') : 'nothing yet (pick it for a mail category, or make it the company connection)'}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="secondary" loading={busy} onClick={() => run(() => testSmtpAction(r.id), (d) => (d as { message: string }).message)} data-testid="smtp-test"><RefreshCw className="size-3.5" aria-hidden /> Test</Button>
          <Button size="sm" variant="secondary" onClick={onEdit} data-testid="smtp-edit">Edit</Button>
          {r.status === 'active'
            ? <Button size="sm" variant="ghost" onClick={() => run(() => smtpStatusAction(r.id, 'disabled'))} data-testid="smtp-deactivate"><Pause className="size-3.5" aria-hidden /> Switch off</Button>
            : <Button size="sm" variant="ghost" onClick={() => run(() => smtpStatusAction(r.id, 'active'))} data-testid="smtp-activate"><Play className="size-3.5" aria-hidden /> Switch on</Button>}
          {!r.isDefault && r.status === 'active' && <Button size="sm" variant="ghost" onClick={() => run(() => smtpDefaultAction(r.id))} data-testid="smtp-default"><Star className="size-3.5" aria-hidden /> Make company connection</Button>}
          <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => run(() => retryDelete(() => deleteSmtpAction(r.id), r.name))} data-testid="smtp-delete"><Trash2 className="size-3.5" aria-hidden /></Button>
        </div>
      </div>
      <Problems problems={r.problems} />
      {r.status === 'active' && (
        <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (sendTo) run(() => testSmtpAction(r.id, sendTo), (d) => (d as { message: string }).message); else setNote({ tone: 'info', text: 'Type an address to send the test email to.' }); }}>
          <Input type="email" placeholder="Send a test email to…" value={sendTo} onChange={(e) => setSendTo(e.target.value)} aria-label="Send a test email to" data-testid="smtp-send-to" />
          <Button size="sm" type="submit" variant="secondary" loading={busy} data-testid="smtp-send-test"><Send className="size-3.5" aria-hidden /> Send test</Button>
        </form>
      )}
      <NoteLine note={note} />
    </li>
  );
}

export function SmtpTab({ rows, preset }: { rows: CommSmtpView[]; preset: string | null }) {
  const [editing, setEditing] = useState<CommSmtpView | 'new' | null>(() => (preset && MAIL_PRESETS[preset] ? 'new' : null));
  const first = !rows.some((r) => r.isDefault && r.status === 'active');
  return (
    <Card>
      <CardHeader
        title="SMTP connections"
        description="The mail servers SampCrew sends through. Each one signs in with its own password or app password, stored encrypted. Nobody in SampCrew has a mailbox: these only send."
        action={<Button size="sm" onClick={() => setEditing('new')} data-testid="smtp-add"><Plus className="size-4" aria-hidden /> Add SMTP connection</Button>}
      />
      <CardBody>
        {rows.length === 0 ? (
          <EmptyState icon={<Server className="size-6" aria-hidden />} title="No SMTP connections yet" description="Add your mail server (Microsoft 365, Google Workspace, Zoho, Amazon SES, SendGrid or any SMTP server). The first one becomes the company connection." />
        ) : (
          <ul className="divide-y divide-border">{rows.map((r) => <SmtpRow key={r.id} r={r} onEdit={() => setEditing(r)} />)}</ul>
        )}
      </CardBody>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add SMTP connection' : 'Edit SMTP connection'} size="lg">
        {editing !== null && <SmtpForm row={editing === 'new' ? null : editing} preset={editing === 'new' ? preset : null} first={first} onClose={() => setEditing(null)} />}
      </Dialog>
    </Card>
  );
}
