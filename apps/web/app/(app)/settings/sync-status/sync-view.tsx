'use client';
import type { AccessSyncEventView, AccessSyncList, AccessSyncStatus } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Table, TBody, TD, TH, THead, TR, cn } from '@crew/ui';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { useRefreshOn } from '@/components/live';
import { retrySyncAction } from './actions';

const STATUS: Record<AccessSyncStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'info' }> = {
  delivered: { label: 'Delivered', tone: 'success' },
  pending: { label: 'Sending', tone: 'info' },
  retrying: { label: 'Retrying', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
};

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
}

/** A time in the viewer's own zone: a fixed UTC form on the server and first render, local after hydration (#418). */
function When({ iso }: { iso: string | null }) {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => setLocal(when(iso)), [iso]);
  return <time dateTime={iso ?? undefined}>{local ?? (iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : '')}</time>;
}

/** Which workspaces a change reached, in level names. */
export function reachedText(e: AccessSyncEventView): string {
  const a = e.affected;
  if (a.companies !== undefined) return `${a.companies} ${a.companies === 1 ? 'company' : 'companies'}`;
  const parts: string[] = [];
  if (e.scope === 'company') parts.push('Whole company');
  else {
    if (a.hrWorkspaces.length) parts.push(a.hrWorkspaces.map((w) => w.name).join(', '));
    if (a.central) parts.push('Central group');
  }
  if (e.status === 'delivered') parts.push(`${a.people} ${a.people === 1 ? 'person' : 'people'}`);
  return parts.join(' · ') || 'No one yet';
}

export function SyncView({ list, status, canRetry }: { list: AccessSyncList; status: AccessSyncStatus | null; canRetry: boolean }) {
  const router = useRouter();
  // New changes and deliveries show without reloading.
  useRefreshOn(['access.changed']);
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const retry = (id: string) => start(async () => {
    const r = await retrySyncAction(id);
    setFlash({ tone: r.ok && r.data?.status === 'delivered' ? 'success' : 'danger', text: r.ok ? (r.data?.status === 'delivered' ? 'Delivered.' : `Still not delivered: ${r.data?.lastError ?? 'it will be tried again'}`) : r.message ?? 'Could not send it again' });
    router.refresh();
  });
  const problems = list.counts.failed + list.counts.retrying;
  const filters: { key: AccessSyncStatus | null; label: string; n?: number }[] = [
    { key: null, label: 'All' }, { key: 'failed', label: 'Failed', n: list.counts.failed }, { key: 'retrying', label: 'Retrying', n: list.counts.retrying },
    { key: 'pending', label: 'Sending', n: list.counts.pending }, { key: 'delivered', label: 'Delivered', n: list.counts.delivered },
  ];
  return (
    <div className="grid gap-4" data-testid="sync-status">
      {problems > 0 ? (
        <Alert tone={list.counts.failed ? 'danger' : 'warning'} title={list.counts.failed ? `${list.counts.failed} change${list.counts.failed === 1 ? '' : 's'} did not reach everyone` : 'Some changes are being sent again'}>
          The change itself is saved and the server already applies it to every request. Open screens of the people below were not told yet; SampCrew keeps trying{canRetry ? ', or press Send again' : ''}.
        </Alert>
      ) : (
        <Alert tone="success" title="Everything is in sync">Every change of the last 30 days reached the workspaces it applies to.</Alert>
      )}
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <Card>
        <CardHeader
          title="Changes to features and permissions"
          description={`Access version ${list.version ?? 0}. Each delivered change raises it by one; phones reload their access when it moves.`}
          action={(
            <nav aria-label="Status" className="flex flex-wrap gap-1">
              {filters.map((f) => (
                <Link key={f.label} href={f.key ? `/settings/sync-status?status=${f.key}` : '/settings/sync-status'}
                  className={cn('rounded-full px-3 py-1 text-xs', status === f.key ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg')}>
                  {f.label}{f.n !== undefined ? ` (${f.n})` : ''}
                </Link>
              ))}
            </nav>
          )}
        />
        {list.items.length ? (
          <Table aria-label="Sync status">
            <THead>
              <TR><TH>When</TH><TH>Who</TH><TH>What changed</TH><TH>Reached</TH><TH>Status</TH>{canRetry && <TH><span className="sr-only">Actions</span></TH>}</TR>
            </THead>
            <TBody>
              {list.items.map((e) => (
                <TR key={e.id} data-testid="sync-row" data-status={e.status}>
                  <TD className="whitespace-nowrap text-sm"><When iso={e.createdAt} /></TD>
                  <TD className="text-sm">
                    <div>{e.actorLabel ?? e.levelLabel}</div>
                    <div className="text-xs text-fg-subtle">{e.levelLabel}</div>
                  </TD>
                  <TD className="text-sm">{e.areas.join(', ')}</TD>
                  <TD className="text-sm" data-testid="sync-reached">{reachedText(e)}</TD>
                  <TD className="text-sm">
                    <Badge tone={STATUS[e.status].tone} dot>{STATUS[e.status].label}</Badge>
                    {e.status !== 'delivered' && e.attempts > 0 && <div className="mt-1 text-xs text-fg-subtle">Tried {e.attempts} time{e.attempts === 1 ? '' : 's'}{e.nextAttemptAt && e.status === 'retrying' ? <>, next at <When iso={e.nextAttemptAt} /></> : ''}</div>}
                    {e.lastError && e.status !== 'delivered' && <div className="mt-1 max-w-xs truncate text-xs text-danger" title={e.lastError}>{e.lastError}</div>}
                  </TD>
                  {canRetry && (
                    <TD className="text-right">
                      {(e.status === 'failed' || e.status === 'retrying') && <Button size="sm" variant="secondary" disabled={pending} onClick={() => retry(e.id)} data-testid="sync-retry">Send again</Button>}
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardBody><EmptyState title="No changes here" description="Changes to features, permissions, forms and settings show here as soon as they are made." /></CardBody>
        )}
      </Card>
    </div>
  );
}
