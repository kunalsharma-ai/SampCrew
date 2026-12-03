'use client';
import type { CommAccessView, CommAccountView, CommDelegationKey, CommDelegationView, CommPersonOption, CommScope, MailPermission, MailPreset } from '@crew/contracts';
import { COMM_DELEGATION_INFO, COMM_DELEGATION_KEYS, MAIL_PERMISSION_INFO, MAIL_PERMISSIONS, MAILBOX_PRESET_INFO, MAILBOX_PRESETS, effectiveMailPermissions, presetOf } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Input, Select, Switch, cn } from '@crew/ui';
import { ChevronDown, Lock, Mail, Pause, Play, Search, ShieldOff, Star, Trash2, UserPlus, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { useDeleteRetry } from '@/components/delete-guard';
import { accountStatusAction, bulkGrantAction, deleteAccountAction, grantAccessAction, revokeAccessAction, searchPeopleAction, setAllocationsAction, setDelegationAction } from './actions';
import { HealthBadge, Problems } from './ui';

const LEVEL_TONE = { super: 'accent', hr: 'info', employee: 'neutral' } as const;

/** Choose a preset or tick each permission; Read-Only wins over everything ticked. */
function PermissionPicker({ permissions, readOnly, onChange, disabled }: { permissions: MailPermission[]; readOnly: boolean; onChange: (p: MailPermission[], readOnly: boolean) => void; disabled?: boolean }) {
  const preset = presetOf(permissions, readOnly);
  const eff = new Set(effectiveMailPermissions(permissions, readOnly));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={preset}
          disabled={disabled}
          aria-label="Access preset"
          data-testid="access-preset"
          onChange={(e) => {
            const k = e.target.value as MailPreset;
            if (k === 'custom') return;
            const p = MAILBOX_PRESET_INFO[k];
            onChange([...p.permissions], p.readOnly);
          }}
          className="w-56"
        >
          {MAILBOX_PRESETS.map((k) => <option key={k} value={k}>{k === 'custom' ? 'Custom' : MAILBOX_PRESET_INFO[k].label}</option>)}
        </Select>
        <Switch checked={readOnly} onChange={(v) => onChange(permissions, v)} label="Read-Only Email Access" disabled={disabled} testId="access-readonly" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {MAIL_PERMISSIONS.map((p) => {
          const ticked = permissions.includes(p);
          const blocked = readOnly && ticked && !eff.has(p);
          return (
            <label key={p} title={MAIL_PERMISSION_INFO[p].description} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', eff.has(p) ? 'border-accent/40 bg-accent-subtle text-accent' : 'border-border text-fg-muted', blocked && 'line-through opacity-60', disabled && 'cursor-not-allowed opacity-60')}>
              <input
                type="checkbox"
                className="size-3.5 accent-[var(--color-accent)]"
                checked={ticked}
                disabled={disabled}
                data-testid={`perm-${p}`}
                onChange={(e) => onChange(e.target.checked ? [...permissions, p] : permissions.filter((x) => x !== p), readOnly)}
              />
              {MAIL_PERMISSION_INFO[p].label}
            </label>
          );
        })}
      </div>
      {readOnly && <p className="text-xs text-fg-muted"><Lock className="mr-1 inline size-3" aria-hidden />Read-Only: only viewing, reading, Sent items, tracking and attachment downloads work, whatever else is ticked. The server refuses the rest.</p>}
    </div>
  );
}

function AccessRow({ account, a }: { account: CommAccountView; a: CommAccessView }) {
  const router = useRouter();
  const [perms, setPerms] = useState<MailPermission[]>(a.permissions);
  const [readOnly, setReadOnly] = useState(a.readOnly);
  const [def, setDef] = useState(a.isDefaultSender);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const dirty = perms.join() !== a.permissions.join() || readOnly !== a.readOnly || def !== a.isDefaultSender;
  const save = () => start(async () => {
    const r = await grantAccessAction(account.id, a.membershipId, { permissions: perms, readOnly, isDefaultSender: def });
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
    router.refresh();
  });
  const revoke = () => start(async () => {
    const r = await revokeAccessAction(account.id, a.membershipId);
    setMsg(r.ok ? { ok: true, text: 'Access removed.' } : { ok: false, text: r.message });
    router.refresh();
  });
  return (
    <li className="space-y-2 py-3" data-testid="access-row" data-member={a.membershipId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="font-medium">{a.name}</span> <Badge tone={LEVEL_TONE[a.level]}>{a.levelLabel}</Badge>
          {a.readOnly && <Badge tone="warning" className="ml-1">Read-only</Badge>}
          {a.isDefaultSender && <Badge tone="accent" className="ml-1"><Star className="size-3" aria-hidden /> Sends from here</Badge>}
          <p className="text-xs text-fg-muted">{a.email ?? 'no email'}{a.workspace ? ` · ${a.workspace}` : ''}{a.grantedBy ? ` · given by ${a.grantedBy}` : ''}</p>
        </div>
        {a.canChange && (
          <div className="flex gap-1.5">
            <Button size="sm" disabled={!dirty} loading={busy} onClick={save} data-testid="access-save">Save</Button>
            <Button size="sm" variant="ghost" onClick={revoke} data-testid="access-revoke"><ShieldOff className="size-3.5" aria-hidden /> Revoke</Button>
          </div>
        )}
      </div>
      <PermissionPicker permissions={perms} readOnly={readOnly} disabled={!a.canChange} onChange={(p, r) => { setPerms(p); setReadOnly(r); }} />
      {a.canChange && <Switch checked={def} onChange={setDef} label="This person’s own emails (approved requests and such) go out from this account" />}
      {msg && <p className={msg.ok ? 'text-xs text-success' : 'text-xs text-danger'} role="status">{msg.text}</p>}
    </li>
  );
}

/** Give access: search people (only those the caller may give it to), pick one or several, choose what they may do. */
function AddPeople({ account }: { account: CommAccountView }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<CommPersonOption[]>([]);
  const [picked, setPicked] = useState<CommPersonOption[]>([]);
  const [perms, setPerms] = useState<MailPermission[]>([...MAILBOX_PRESET_INFO.read_only.permissions]);
  const [readOnly, setReadOnly] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const has = new Set(account.access.filter((a) => a.status === 'active').map((a) => a.membershipId));
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await searchPeopleAction(q);
      if (r.ok) setFound((r.data ?? []).filter((p) => !has.has(p.membershipId)));
    }, 250);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const give = () => start(async () => {
    setMsg(null);
    const r = picked.length === 1
      ? await grantAccessAction(account.id, picked[0]!.membershipId, { permissions: perms, readOnly, isDefaultSender: false })
      : await bulkGrantAction(account.id, picked.map((p) => p.membershipId), perms, readOnly);
    setMsg(r.ok ? { ok: true, text: r.message ?? 'Access given.' } : { ok: false, text: r.message });
    if (r.ok) setPicked([]);
    router.refresh();
  });
  return (
    <div className="space-y-3 rounded-xl border border-dashed border-border p-3" data-testid="access-add">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-fg-subtle" aria-hidden />
        <Input className="pl-8" placeholder="Find people by name or email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find people" data-testid="access-search" />
      </div>
      {found.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-lg border border-border">
          {found.slice(0, 30).map((p) => {
            const on = picked.some((x) => x.membershipId === p.membershipId);
            return (
              <li key={p.membershipId}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-bg-subtle">
                  <input type="checkbox" checked={on} data-testid="access-pick" data-email={p.email ?? ''} onChange={() => setPicked((x) => (on ? x.filter((y) => y.membershipId !== p.membershipId) : [...x, p]))} />
                  <span className="truncate">{p.name}</span>
                  <Badge tone={LEVEL_TONE[p.level]}>{p.levelLabel}</Badge>
                  <span className="truncate text-xs text-fg-muted">{p.email}{p.workspace ? ` · ${p.workspace}` : ''}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <PermissionPicker permissions={perms} readOnly={readOnly} onChange={(p, r) => { setPerms(p); setReadOnly(r); }} />
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!picked.length} loading={busy} onClick={give} data-testid="access-give"><UserPlus className="size-3.5" aria-hidden /> Give access{picked.length > 1 ? ` to ${picked.length} people` : ''}</Button>
        {msg && <span className={msg.ok ? 'text-xs text-success' : 'text-xs text-danger'} role="status">{msg.text}</span>}
      </div>
    </div>
  );
}

function AccessEditor({ account }: { account: CommAccountView }) {
  const active = account.access.filter((a) => a.status === 'active');
  return (
    <div className="space-y-3">
      {active.length === 0 ? <p className="text-sm text-fg-muted">Nobody has access yet.</p> : <ul className="divide-y divide-border">{active.map((a) => <AccessRow key={a.id} account={account} a={a} />)}</ul>}
      {account.canAssign && account.status === 'active' && <AddPeople account={account} />}
    </div>
  );
}

function AccountCard({ a, open: initiallyOpen }: { a: CommAccountView; open: boolean }) {
  const router = useRouter();
  const retryDelete = useDeleteRetry();
  const [open, setOpen] = useState(initiallyOpen);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const people = a.access.filter((x) => x.status === 'active');
  const status = (s: 'active' | 'disabled' | 'suspended') => start(async () => {
    const r = await accountStatusAction(a.id, s);
    setMsg(r.ok ? null : r.message);
    router.refresh();
  });
  const remove = () => start(async () => {
    const r = await retryDelete(() => deleteAccountAction(a.id, true), a.email);
    setMsg(r.ok ? null : r.message);
    router.refresh();
  });
  return (
    <Card data-testid="account-card" data-email={a.email}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-subtle text-accent"><Mail className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{a.email}</span>
              <HealthBadge status={a.status} health={a.problems.length ? 'failed' : 'ok'} testId="account-health" />
              <Badge tone="neutral">{a.sharing === 'private' ? 'Private' : 'Shared'}</Badge>
            </div>
            <p className="text-sm text-fg-muted">{a.name}{a.displayName ? ` · sends as ${a.displayName}` : ''} · {a.providerName} · managed by {a.ownerGroupName}</p>
            <p className="text-xs text-fg-subtle">
              Sending {a.smtp ? (a.smtp.status === 'active' ? (a.smtp.health === 'failed' ? 'failing' : 'on') : 'off') : 'not set up'}{a.smtp?.isDefault ? ' (company default)' : ''} · Receiving {a.imap ? (a.imap.status === 'active' ? 'on' : 'off') : 'not set up'} · workspaces: {a.groups.map((g) => g.name).join(', ') || 'none'} · {people.length} {people.length === 1 ? 'person' : 'people'}
            </p>
            <p className="text-xs text-fg-subtle">{a.capabilities.note} Read receipts and open tracking: not available.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Link href={`/mail?account=${a.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[0.8125rem] hover:bg-bg-subtle">Open mailbox</Link>
          {a.canEdit && (a.status === 'active'
            ? <>
              <Button size="sm" variant="ghost" loading={busy} onClick={() => status('disabled')} data-testid="account-deactivate"><Pause className="size-3.5" aria-hidden /> Deactivate</Button>
              <Button size="sm" variant="ghost" onClick={() => status('suspended')}>Suspend</Button>
            </>
            : <Button size="sm" variant="ghost" loading={busy} onClick={() => status('active')} data-testid="account-activate"><Play className="size-3.5" aria-hidden /> Activate</Button>)}
          {a.canEdit && <Button size="sm" variant="ghost" aria-label={`Delete ${a.email}`} onClick={remove}><Trash2 className="size-3.5" aria-hidden /></Button>}
          <Button size="sm" variant="secondary" onClick={() => setOpen((x) => !x)} aria-expanded={open} data-testid="account-access-toggle"><Users className="size-3.5" aria-hidden /> Access <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden /></Button>
        </div>
      </div>
      {(a.problems.length > 0 || msg) && (
        <div className="space-y-2 px-4 pb-3">
          <Problems problems={a.problems} />
          {msg && <Alert tone="danger">{msg}</Alert>}
        </div>
      )}
      {open && <div className="border-t border-border p-4"><AccessEditor account={a} /></div>}
    </Card>
  );
}

export function AccountsTab({ accounts, scope, focus }: { accounts: CommAccountView[]; scope: CommScope; focus: string | null }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const shown = useMemo(() => accounts.filter((a) => (status === 'all' || (status === 'attention' ? a.problems.length > 0 : a.status === status)) && (!q || `${a.email} ${a.name}`.toLowerCase().includes(q.toLowerCase()))), [accounts, q, status]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Find an account" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find an account" />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">All accounts</option><option value="active">Active</option><option value="disabled">Inactive</option><option value="suspended">Suspended</option><option value="attention">Needs attention</option>
        </Select>
      </div>
      {scope.level === 'hr' && <Alert tone="info">You see the accounts your HR Workspace manages or was allocated. Other HR Workspaces&rsquo; accounts are not shown.</Alert>}
      {shown.length === 0 ? (
        <EmptyState icon={<Mail className="size-6" aria-hidden />} title="No email accounts" description="Connect one with the wizard: it sets up sending, receiving, workspaces and people in one go." />
      ) : (
        <div className="space-y-3">{shown.map((a) => <AccountCard key={a.id} a={a} open={a.id === focus} />)}</div>
      )}
    </div>
  );
}

function AllocationRow({ a, groups }: { a: CommAccountView; groups: { id: string; name: string }[] }) {
  const router = useRouter();
  const [sel, setSel] = useState<string[]>(a.groups.map((g) => g.id));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const dirty = [...sel].sort().join() !== a.groups.map((g) => g.id).sort().join();
  return (
    <tr className="border-b border-border" data-testid="allocation-row" data-email={a.email}>
      <td className="px-3 py-2 text-sm"><div className="font-medium">{a.email}</div><div className="text-xs text-fg-muted">managed by {a.ownerGroupName}</div></td>
      {groups.map((g) => (
        <td key={g.id} className="px-3 py-2 text-center">
          <input
            type="checkbox"
            aria-label={`${a.email} for ${g.name}`}
            data-testid={`alloc-${g.id}`}
            checked={sel.includes(g.id) || g.id === a.ownerGroup}
            disabled={g.id === a.ownerGroup}
            onChange={(e) => setSel((x) => (e.target.checked ? [...x, g.id] : x.filter((y) => y !== g.id)))}
          />
        </td>
      ))}
      <td className="px-3 py-2 text-right">
        <Button size="sm" disabled={!dirty} loading={busy} data-testid="alloc-save" onClick={() => start(async () => {
          const r = await setAllocationsAction(a.id, sel.filter((g) => g !== a.ownerGroup));
          setMsg(r.ok ? null : r.message);
          router.refresh();
        })}>Save</Button>
        {msg && <p className="text-xs text-danger">{msg}</p>}
      </td>
    </tr>
  );
}

export function AllocationTab({ accounts, scope }: { accounts: CommAccountView[]; scope: CommScope }) {
  const groups = scope.groupChoices;
  return (
    <Card>
      <CardHeader title="Workspace allocation" description="Which workspaces may use each account. An HR Workspace gives its people access only to accounts allocated to it; taking a workspace away does not delete anyone’s access history." />
      <CardBody className="overflow-x-auto p-0">
        {accounts.length === 0 ? <p className="p-5 text-sm text-fg-muted">No accounts yet.</p> : (
          <table className="w-full min-w-[40rem]">
            <thead><tr className="border-b border-border text-left text-xs text-fg-muted"><th className="px-3 py-2 font-medium">Account</th>{groups.map((g) => <th key={g.id} className="px-3 py-2 text-center font-medium">{g.name}</th>)}<th /></tr></thead>
            <tbody>{accounts.map((a) => <AllocationRow key={a.id} a={a} groups={groups} />)}</tbody>
          </table>
        )}
      </CardBody>
    </Card>
  );
}

function DelegationRow({ d }: { d: CommDelegationView }) {
  const router = useRouter();
  const [v, setV] = useState<Record<CommDelegationKey, boolean>>(() => Object.fromEntries(COMM_DELEGATION_KEYS.map((k) => [k, d[k]])) as Record<CommDelegationKey, boolean>);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const flip = (k: CommDelegationKey, on: boolean) => {
    const next = { ...v, [k]: on };
    setV(next);
    start(async () => {
      const r = await setDelegationAction({ groupId: d.groupId, ...next });
      setMsg(r.ok ? null : r.message);
      router.refresh();
    });
  };
  return (
    <tr className="border-b border-border" data-testid="delegation-row" data-group={d.groupId}>
      <td className="px-3 py-2 text-sm"><div className="font-medium">{d.name}</div><div className="text-xs text-fg-muted">{d.people} HR people · {d.accounts} accounts{d.updatedBy ? ` · changed by ${d.updatedBy}` : ''}</div>{msg && <p className="text-xs text-danger">{msg}</p>}</td>
      {COMM_DELEGATION_KEYS.map((k) => (
        <td key={k} className="px-3 py-2 text-center">
          <Switch checked={v[k]} onChange={(on) => flip(k, on)} label={`${COMM_DELEGATION_INFO[k].label} for ${d.name}`} disabled={busy} testId={`deleg-${k}`} className="justify-center [&>span:last-child]:sr-only" />
        </td>
      ))}
    </tr>
  );
}

export function PermissionsTab({ accounts, delegations, scope }: { accounts: CommAccountView[]; delegations: CommDelegationView[] | null; scope: CommScope }) {
  const assignable = accounts.filter((a) => a.canAssign || a.access.some((x) => x.canChange));
  return (
    <div className="space-y-5">
      {delegations && (
        <Card>
          <CardHeader title="What each HR Workspace may do" description="The Super Workspace decides, one switch at a time. An HR Workspace never sees another HR Workspace’s accounts or settings." />
          <CardBody className="overflow-x-auto p-0">
            <table className="w-full min-w-[52rem]">
              <thead>
                <tr className="border-b border-border text-left text-xs text-fg-muted">
                  <th className="px-3 py-2 font-medium">HR Workspace</th>
                  {COMM_DELEGATION_KEYS.map((k) => <th key={k} className="px-3 py-2 text-center font-medium" title={COMM_DELEGATION_INFO[k].description}>{COMM_DELEGATION_INFO[k].label}</th>)}
                </tr>
              </thead>
              <tbody>{delegations.map((d) => <DelegationRow key={d.groupId} d={d} />)}</tbody>
            </table>
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader title="Who may use each account" description="Per person and per account: a preset or a custom set of permissions, Read-Only Email Access, and the account their own emails go out from." />
        <CardBody>
          {scope.level === 'hr' && <p className="mb-3 text-xs text-fg-muted">You can give access only to Employee Workspace people of your HR Workspace, and only to accounts allocated to it.</p>}
          {assignable.length === 0 ? <p className="text-sm text-fg-muted">No accounts you can assign yet.</p> : (
            <div className="space-y-4">
              {assignable.map((a) => (
                <details key={a.id} className="group rounded-xl border border-border" data-testid="perm-account" data-email={a.email}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3">
                    <span className="font-medium">{a.email}</span>
                    <span className="text-xs text-fg-muted">{a.access.filter((x) => x.status === 'active').length} people · {a.groups.map((g) => g.name).join(', ')}</span>
                  </summary>
                  <div className="border-t border-border p-4"><AccessEditor account={a} /></div>
                </details>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
