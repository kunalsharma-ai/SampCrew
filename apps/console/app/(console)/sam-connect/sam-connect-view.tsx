'use client';
import { SAM_CONNECT_FEATURES, SAM_CONNECT_FEATURE_LABEL, SAM_CONNECT_SYNC_LABEL, type SamConnectCompanyRow, type SamConnectFeatures, type SamConnectOverview, type SamConnectPersonRow, type SamConnectSyncStatus } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Switch, Table, TBody, TD, TH, THead, TR, cn } from '@crew/ui';
import { Activity, Building2, CircleAlert, MessagesSquare, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { LocalTime } from '@/components/local-time';
import { Tile, TileRow } from '@/components/neon';
import { SamConnectChatButton } from './chat-button';
import { ConnectionCard } from './connection-card';
import { companyPeopleAction, setCompanyAllowedAction, setCompanyDisabledAction, syncAllAction, syncCompanyAction } from './actions';

const TONE: Record<SamConnectSyncStatus, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = {
  synced: 'success',
  pending: 'info',
  attention: 'warning',
  failed: 'danger',
  not_configured: 'neutral',
  disabled: 'neutral',
};
const LEVEL: Record<string, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };
const PERSON_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = { synced: 'success', failed: 'danger', deactivated: 'neutral', pending: 'info' };
const PERSON_LABEL: Record<string, string> = { synced: 'Has an account', failed: 'Failed', deactivated: 'Deactivated', pending: 'Waiting' };
type Filter = 'all' | 'problems' | 'pending' | 'disabled';

export function SamConnectView({ overview: o, canManage, canSeePeople }: { overview: SamConnectOverview; canManage: boolean; canSeePeople: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<{ company: SamConnectCompanyRow; rows: SamConnectPersonRow[] | null; error: string | null } | null>(null);
  const [eventsFor, setEventsFor] = useState<string | null>(null);
  const [features, setFeatures] = useState<{ company: SamConnectCompanyRow; allowed: SamConnectFeatures } | null>(null);

  const companies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return o.companies.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.slug.toLowerCase().includes(q)) return false;
      if (filter === 'problems') return c.syncStatus === 'failed' || c.syncStatus === 'attention';
      if (filter === 'pending') return c.syncStatus === 'pending';
      if (filter === 'disabled') return c.syncStatus === 'disabled';
      return true;
    });
  }, [o.companies, filter, query]);
  const events = eventsFor ? o.events.filter((e) => e.tenantId === eventsFor) : o.events;

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      setFlash(r.ok ? { tone: 'success', text: r.message ?? done } : { tone: 'danger', text: r.message ?? 'That did not work.' });
      router.refresh();
    });
  const syncOne = (c: SamConnectCompanyRow) =>
    start(async () => {
      const r = await syncCompanyAction(c.tenantId);
      if (r.ok && r.data) setFlash({ tone: r.data.syncStatus === 'synced' || r.data.syncStatus === 'disabled' ? 'success' : 'danger', text: `${c.name}: ${SAM_CONNECT_SYNC_LABEL[r.data.syncStatus]}${r.data.lastError ? `. ${r.data.lastError}` : '.'}` });
      else setFlash({ tone: 'danger', text: r.ok ? 'That did not work.' : r.message });
      router.refresh();
    });
  const showPeople = (c: SamConnectCompanyRow) => {
    setPeople({ company: c, rows: null, error: null });
    void companyPeopleAction(c.tenantId).then((r) => setPeople({ company: c, rows: r.ok ? (r.data ?? []) : null, error: r.ok ? null : r.message }));
  };

  const t = o.totals;
  const filters: { key: Filter; label: string; n?: number }[] = [
    { key: 'all', label: 'All', n: o.companies.length },
    { key: 'problems', label: 'Need attention', n: o.companies.filter((c) => c.syncStatus === 'failed' || c.syncStatus === 'attention').length },
    { key: 'pending', label: 'Waiting', n: o.companies.filter((c) => c.syncStatus === 'pending').length },
    { key: 'disabled', label: 'Switched off', n: o.companies.filter((c) => c.syncStatus === 'disabled').length },
  ];

  return (
    <div className="grid gap-5" data-testid="console-sam-connect">
      <ConnectionCard overview={o} canManage={canManage} />
      {!o.configured || !o.enabled ? (
        <Alert tone="info" title={o.configured ? 'SampConnect is switched off' : 'SampConnect is not set up yet'}>
          Nobody gets a SampConnect account, and SampCrew has no chat, until it is on.
        </Alert>
      ) : o.health && !o.health.ok ? (
        <Alert tone="danger" title="SampConnect does not answer as expected" data-testid="sam-connect-health">
          {o.health.detail} Checked <LocalTime value={o.health.checkedAt} relative />. Accounts are made again as soon as it answers.
        </Alert>
      ) : o.health ? (
        <Alert tone="success" title="SampConnect answers" data-testid="sam-connect-health">
          {o.health.detail} {o.url && <span className="text-fg-muted">({o.url})</span>}
        </Alert>
      ) : null}
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}

      <TileRow>
        <Tile tone="violet" icon={<Building2 className="size-4" />} label="Companies connected" value={`${t.connected} of ${t.companies}`} hint={t.companiesFailing ? `${t.companiesFailing} need attention` : 'None failing'} testId="sam-connect-companies" />
        <Tile tone="teal" icon={<Users className="size-4" />} label="Accounts made" value={t.synced} hint={`Super ${t.super} · HR ${t.hr} · Employee ${t.employee}`} testId="sam-connect-accounts" />
        <Tile tone="orange" icon={<CircleAlert className="size-4" />} label="Failed or waiting" value={t.failed + t.pending} hint={`${t.failed} failed · ${t.pending} waiting · ${t.deactivated} deactivated`} testId="sam-connect-problems" />
        <Tile tone="blue" icon={<Activity className="size-4" />} label="Last successful sync" value={o.lastSuccessAt ? <LocalTime value={o.lastSuccessAt} relative /> : 'Never'} hint="Every company's people are compared every minute" />
      </TileRow>

      <Card>
        <CardHeader
          title="Companies in SampConnect"
          description="Each company's SampConnect organization and accounts. A failed company is tried again on its own with growing gaps; Sync now tries at once."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a company" aria-label="Find a company" className="h-8 rounded-md border border-border bg-surface px-2 text-xs" />
              <nav aria-label="Show" className="flex flex-wrap gap-1">
                {filters.map((f) => (
                  <button key={f.key} type="button" onClick={() => setFilter(f.key)} className={cn('rounded-full px-3 py-1 text-xs', filter === f.key ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg')}>
                    {f.label}
                    {f.n !== undefined ? ` (${f.n})` : ''}
                  </button>
                ))}
              </nav>
              {canManage && o.configured && o.enabled && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => syncAllAction(), 'Every company is being compared with SampConnect now.')} data-testid="sam-connect-sync-all">
                  Sync all
                </Button>
              )}
            </div>
          }
        />
        {companies.length ? (
          <Table aria-label="Companies in SampConnect">
            <THead>
              <TR>
                <TH>Company</TH>
                <TH>Status</TH>
                <TH>Accounts</TH>
                <TH>Last sync</TH>
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {companies.map((c) => (
                <TR key={c.tenantId} data-testid="sam-connect-company" data-status={c.syncStatus}>
                  <TD className="text-sm">
                    <Link href={`/tenants/${c.tenantId}`} className="font-medium hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-fg-subtle">{c.connectSlug ? `SampConnect: ${c.connectSlug}` : 'No SampConnect organization yet'}</div>
                  </TD>
                  <TD className="text-sm">
                    <Badge tone={TONE[c.syncStatus]} dot>
                      {SAM_CONNECT_SYNC_LABEL[c.syncStatus]}
                    </Badge>
                    {c.lastError && c.syncStatus !== 'synced' && (
                      <div className="mt-1 max-w-xs truncate text-xs text-danger" title={c.lastError}>
                        {c.lastError}
                      </div>
                    )}
                    {c.attempts > 0 && c.nextAttemptAt && c.syncStatus === 'failed' && (
                      <div className="mt-1 text-xs text-fg-subtle">
                        Tried {c.attempts} time{c.attempts === 1 ? '' : 's'}, next <LocalTime value={c.nextAttemptAt} relative />
                      </div>
                    )}
                  </TD>
                  <TD className="text-sm tabular-nums">
                    <div>
                      {c.people.synced} made{c.people.failed ? <span className="text-danger"> · {c.people.failed} failed</span> : null}
                      {c.people.pending ? ` · ${c.people.pending} waiting` : ''}
                    </div>
                    <div className="text-xs text-fg-subtle">
                      Super {c.people.super} · HR {c.people.hr} · Employee {c.people.employee}
                      {c.people.deactivated ? ` · ${c.people.deactivated} deactivated` : ''}
                      {c.guests ? ` · ${c.guests} Console guest${c.guests === 1 ? '' : 's'}` : ''}
                    </div>
                  </TD>
                  <TD className="whitespace-nowrap text-sm">{c.lastSyncAt ? <LocalTime value={c.lastSyncAt} relative /> : '—'}</TD>
                  <TD className="text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {canSeePeople && (
                        <Button size="sm" variant="ghost" onClick={() => showPeople(c)}>
                          People
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setEventsFor(eventsFor === c.tenantId ? null : c.tenantId)}>
                        {eventsFor === c.tenantId ? 'All history' : 'History'}
                      </Button>
                      {canManage && (
                        <Button size="sm" variant="ghost" onClick={() => setFeatures({ company: c, allowed: c.allowed })} data-testid="sam-connect-features">
                          Features
                        </Button>
                      )}
                      {canManage && c.connectSlug && c.syncStatus !== 'disabled' && <SamConnectChatButton tenantId={c.tenantId} />}
                      {canManage && c.syncStatus !== 'disabled' && (
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => syncOne(c)} data-testid="sam-connect-sync">
                          Sync now
                        </Button>
                      )}
                      {canManage && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => run(() => setCompanyDisabledAction(c.tenantId, c.syncStatus !== 'disabled'), '')}
                          data-testid="sam-connect-toggle"
                        >
                          {c.syncStatus === 'disabled' ? 'Switch on' : 'Switch off'}
                        </Button>
                      )}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardBody>
            <EmptyState icon={<MessagesSquare className="size-5" />} title={o.companies.length ? 'No company matches' : 'No company yet'} description={o.companies.length ? 'Change the filter or the search.' : 'Companies appear here within a minute of SampConnect being switched on.'} />
          </CardBody>
        )}
      </Card>

      <Card>
        <CardHeader title={eventsFor ? `History: ${o.companies.find((c) => c.tenantId === eventsFor)?.name ?? 'company'}` : 'History'} description="Every call SampCrew made to SampConnect, newest first: organizations, accounts, sign-ins and sign-outs. No message content is ever sent or kept." />
        {events.length ? (
          <Table aria-label="SampConnect history">
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Company</TH>
                <TH>What</TH>
                <TH>Result</TH>
              </TR>
            </THead>
            <TBody>
              {events.map((e) => (
                <TR key={e.id} data-testid="sam-connect-event" data-ok={e.ok}>
                  <TD className="whitespace-nowrap text-sm">
                    <LocalTime value={e.at} />
                  </TD>
                  <TD className="text-sm">{e.companyName ?? 'Every company'}</TD>
                  <TD className="text-sm capitalize">{e.kind.replace(/_/g, ' ')}</TD>
                  <TD className="text-sm">
                    <Badge tone={e.ok ? 'success' : 'danger'} dot>
                      {e.ok ? 'Done' : 'Failed'}
                    </Badge>
                    <div className="mt-1 max-w-xl text-xs text-fg-muted">{e.detail}</div>
                    {e.counts && (
                      <div className="mt-0.5 text-xs text-fg-subtle">
                        {Object.entries(e.counts)
                          .filter(([, n]) => n)
                          .map(([k, n]) => `${k} ${n}`)
                          .join(' · ')}
                        {e.durationMs !== null ? ` · ${(e.durationMs / 1000).toFixed(1)} s` : ''}
                      </div>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardBody>
            <EmptyState icon={<Activity className="size-5" />} title="Nothing yet" description="Each sync and sign-in to SampConnect is listed here." />
          </CardBody>
        )}
      </Card>

      <Dialog
        open={!!features}
        onClose={() => setFeatures(null)}
        title={features ? `${features.company.name}: what SampConnect allows` : ''}
        description="What this company's people may use. Off here is off for everyone in the company, in SampCrew and in SampConnect."
      >
        {features && (
          <div className="space-y-1" data-testid="sam-connect-allowed">
            {SAM_CONNECT_FEATURES.map((f) => (
              <div key={f} className="flex items-center gap-3 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{SAM_CONNECT_FEATURE_LABEL[f].name}</div>
                  <div className="text-xs text-fg-muted">{SAM_CONNECT_FEATURE_LABEL[f].hint}</div>
                </div>
                <Switch label={SAM_CONNECT_FEATURE_LABEL[f].name} checked={features.allowed[f]} onChange={(on) => setFeatures({ ...features, allowed: { ...features.allowed, [f]: on } })} testId={`sam-connect-allowed-${f}`} />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-3">
              <Button variant="ghost" onClick={() => setFeatures(null)}>
                Cancel
              </Button>
              <Button
                disabled={pending}
                onClick={() => {
                  const f = features;
                  setFeatures(null);
                  run(() => setCompanyAllowedAction(f.company.tenantId, f.allowed), 'Saved.');
                }}
                data-testid="sam-connect-allowed-save"
              >
                Save
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!people} onClose={() => setPeople(null)} title={people ? `${people.company.name}: SampConnect accounts` : ''} description="Names, levels and where each account stands. Conversations are private to the people in them and are never shown here." size="lg">
        {people?.error ? (
          <Alert tone="danger">{people.error}</Alert>
        ) : !people?.rows ? (
          <p className="text-sm text-fg-muted">Loading…</p>
        ) : people.rows.length ? (
          <Table aria-label="Accounts">
            <THead>
              <TR>
                <TH>Person</TH>
                <TH>Level</TH>
                <TH>Account</TH>
                <TH>Last change</TH>
              </TR>
            </THead>
            <TBody>
              {people.rows.map((p) => (
                <TR key={p.membershipId} data-testid="sam-connect-person" data-status={p.status}>
                  <TD className="text-sm">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-fg-subtle">{p.email}</div>
                  </TD>
                  <TD className="text-sm">{LEVEL[p.level] ?? p.level}</TD>
                  <TD className="text-sm">
                    <Badge tone={PERSON_TONE[p.status] ?? 'neutral'} dot>
                      {PERSON_LABEL[p.status] ?? p.status}
                    </Badge>
                    {p.error && <div className="mt-1 text-xs text-danger">{p.error}</div>}
                  </TD>
                  <TD className="whitespace-nowrap text-sm">{p.syncedAt ? <LocalTime value={p.syncedAt} relative /> : '—'}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <p className="text-sm text-fg-muted">No accounts yet.</p>
        )}
      </Dialog>
    </div>
  );
}
