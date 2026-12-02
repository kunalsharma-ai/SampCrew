'use client';
import type { EmailConnectionRow, EmailConnectionsView } from '@crew/contracts';
import { MAIL_PROVIDERS } from '@crew/contracts';
import { Alert, Avatar, Badge, Button, Card, CardBody, CardHeader, EmptyState, Input, Select, Switch, cn } from '@crew/ui';
import { AlertTriangle, CheckCircle2, ChevronDown, KeyRound, Mail, MailPlus, RefreshCw, Search, Send, Server, ShieldCheck, Unplug, UserPlus, Users } from 'lucide-react';
import Link from '@/components/app-link';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { checkAllMailboxesAction, connectMailboxAction, disconnectMailboxAction, setHrEmailAccessAction, testMailboxAction } from './actions';

type Filter = 'all' | 'not_connected' | 'connected' | 'failed' | 'no_email';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'not_connected', label: 'To connect' },
  { key: 'connected', label: 'Connected' },
  { key: 'failed', label: 'Needs attention' },
  { key: 'no_email', label: 'No work email' },
];

const ROUTE_TEXT: Record<EmailConnectionsView['companyRoute'], string> = {
  company: 'Anyone not connected yet still sends from your company email address (Settings > Email setup), with replies going to them.',
  sampcrew: 'Anyone not connected yet still sends from SampCrew’s address, with replies going to them.',
  none: 'Your company has no email server either (Settings > Email setup), so people who are not connected cannot send any email yet.',
};

/** The progress ring: how many of the people with a work email are connected. */
function Ring({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-24 shrink-0 place-items-center" aria-label={`${done} of ${total} connected`}>
      <svg viewBox="0 0 80 80" className="size-24 -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" className="stroke-bg-subtle" />
        {pct > 0 && <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" strokeLinecap="round" className="ec-ring stroke-success" strokeDasharray={`${(pct / 100) * c} ${c}`} />}
      </svg>
      <div className="absolute text-center leading-tight">
        <div className="text-xl font-semibold tabular-nums" data-testid="ec-progress">{pct}%</div>
        <div className="text-[0.6875rem] text-fg-muted">connected</div>
      </div>
    </div>
  );
}

function StatusBadge({ row, busy }: { row: EmailConnectionRow; busy: boolean }) {
  if (busy) return <span className="ec-status ec-checking" data-testid="ec-status" data-status="checking"><Mail className="ec-fly size-3.5" aria-hidden /> Connecting…</span>;
  if (row.status === 'connected') return <span className="ec-status ec-connected" data-testid="ec-status" data-status="connected"><CheckCircle2 className="ec-pop size-3.5" aria-hidden /> Connected</span>;
  if (row.status === 'failed') return <span className="ec-status ec-failed" data-testid="ec-status" data-status="failed"><AlertTriangle className="size-3.5" aria-hidden /> Failed</span>;
  if (row.status === 'no_email') return <span className="ec-status ec-missing" data-testid="ec-status" data-status="no_email">No work email</span>;
  return <span className="ec-status ec-idle" data-testid="ec-status" data-status="not_connected">Not connected</span>;
}

/** One person: their work email, a password box and Connect; then Connected (green) or Failed with what to do. */
function PersonRow({ row, onChange }: { row: EmailConnectionRow; onChange: (r: EmailConnectionRow) => void }) {
  const initial = row;
  const [password, setPassword] = useState('');
  const [editing, setEditing] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState({ host: initial.server?.host ?? '', port: String(initial.server?.port ?? 587), security: initial.server?.security ?? 'starttls' });
  const [note, setNote] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [showTest, setShowTest] = useState(false);
  const [busy, start] = useTransition();
  const [justConnected, setJustConnected] = useState(false);
  const provider = row.provider ? MAIL_PROVIDERS[row.provider] : null;
  const needsServer = !row.server && row.status !== 'connected';
  const update = (r: EmailConnectionRow) => onChange(r);
  // A server found for a colleague on the same domain fills in here too.
  useEffect(() => {
    if (row.server) setServer({ host: row.server.host, port: String(row.server.port), security: row.server.security });
  }, [row.server?.host, row.server?.port, row.server?.security]); // eslint-disable-line react-hooks/exhaustive-deps

  const connect = () => start(async () => {
    setNote(null);
    const body: Parameters<typeof connectMailboxAction>[1] = {};
    if (password) body.password = password;
    if (showServer || askServer) body.server = { host: server.host.trim(), port: Number(server.port) || 587, security: server.security };
    const r = await connectMailboxAction(row.employeeId, body);
    if (!r.ok) {
      setNote({ tone: 'danger', text: r.fieldErrors?.password ?? r.fieldErrors?.['server.host'] ?? r.message });
      if (/mail server/i.test(r.message)) setShowServer(true);
      return;
    }
    update(r.data!.row);
    setPassword('');
    if (r.data!.ok) { setEditing(false); setShowServer(false); setJustConnected(true); setTimeout(() => setJustConnected(false), 2400); }
  });
  const test = () => start(async () => {
    setNote(null);
    const r = await testMailboxAction(row.employeeId, testTo.trim());
    if (!r.ok) { setNote({ tone: 'danger', text: r.message }); return; }
    update(r.data!.row);
    setNote({ tone: r.data!.ok ? 'success' : 'danger', text: r.data!.ok ? r.data!.message : r.data!.row.lastCheck?.title ?? r.data!.message });
    if (r.data!.ok) setShowTest(false);
  });
  const disconnect = () => start(async () => {
    const r = await disconnectMailboxAction(row.employeeId);
    if (!r.ok) { setNote({ tone: 'danger', text: r.message }); return; }
    update(r.data!);
    setNote(null);
  });

  const showForm = row.status === 'not_connected' || row.status === 'failed' || editing;
  // The help and server details show once someone starts on this row, so a list of 50 stays short.
  const active = Boolean(password) || row.status === 'failed' || editing || showServer;
  const askServer = needsServer && (Boolean(password) || row.status === 'failed');
  return (
    <li className={cn('ec-row', `ec-row-${busy ? 'checking' : row.status}`, justConnected && 'ec-row-celebrate')} data-testid="ec-row" data-email={row.email ?? ''} data-status={row.status}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="relative">
          <Avatar name={row.name} size={40} />
          {row.status === 'connected' && !busy && <span className="ec-dot" aria-hidden />}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium text-fg">{row.name}</span>
            {row.employeeCode && <span className="text-xs text-fg-subtle">{row.employeeCode}</span>}
          </div>
          <div className="truncate text-xs text-fg-muted">{[row.designation, row.department, row.hrWorkspace].filter(Boolean).join(' · ') || 'Employee'}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
            {row.email ? <span className="truncate font-medium text-fg" data-testid="ec-email">{row.email}</span> : <span className="text-warning">No work email in Add Employee</span>}
            {provider && row.email && <Badge tone="neutral">{provider.name}</Badge>}
            {row.emailChanged && <Badge tone="warning">Work email changed</Badge>}
          </div>
        </div>
      </div>

      <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[22rem] sm:items-end">
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <StatusBadge row={row} busy={busy} />
          {row.status === 'connected' && !editing && !busy && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setShowTest((v) => !v)} data-testid="ec-test-open"><Send className="size-3.5" /> Test send</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><KeyRound className="size-3.5" /> New password</Button>
              <Button size="sm" variant="ghost" onClick={disconnect} aria-label={`Disconnect ${row.name}`}><Unplug className="size-3.5" /></Button>
            </>
          )}
          {row.status === 'no_email' && <Link className="text-[0.8125rem] font-medium text-accent hover:underline" href={`/employees/${row.employeeId}`}>Add work email</Link>}
        </div>

        {showForm && row.email && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:justify-end">
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (password || row.passwordHint)) connect(); }}
              placeholder={row.passwordHint && !row.emailChanged ? 'Saved password (type to replace)' : 'Email password'} aria-label={`Email password for ${row.email}`} className="h-9 min-w-0 flex-1 sm:w-56 sm:flex-none" data-testid="ec-password" />
            <Button size="md" onClick={connect} loading={busy} disabled={!password && !(row.passwordHint && !row.emailChanged)} data-testid="ec-connect"><MailPlus className="size-4" /> {row.status === 'failed' && !password ? 'Check again' : 'Connect'}</Button>
            {editing && <Button size="md" variant="ghost" onClick={() => { setEditing(false); setPassword(''); }}>Cancel</Button>}
          </div>
        )}
        {showForm && row.email && provider && active && (
          <p className="w-full text-[0.75rem] text-fg-subtle sm:max-w-[26rem] sm:text-right">
            {provider.passwordHint}{provider.appPasswordUrl && <> <a href={provider.appPasswordUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">Make an app password</a></>}
          </p>
        )}
        {showForm && row.email && active && (
          <button type="button" className="inline-flex items-center gap-1 self-start text-[0.75rem] text-fg-muted hover:text-fg sm:self-end" onClick={() => setShowServer((v) => !v)} data-testid="ec-server-toggle">
            <Server className="size-3" aria-hidden /> Mail server{row.server ? `: ${row.server.host}` : ': not found yet'} <ChevronDown className={cn('size-3 transition-transform', (showServer || askServer) && 'rotate-180')} aria-hidden />
          </button>
        )}
        {showForm && row.email && (showServer || askServer) && (
          <div className="grid w-full gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-[0.8125rem] sm:max-w-[26rem]" data-testid="ec-server">
            {needsServer && <p className="text-fg-muted">SampCrew could not find the mail server for {row.email.split('@')[1]}. Ask your IT team for the outgoing (SMTP) server and type it once: everyone else on this domain then uses it.</p>}
            <Input value={server.host} onChange={(e) => setServer((s) => ({ ...s, host: e.target.value }))} placeholder="smtp.yourcompany.com" aria-label="Mail server" data-testid="ec-server-host" />
            <div className="grid grid-cols-2 gap-2">
              <Input inputMode="numeric" value={server.port} onChange={(e) => setServer((s) => ({ ...s, port: e.target.value.replace(/\D/g, '') }))} aria-label="Port" data-testid="ec-server-port" />
              <Select value={server.security} onChange={(e) => setServer((s) => ({ ...s, security: e.target.value as typeof s.security }))} aria-label="Security" data-testid="ec-server-security">
                <option value="starttls">STARTTLS (587)</option><option value="tls">TLS (465)</option><option value="none">None (testing only)</option>
              </Select>
            </div>
          </div>
        )}

        {showTest && row.status === 'connected' && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:justify-end">
            <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder={`Send to ${row.email} (leave empty)`} aria-label="Send the test email to" className="h-9 min-w-0 flex-1 sm:w-64 sm:flex-none" data-testid="ec-test-to" />
            <Button size="md" variant="secondary" onClick={test} loading={busy} data-testid="ec-test-send"><Send className="size-4" /> Send test</Button>
          </div>
        )}

        {row.status === 'failed' && row.lastCheck && !row.lastCheck.ok && !busy && (
          <div className="ec-problem w-full sm:max-w-[26rem]" data-testid="ec-problem">
            <div className="font-medium">{row.lastCheck.title}</div>
            <div className="mt-0.5 text-fg-muted">{row.lastCheck.fix}</div>
            {row.lastCheck.raw && <details className="mt-1 text-[0.6875rem] text-fg-subtle"><summary className="cursor-pointer">Message from the mail server (for IT)</summary><div className="mt-1 break-words">{row.lastCheck.raw}</div></details>}
          </div>
        )}
        {row.status === 'connected' && !busy && (
          <p className="text-[0.75rem] text-fg-subtle" data-testid="ec-connected-note">
            {justConnected ? <span className="font-medium text-success">Connected! Now able to send emails from {row.email}.</span> : <>Sends from {row.email}{row.lastSentAt ? `, last email ${new Date(row.lastSentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}{row.connectedBy ? ` · connected by ${row.connectedBy}` : ''}</>}
          </p>
        )}
        {note && <p className={cn('w-full text-[0.8125rem] sm:max-w-[26rem] sm:text-right', note.tone === 'success' ? 'text-success' : 'text-danger')} data-testid="ec-note">{note.text}</p>}
      </div>
    </li>
  );
}

export function EmailConnectionsBoard({ view: initial, canAddEmployee }: { view: EmailConnectionsView; canAddEmployee: boolean }) {
  const [view, setView] = useState(initial);
  const [rows, setRows] = useState(initial.rows);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [space, setSpace] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  const [checking, startCheck] = useTransition();
  const [saving, startSave] = useTransition();
  const [version, setVersion] = useState(0);

  const summary = useMemo(() => ({
    connected: rows.filter((r) => r.status === 'connected').length,
    failed: rows.filter((r) => r.status === 'failed').length,
    notConnected: rows.filter((r) => r.status === 'not_connected').length,
    noEmail: rows.filter((r) => r.status === 'no_email').length,
  }), [rows]);
  const withEmail = rows.length - summary.noEmail;
  const shown = rows.filter((r) => (filter === 'all' || r.status === filter)
    && (!space || (r.hrWorkspace ?? 'Company (central)') === space)
    && (!q.trim() || `${r.name} ${r.email ?? ''} ${r.employeeCode ?? ''} ${r.department ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const spaces = [...new Set(rows.map((r) => r.hrWorkspace ?? 'Company (central)'))].sort();

  // A person's row changed; once a mailbox connects, colleagues on the same domain without a server get it too.
  const changed = (n: EmailConnectionRow) => setRows((all) => all.map((x) => {
    if (x.employeeId === n.employeeId) return n;
    const sameDomain = n.status === 'connected' && n.server && x.email && n.email && x.email.split('@')[1] === n.email.split('@')[1];
    return sameDomain && !x.server && x.status !== 'connected' ? { ...x, server: n.server, provider: n.provider, providerName: n.providerName } : x;
  }));
  const checkAll = () => startCheck(async () => {
    setNotice(null);
    const r = await checkAllMailboxesAction();
    if (!r.ok) { setNotice({ tone: 'danger', text: r.message }); return; }
    setView(r.data!); setRows(r.data!.rows); setVersion((v) => v + 1);
    const failed = r.data!.rows.filter((x) => x.status === 'failed').length;
    setNotice({ tone: failed ? 'info' : 'success', text: `Checked ${r.data!.checked} mailbox${r.data!.checked === 1 ? '' : 'es'}. ${failed ? `${failed} need${failed === 1 ? 's' : ''} attention.` : 'All of them work.'}` });
  });
  const allow = (groupId: string, allowed: boolean) => startSave(async () => {
    const r = await setHrEmailAccessAction(groupId, allowed);
    if (!r.ok) { setNotice({ tone: 'danger', text: r.message }); return; }
    setView((v) => ({ ...v, hrAccess: r.data!.hrAccess }));
    setNotice({ tone: 'success', text: r.message ?? 'Saved' });
  });

  return (
    <div className="grid gap-5">
      <Card className="ec-hero overflow-hidden">
        <CardBody className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Ring done={summary.connected} total={withEmail} />
          <div className="grid flex-1 gap-3">
            <div>
              <h2 className="text-base font-semibold text-fg">{summary.connected} of {withEmail} work emails connected</h2>
              <p className="text-sm text-fg-muted">Three steps for each person: find them below, type their email password, press Connect. A green tick means SampCrew can now send their emails.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setFilter('connected')} className="ec-chip ec-chip-ok" data-testid="ec-count-connected"><CheckCircle2 className="size-3.5" /> {summary.connected} connected</button>
              <button type="button" onClick={() => setFilter('not_connected')} className="ec-chip"><Mail className="size-3.5" /> {summary.notConnected} to connect</button>
              <button type="button" onClick={() => setFilter('failed')} className="ec-chip ec-chip-bad"><AlertTriangle className="size-3.5" /> {summary.failed} need attention</button>
              <button type="button" onClick={() => setFilter('no_email')} className="ec-chip ec-chip-warn"><Users className="size-3.5" /> {summary.noEmail} without work email</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:flex-col">
            <Button variant="secondary" onClick={checkAll} loading={checking} data-testid="ec-check-all"><RefreshCw className="size-4" /> Check all</Button>
            {canAddEmployee && <Link href="/employees?create=employee" className="inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium text-fg-muted hover:bg-bg-subtle hover:text-fg"><UserPlus className="size-4" /> Add employee</Link>}
          </div>
        </CardBody>
      </Card>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <Alert tone={view.companyRoute === 'none' ? 'warning' : 'info'} title="People who are not connected">{ROUTE_TEXT[view.companyRoute]}</Alert>

      {view.canAllowHr && (
        <Card data-testid="ec-hr-access">
          <CardHeader title="Let HR Workspaces connect email" description="Switch on an HR Workspace to let its admins connect the work email of the employees they look after. The Super Workspace can always connect everyone." />
          <CardBody className="grid gap-2 sm:grid-cols-2">
            {view.hrAccess.map((g) => (
              <div key={g.groupId} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span className="text-sm text-fg">{g.name}</span>
                <Switch label={g.allowed ? 'Allowed' : 'Not allowed'} checked={g.allowed} disabled={saving} onChange={(v) => allow(g.groupId, v)} testId={`ec-allow-${g.groupId}`} />
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)} data-testid={`ec-filter-${f.key}`}
                className={cn('rounded-full px-3 py-1 text-[0.8125rem] font-medium transition-colors', filter === f.key ? 'bg-accent text-surface' : 'text-fg-muted hover:bg-bg-subtle hover:text-fg')}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {spaces.length > 1 && (
              <Select value={space} onChange={(e) => setSpace(e.target.value)} aria-label="HR Workspace" className="h-9 w-auto">
                <option value="">All workspaces</option>
                {spaces.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            )}
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search" className="h-9 pl-8" data-testid="ec-search" />
            </div>
          </div>
        </div>
        {shown.length ? (
          <ul className="divide-y divide-border" data-testid="ec-list">
            {shown.map((r) => <PersonRow key={`${r.employeeId}:${version}`} row={r} onChange={changed} />)}
          </ul>
        ) : (
          <CardBody>
            <EmptyState icon={<ShieldCheck className="size-6" />} title={rows.length ? 'Nobody here' : 'No employees yet'} description={rows.length ? 'Nobody matches this filter.' : 'Add employees with their work email, then connect them here.'} />
          </CardBody>
        )}
      </Card>
      <p className="flex items-center gap-1.5 text-xs text-fg-subtle"><ShieldCheck className="size-3.5" aria-hidden /> Passwords are encrypted and never shown again, not even to SAMPLEDGE support. Disconnect deletes the password.</p>
    </div>
  );
}
