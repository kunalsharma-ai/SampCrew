'use client';
import type { AccessSyncEventView, AccessSyncList, AccessSyncStatus } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Table, TBody, TD, TH, THead, TR, cn } from '@crew/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { LocalTime } from '@/components/local-time';
import { retrySyncAction } from './actions';

const STATUS: Record<AccessSyncStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }> = {
  delivered: { label: 'Delivered', tone: 'success' },
  pending: { label: 'Sending', tone: 'info' },
  retrying: { label: 'Retrying', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
};

function reached(e: AccessSyncEventView): string {
  const a = e.affected;
  if (a.companies !== undefined) return `${a.companies} ${a.companies === 1 ? 'company' : 'companies'}`;
  const parts: string[] = [];
  if (e.scope === 'company') parts.push('Whole company');
  else {
    if (a.hrWorkspaces.length) parts.push(a.hrWorkspaces.map((w) => w.name).join(', '));
    if (a.central) parts.push('Central group');
  }
  if (e.status === 'delivered') parts.push(`${a.people} ${a.people === 1 ? 'person' : 'people'}`);
  return parts.join(' · ') || 'Not yet';
}

export function SyncView({ list, status, tenantId, canRetry }: { list: AccessSyncList; status: AccessSyncStatus | null; tenantId: string | null; canRetry: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const retry = (id: string) => start(async () => {
    const r = await retrySyncAction(id);
    setFlash({ tone: r.ok && r.data?.status === 'delivered' ? 'success' : 'danger', text: r.ok ? (r.data?.status === 'delivered' ? 'Delivered.' : `Still not delivered: ${r.data?.lastError ?? 'it will be tried again'}`) : r.message ?? 'Could not send it again' });
    router.refresh();
  });
  const href = (s: AccessSyncStatus | null) => `/sync?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(tenantId ? { tenantId } : {}) })}`;
  const filters: { key: AccessSyncStatus | null; label: string; n?: number }[] = [
    { key: null, label: 'All' }, { key: 'failed', label: 'Failed', n: list.counts.failed }, { key: 'retrying', label: 'Retrying', n: list.counts.retrying },
    { key: 'pending', label: 'Sending', n: list.counts.pending }, { key: 'delivered', label: 'Delivered', n: list.counts.delivered },
  ];
  return (
    <div className="grid gap-4" data-testid="console-sync-status">
      {list.counts.failed > 0 && <Alert tone="danger" title={`${list.counts.failed} change${list.counts.failed === 1 ? '' : 's'} did not reach everyone`}>The changes are saved and enforced on every request; the screens of the people they apply to were not told yet.</Alert>}
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <Card>
        <CardHeader
          title={tenantId ? 'Changes for this company' : 'Changes across companies'}
          description="Last 30 days counted; newest first."
          action={(
            <nav aria-label="Status" className="flex flex-wrap gap-1">
              {filters.map((f) => (
                <Link key={f.label} href={href(f.key)} className={cn('rounded-full px-3 py-1 text-xs', status === f.key ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg')}>
                  {f.label}{f.n !== undefined ? ` (${f.n})` : ''}
                </Link>
              ))}
              {tenantId && <Link href={`/sync${status ? `?status=${status}` : ''}`} className="rounded-full px-3 py-1 text-xs text-fg-muted hover:text-fg">All companies</Link>}
            </nav>
          )}
        />
        {list.items.length ? (
          <Table aria-label="Sync status">
            <THead><TR><TH>When</TH><TH>Company</TH><TH>Who</TH><TH>What changed</TH><TH>Reached</TH><TH>Status</TH>{canRetry && <TH><span className="sr-only">Actions</span></TH>}</TR></THead>
            <TBody>
              {list.items.map((e) => (
                <TR key={e.id} data-testid="sync-row" data-status={e.status}>
                  <TD className="whitespace-nowrap text-sm"><LocalTime value={e.createdAt} /></TD>
                  <TD className="text-sm">{e.tenantId ? <Link href={`/sync?tenantId=${e.tenantId}`} className="hover:underline">{e.tenantName ?? 'Company'}</Link> : 'Every company'}</TD>
                  <TD className="text-sm"><div>{e.actorLabel ?? e.levelLabel}</div><div className="text-xs text-fg-subtle">{e.levelLabel}</div></TD>
                  <TD className="text-sm">{e.areas.join(', ')}</TD>
                  <TD className="text-sm">{reached(e)}</TD>
                  <TD className="text-sm">
                    <Badge tone={STATUS[e.status].tone} dot>{STATUS[e.status].label}</Badge>
                    {e.status !== 'delivered' && e.attempts > 0 && <div className="mt-1 text-xs text-fg-subtle">Tried {e.attempts} time{e.attempts === 1 ? '' : 's'}</div>}
                    {e.lastError && e.status !== 'delivered' && <div className="mt-1 max-w-xs truncate text-xs text-danger" title={e.lastError}>{e.lastError}</div>}
                  </TD>
                  {canRetry && <TD className="text-right">{(e.status === 'failed' || e.status === 'retrying') && <Button size="sm" variant="secondary" disabled={pending} onClick={() => retry(e.id)}>Send again</Button>}</TD>}
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardBody><EmptyState title="No changes here" description="Changes show here as soon as they are made." /></CardBody>
        )}
      </Card>
    </div>
  );
}
