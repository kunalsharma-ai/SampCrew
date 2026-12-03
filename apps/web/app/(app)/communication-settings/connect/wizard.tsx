'use client';
import type { CommOAuthGrantView, CommPersonOption, CommScope, CommTestResult, MailPermission, MailProviderKey } from '@crew/contracts';
import { MAIL_PERMISSION_INFO, MAIL_PRESETS, MAIL_PROVIDERS, MAILBOX_PRESET_INFO, MAILBOX_PRESETS, PROVIDER_CAPABILITIES, imapServerFor, oauthProviderOf } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, Field, Input, Select, Switch, cn } from '@crew/ui';
import { ArrowLeft, ArrowRight, CheckCircle2, Inbox, KeyRound, Loader2, Mail, Send, ShieldCheck, Users, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { discoverAction, oauthStartAction, searchPeopleAction, testImapSettingsAction, testSmtpSettingsAction, wizardAction } from '../actions';

const STEPS = ['Provider', 'Sign in', 'Sending (SMTP)', 'Receiving (IMAP)', 'Test', 'Workspaces', 'People', 'Activate'] as const;
const DRAFT_KEY = 'comm-wizard-draft';
export const GRANT_KEY = 'comm-oauth-grant';

const CHOICES: { key: MailProviderKey; name: string; note: string }[] = [
  { key: 'google', name: 'Google Workspace / Gmail', note: 'Sign in with Google, or an app password' },
  { key: 'microsoft365', name: 'Microsoft 365 / Outlook', note: 'Sign in with Microsoft, or a password' },
  { key: 'zoho', name: 'Zoho Mail', note: 'Password or app-specific password' },
  { key: 'custom', name: 'Custom SMTP / IMAP', note: 'Any other server: GoDaddy, Hostinger, your own' },
];

interface Server { enabled: boolean; host: string; port: string; security: string; username: string; password: string }
interface Draft {
  step: number;
  provider: MailProviderKey;
  email: string;
  displayName: string;
  name: string;
  auth: 'password' | 'oauth';
  smtp: Server;
  imap: Server & { syncFrequencyMin: string };
  ownerGroup: string;
  groups: string[];
  sharing: 'shared' | 'private';
  people: { membershipId: string; name: string; email: string | null; levelLabel: string; permissions: MailPermission[]; readOnly: boolean; isDefaultSender: boolean }[];
  isDefault: boolean;
  activate: boolean;
}

const fresh = (scope: CommScope): Draft => ({
  step: 0, provider: 'google', email: '', displayName: '', name: '', auth: 'password',
  smtp: { enabled: true, host: '', port: '587', security: 'starttls', username: '', password: '' },
  imap: { enabled: true, host: '', port: '993', security: 'tls', username: '', password: '', syncFrequencyMin: '15' },
  ownerGroup: scope.ownerChoices[0]?.id ?? 'super', groups: [], sharing: 'shared', people: [], isDefault: false, activate: true,
});

function serversFor(p: MailProviderKey): { smtp: Partial<Server>; imap: Partial<Server> } {
  const s = MAIL_PROVIDERS[p].server;
  const i = imapServerFor(p, s);
  return { smtp: s ? { host: s.host, port: String(s.port), security: s.security } : {}, imap: i ? { host: i.host, port: String(i.port), security: i.security } : {} };
}

function TestLine({ label, r, busy }: { label: string; r: CommTestResult | null; busy: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border p-3" data-testid={`wizard-test-${label.toLowerCase().startsWith('send') ? 'smtp' : 'imap'}`} data-ok={r ? String(r.ok) : ''}>
      {busy ? <Loader2 className="mt-0.5 size-5 animate-spin text-fg-muted" aria-hidden /> : r ? (r.ok ? <CheckCircle2 className="mt-0.5 size-5 text-success" aria-hidden /> : <XCircle className="mt-0.5 size-5 text-danger" aria-hidden />) : <span className="mt-0.5 size-5 rounded-full border border-border" />}
      <div className="min-w-0 text-sm">
        <div className="font-medium">{label}</div>
        {r && <p className={r.ok ? 'text-success' : 'text-danger'}>{r.message}</p>}
        {r && !r.ok && r.check.fix && <p className="text-xs text-fg-muted">{r.check.fix}</p>}
        {r?.folders?.length ? <p className="text-xs text-fg-muted">Folders found: {r.folders.slice(0, 8).join(', ')}</p> : null}
      </div>
    </div>
  );
}

/** A refused test: the message, with the fields it names. */
function explain(r: { message: string; fieldErrors?: Record<string, string> }): string {
  const f = Object.entries(r.fieldErrors ?? {});
  return f.length ? `${r.message}: ${f.map(([k, v]) => `${k} (${v})`).join(', ')}` : r.message;
}

export function ConnectWizard({ scope, oauth, preset, resumeOAuth }: { scope: CommScope; oauth: Record<string, boolean>; preset: string | null; resumeOAuth: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => fresh(scope));
  const [grant, setGrant] = useState<CommOAuthGrantView | null>(null);
  const [smtpTest, setSmtpTest] = useState<CommTestResult | null>(null);
  const [imapTest, setImapTest] = useState<CommTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<CommPersonOption[]>([]);
  const [done, setDone] = useState<{ id: string; message: string } | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setSmtp = (p: Partial<Server>) => setD((x) => ({ ...x, smtp: { ...x.smtp, ...p } }));
  const setImap = (p: Partial<Draft['imap']>) => setD((x) => ({ ...x, imap: { ...x.imap, ...p } }));
  const oauthKey = oauthProviderOf(d.provider);
  const canOAuth = Boolean(oauthKey && oauth[oauthKey]);
  const isSuper = scope.level === 'super';

  // Back from Google / Microsoft: the draft and the sign-in are in this tab's session storage.
  useEffect(() => {
    try {
      if (resumeOAuth) {
        const saved = sessionStorage.getItem(DRAFT_KEY);
        const g = sessionStorage.getItem(GRANT_KEY);
        if (saved) setD(JSON.parse(saved) as Draft);
        if (g) {
          const gv = JSON.parse(g) as CommOAuthGrantView;
          setGrant(gv);
          setD((x) => ({
            ...x, auth: 'oauth', email: gv.email, displayName: x.displayName || gv.displayName, step: 2,
            smtp: { ...x.smtp, host: gv.smtp.host, port: String(gv.smtp.port), security: gv.smtp.security },
            imap: { ...x.imap, host: gv.imap.host, port: String(gv.imap.port), security: gv.imap.security },
          }));
        }
        sessionStorage.removeItem(GRANT_KEY);
      } else if (preset) {
        const known = (MAIL_PROVIDERS as Record<string, unknown>)[preset] ? (preset as MailProviderKey) : null;
        const hub = MAIL_PRESETS[preset];
        const provider: MailProviderKey = known ?? (/gmail|google/.test(preset) ? 'google' : /office|outlook|microsoft/.test(preset) ? 'microsoft365' : /zoho/.test(preset) ? 'zoho' : 'custom');
        const s = serversFor(provider);
        setD((x) => ({
          ...x, provider, step: 1,
          smtp: { ...x.smtp, ...s.smtp, ...(hub?.host ? { host: hub.host, port: String(hub.port), security: hub.security } : {}), ...(hub?.username ? { username: hub.username } : {}) },
          imap: { ...x.imap, ...s.imap, enabled: !hub || Boolean(s.imap.host) },
        }));
      }
    } catch {
      // Storage refused (private window): the wizard simply starts again.
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (d.step !== 6) return;
    const t = setTimeout(async () => {
      const r = await searchPeopleAction(q);
      if (r.ok) setFound(r.data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, d.step]);

  const pickProvider = (p: MailProviderKey) => {
    const s = serversFor(p);
    setD((x) => ({ ...x, provider: p, smtp: { ...x.smtp, ...s.smtp }, imap: { ...x.imap, ...s.imap }, auth: 'password' }));
    setGrant(null);
  };

  const discover = () => start(async () => {
    if (!d.email.includes('@')) return;
    const r = await discoverAction(d.email);
    if (r.ok && r.data && d.provider === 'custom') {
      const p = r.data.provider as MailProviderKey;
      setD((x) => ({
        ...x,
        smtp: r.data!.smtp && !x.smtp.host ? { ...x.smtp, host: r.data!.smtp.host, port: String(r.data!.smtp.port), security: r.data!.smtp.security } : x.smtp,
        imap: r.data!.imap && !x.imap.host ? { ...x.imap, host: r.data!.imap.host, port: String(r.data!.imap.port), security: r.data!.imap.security } : x.imap,
        provider: p === 'custom' ? x.provider : p,
      }));
    }
  });

  const signIn = () => start(async () => {
    setErr(null);
    if (!oauthKey) return;
    const r = await oauthStartAction(oauthKey, d.email || undefined);
    if (!r.ok || !r.data) {
      setErr(r.ok ? 'Could not start the sign-in.' : r.message);
      return;
    }
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, smtp: { ...d.smtp, password: '' }, imap: { ...d.imap, password: '' } }));
    } catch {
      // Without storage the wizard restarts after the sign-in, with the sign-in kept.
    }
    window.location.href = r.data.url;
  });

  const base = () => ({ email: d.email, displayName: d.displayName, provider: d.provider, ...(grant ? { oauthGrantId: grant.id } : {}) });
  const smtpBody = () => ({ host: d.smtp.host.trim(), port: Number(d.smtp.port) || 587, security: d.smtp.security, username: d.auth === 'oauth' ? '' : d.smtp.username, ...(d.auth === 'password' && d.smtp.password ? { password: d.smtp.password } : {}) });
  const imapBody = () => ({ host: d.imap.host.trim(), port: Number(d.imap.port) || 993, security: d.imap.security, username: d.auth === 'oauth' ? '' : d.imap.username, ...(d.auth === 'password' && (d.imap.password || d.smtp.password) ? { password: d.imap.password || d.smtp.password } : {}), syncFrequencyMin: Number(d.imap.syncFrequencyMin) || 15 });

  const runTests = async () => {
    setTesting(true);
    setSmtpTest(null);
    setImapTest(null);
    const [s, i] = await Promise.all([
      d.smtp.enabled ? testSmtpSettingsAction({ ...base(), ...smtpBody() }) : Promise.resolve(null),
      d.imap.enabled ? testImapSettingsAction({ email: d.email, provider: d.provider, ...(grant ? { oauthGrantId: grant.id } : {}), name: d.name || undefined, ...imapBody(), syncSent: true }) : Promise.resolve(null),
    ]);
    if (s) setSmtpTest(s.ok ? s.data! : { ok: false, message: explain(s), check: { at: new Date().toISOString(), ok: false, title: s.message, fix: null, raw: null } });
    if (i) setImapTest(i.ok ? i.data! : { ok: false, message: explain(i), check: { at: new Date().toISOString(), ok: false, title: i.message, fix: null, raw: null } });
    setTesting(false);
  };

  const testsPassed = (!d.smtp.enabled || smtpTest?.ok) && (!d.imap.enabled || imapTest?.ok);

  const finish = () => start(async () => {
    setErr(null);
    setFieldErr({});
    const r = await wizardAction({
      ...base(), name: d.name || undefined,
      smtp: d.smtp.enabled ? smtpBody() : null,
      imap: d.imap.enabled ? imapBody() : null,
      ownerGroup: d.ownerGroup, groups: d.groups, sharing: d.sharing,
      access: d.people.map((p) => ({ membershipId: p.membershipId, permissions: p.permissions, readOnly: p.readOnly, isDefaultSender: p.isDefaultSender })),
      isDefault: isSuper && d.isDefault, activate: d.activate,
    });
    if (!r.ok || !r.data) {
      setErr(r.ok ? 'Something went wrong.' : r.message);
      if (!r.ok) setFieldErr(r.fieldErrors ?? {});
      return;
    }
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // nothing to clean up
    }
    setDone({ id: r.data.account.id, message: r.data.message });
  });

  const next = () => {
    setErr(null);
    if (d.step === 1 && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return setErr('Enter the email address of the account.');
    if (d.step === 1 && d.auth === 'password' && !d.smtp.password && !d.imap.password && d.smtp.username !== '') return setErr('Type the password or app password (or sign in with the provider).');
    if (d.step === 3 && !d.smtp.enabled && !d.imap.enabled) return setErr('Set up sending, receiving, or both.');
    if (d.step === 4 && !testsPassed && d.activate) return setErr('Both tests must pass to activate. Fix the settings, or switch Activate off in the last step to save it switched off.');
    setD((x) => ({ ...x, step: Math.min(STEPS.length - 1, x.step + 1) }));
    if (d.step === 3) void runTests();
  };
  const back = () => setD((x) => ({ ...x, step: Math.max(0, x.step - 1) }));

  if (done) {
    return (
      <Card>
        <CardBody className="space-y-4 py-10 text-center" data-testid="wizard-done">
          <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
          <p className="text-lg font-medium">{done.message}</p>
          <p className="text-sm text-fg-muted">The first sync of the inbox has started. People given access find it on their Email page.</p>
          <div className="flex justify-center gap-2">
            <Button onClick={() => router.push(`/communication-settings?tab=accounts&account=${done.id}`)}>Open the account</Button>
            <Button variant="secondary" onClick={() => { setDone(null); setD(fresh(scope)); setGrant(null); setSmtpTest(null); setImapTest(null); }}>Connect another</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  const step = d.step;
  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <ol className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={cn('flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm', i === step ? 'bg-accent text-accent-fg' : i < step ? 'text-fg' : 'text-fg-subtle')} aria-current={i === step ? 'step' : undefined}>
            <span className={cn('grid size-6 place-items-center rounded-full text-xs font-semibold', i === step ? 'bg-accent-fg/20' : i < step ? 'bg-success-subtle text-success' : 'bg-bg-subtle')}>{i < step ? '✓' : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <Card>
        <CardBody className="space-y-4" data-testid="wizard" data-step={step}>
          {step === 0 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">1. Which email service?</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {CHOICES.map((c) => (
                  <button key={c.key} type="button" onClick={() => pickProvider(c.key)} data-testid={`wizard-provider-${c.key}`} className={cn('rounded-xl border p-4 text-left transition-colors', d.provider === c.key ? 'border-accent bg-accent-subtle' : 'border-border hover:bg-bg-subtle')}>
                    <div className="font-medium">{c.name}</div>
                    <div className="text-xs text-fg-muted">{c.note}</div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-fg-muted">{PROVIDER_CAPABILITIES[d.provider].note}</p>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">2. Sign in</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Email address" error={fieldErr.email}>{(p) => <Input {...p} type="email" value={d.email} onChange={(e) => set('email', e.target.value.trim())} onBlur={discover} disabled={Boolean(grant)} data-testid="wizard-email" />}</Field>
                <Field label="Display name" hint="The name people see on emails from this account.">{(p) => <Input {...p} value={d.displayName} onChange={(e) => set('displayName', e.target.value)} data-testid="wizard-display-name" />}</Field>
                <Field label="Account name" hint="For lists in SampCrew, such as Sales team.">{(p) => <Input {...p} value={d.name} onChange={(e) => set('name', e.target.value)} />}</Field>
              </div>
              {oauthKey && (
                <div className="rounded-xl border border-border p-4">
                  {grant ? (
                    <p className="text-sm text-success" data-testid="wizard-signed-in"><KeyRound className="mr-1 inline size-4" aria-hidden /> Signed in as {grant.email}. No password is needed.</p>
                  ) : canOAuth ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button onClick={signIn} loading={busy} data-testid="wizard-oauth"><KeyRound className="size-4" aria-hidden /> Sign in with {oauthKey === 'google' ? 'Google' : 'Microsoft'}</Button>
                      <span className="text-xs text-fg-muted">Recommended: no password stored. Or type a password below.</span>
                    </div>
                  ) : (
                    <p className="text-xs text-fg-muted">Sign in with {oauthKey === 'google' ? 'Google' : 'Microsoft'} is not available yet: {isSuper ? 'add the sign-in keys under Communication Settings > OAuth apps' : 'the Super Workspace adds the sign-in keys under OAuth apps'}. A password or app password works meanwhile.</p>
                  )}
                </div>
              )}
              {!grant && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="User name" hint="Usually the email address. Leave empty for a server that needs no sign-in.">{(p) => <Input {...p} value={d.smtp.username} onChange={(e) => { setSmtp({ username: e.target.value }); setImap({ username: e.target.value }); }} placeholder={d.email} autoComplete="off" data-testid="wizard-username" />}</Field>
                  <Field label="Password or app password" hint={MAIL_PROVIDERS[d.provider].passwordHint}>
                    {(p) => <Input {...p} type="password" value={d.smtp.password} onChange={(e) => { setSmtp({ password: e.target.value }); setImap({ password: e.target.value }); }} autoComplete="new-password" data-testid="wizard-password" />}
                  </Field>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">3. Sending (SMTP)</h2>
              <Switch checked={d.smtp.enabled} onChange={(v) => setSmtp({ enabled: v })} label="Send emails from this account" testId="wizard-smtp-on" />
              {d.smtp.enabled && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="SMTP host" className="sm:col-span-2">{(p) => <Input {...p} value={d.smtp.host} onChange={(e) => setSmtp({ host: e.target.value })} data-testid="wizard-smtp-host" />}</Field>
                  <Field label="Port">{(p) => <Input {...p} inputMode="numeric" value={d.smtp.port} onChange={(e) => setSmtp({ port: e.target.value })} data-testid="wizard-smtp-port" />}</Field>
                  <Field label="Security">{(p) => <Select {...p} value={d.smtp.security} onChange={(e) => setSmtp({ security: e.target.value })} data-testid="wizard-smtp-security"><option value="starttls">STARTTLS</option><option value="tls">SSL/TLS</option><option value="none">None (test servers)</option></Select>}</Field>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">4. Receiving (IMAP)</h2>
              <Switch checked={d.imap.enabled} onChange={(v) => setImap({ enabled: v })} label="Read this account’s emails in SampCrew" testId="wizard-imap-on" />
              {d.imap.enabled && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="IMAP host" className="sm:col-span-2">{(p) => <Input {...p} value={d.imap.host} onChange={(e) => setImap({ host: e.target.value })} data-testid="wizard-imap-host" />}</Field>
                  <Field label="Port">{(p) => <Input {...p} inputMode="numeric" value={d.imap.port} onChange={(e) => setImap({ port: e.target.value })} data-testid="wizard-imap-port" />}</Field>
                  <Field label="Security">{(p) => <Select {...p} value={d.imap.security} onChange={(e) => setImap({ security: e.target.value })} data-testid="wizard-imap-security"><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option><option value="none">None (test servers)</option></Select>}</Field>
                  <Field label="Sync every (minutes)">{(p) => <Input {...p} inputMode="numeric" value={d.imap.syncFrequencyMin} onChange={(e) => setImap({ syncFrequencyMin: e.target.value })} />}</Field>
                  {!grant && <Field label="Different IMAP password" hint="Only if receiving uses another password." className="sm:col-span-2">{(p) => <Input {...p} type="password" value={d.imap.password === d.smtp.password ? '' : d.imap.password} onChange={(e) => setImap({ password: e.target.value })} autoComplete="new-password" />}</Field>}
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">5. Test the connection</h2>
              {d.smtp.enabled && <TestLine label="Sending (SMTP)" r={smtpTest} busy={testing} />}
              {d.imap.enabled && <TestLine label="Receiving (IMAP)" r={imapTest} busy={testing} />}
              <Button variant="secondary" size="sm" onClick={() => void runTests()} loading={testing} data-testid="wizard-retest">Test again</Button>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">6. Workspaces</h2>
              <Field label="Managed by" hint="The workspace that looks after this account.">
                {(p) => <Select {...p} value={d.ownerGroup} onChange={(e) => set('ownerGroup', e.target.value)} data-testid="wizard-owner">{scope.ownerChoices.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>}
              </Field>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">Also allocated to</legend>
                {scope.groupChoices.filter((g) => g.id !== d.ownerGroup).map((g) => (
                  <label key={g.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={d.groups.includes(g.id)} data-testid={`wizard-group-${g.id}`} onChange={(e) => set('groups', e.target.checked ? [...d.groups, g.id] : d.groups.filter((x) => x !== g.id))} />
                    {g.name}
                  </label>
                ))}
              </fieldset>
              <Field label="Sharing">
                {(p) => <Select {...p} value={d.sharing} onChange={(e) => set('sharing', e.target.value as Draft['sharing'])}><option value="shared">Shared: several people may use it</option><option value="private">Private: one person only</option></Select>}
              </Field>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">7. People and permissions</h2>
              <Input placeholder="Find people by name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find people" data-testid="wizard-people-search" />
              {found.length > 0 && (
                <ul className="max-h-44 overflow-y-auto rounded-lg border border-border">
                  {found.filter((p) => !d.people.some((x) => x.membershipId === p.membershipId)).slice(0, 25).map((p) => (
                    <li key={p.membershipId}>
                      <button type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-bg-subtle" data-testid="wizard-person" data-email={p.email ?? ''} onClick={() => set('people', [...d.people, { membershipId: p.membershipId, name: p.name, email: p.email, levelLabel: p.levelLabel, permissions: [...MAILBOX_PRESET_INFO.read_only.permissions], readOnly: true, isDefaultSender: false }])}>
                        <Users className="size-3.5 text-fg-subtle" aria-hidden /> {p.name} <Badge tone="neutral">{p.levelLabel}</Badge> <span className="text-xs text-fg-muted">{p.email}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {d.people.length === 0 ? <p className="text-sm text-fg-muted">Nobody yet. You can also give access later under Connected Email Accounts.</p> : (
                <ul className="divide-y divide-border">
                  {d.people.map((p, idx) => (
                    <li key={p.membershipId} className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid="wizard-chosen">
                      <span className="min-w-40 font-medium">{p.name}</span>
                      <Select className="w-56" aria-label={`Access for ${p.name}`} value={Object.entries(MAILBOX_PRESET_INFO).find(([, v]) => v.readOnly === p.readOnly && v.permissions.join() === p.permissions.join())?.[0] ?? 'read_only'} data-testid="wizard-preset" onChange={(e) => {
                        const v = MAILBOX_PRESET_INFO[e.target.value as Exclude<(typeof MAILBOX_PRESETS)[number], 'custom'>];
                        set('people', d.people.map((x, i) => (i === idx ? { ...x, permissions: [...v.permissions], readOnly: v.readOnly } : x)));
                      }}>
                        {MAILBOX_PRESETS.filter((k) => k !== 'custom').map((k) => <option key={k} value={k}>{MAILBOX_PRESET_INFO[k].label}</option>)}
                      </Select>
                      <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" checked={p.isDefaultSender} onChange={(e) => set('people', d.people.map((x, i) => (i === idx ? { ...x, isDefaultSender: e.target.checked } : x)))} /> their emails go out from here</label>
                      <span className="text-xs text-fg-muted">{p.permissions.map((x) => MAIL_PERMISSION_INFO[x].label).join(', ')}{p.readOnly ? ' (read-only)' : ''}</span>
                      <button type="button" className="ml-auto text-xs text-fg-muted hover:text-danger" onClick={() => set('people', d.people.filter((_, i) => i !== idx))}>Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-fg-muted">Finer, custom permissions are set per person afterwards under Email Permissions & Access Control.</p>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold">8. Activate</h2>
              <ul className="space-y-1 text-sm">
                <li><Mail className="mr-1.5 inline size-4 text-fg-subtle" aria-hidden />{d.displayName ? `${d.displayName} <${d.email}>` : d.email} · {MAIL_PROVIDERS[d.provider].name}{grant ? ' · signed in with the provider' : ''}</li>
                <li><Send className="mr-1.5 inline size-4 text-fg-subtle" aria-hidden />Sending: {d.smtp.enabled ? `${d.smtp.host}:${d.smtp.port}${smtpTest ? (smtpTest.ok ? ', tested' : ', test failed') : ''}` : 'off'}</li>
                <li><Inbox className="mr-1.5 inline size-4 text-fg-subtle" aria-hidden />Receiving: {d.imap.enabled ? `${d.imap.host}:${d.imap.port}${imapTest ? (imapTest.ok ? ', tested' : ', test failed') : ''}` : 'off'}</li>
                <li><ShieldCheck className="mr-1.5 inline size-4 text-fg-subtle" aria-hidden />Workspaces: {[d.ownerGroup, ...d.groups].map((g) => scope.groupChoices.find((x) => x.id === g)?.name ?? g).join(', ')} · {d.people.length} {d.people.length === 1 ? 'person' : 'people'}</li>
              </ul>
              {isSuper && d.smtp.enabled && <Switch checked={d.isDefault} onChange={(v) => set('isDefault', v)} label="Make this the company’s default sending account" testId="wizard-default" />}
              <Switch checked={d.activate} onChange={(v) => set('activate', v)} label="Activate now" testId="wizard-activate" />
              {!d.activate && <p className="text-xs text-fg-muted">Saved switched off: nobody can use it until it is activated.</p>}
            </div>
          )}

          {err && <Alert tone="danger" data-testid="wizard-error">{err}</Alert>}
          <div className="flex items-center justify-between border-t border-border pt-4">
            <Button variant="ghost" onClick={back} disabled={step === 0}><ArrowLeft className="size-4" aria-hidden /> Back</Button>
            {step < STEPS.length - 1
              ? <Button onClick={next} disabled={testing} data-testid="wizard-next">Next <ArrowRight className="size-4" aria-hidden /></Button>
              : <Button onClick={finish} loading={busy} data-testid="wizard-finish">{d.activate ? 'Activate' : 'Save switched off'}</Button>}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
