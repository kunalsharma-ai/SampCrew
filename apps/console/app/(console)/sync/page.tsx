import { ACCESS_SYNC_STATUSES, type AccessSyncList, type AccessSyncStatus } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { SyncView } from './sync-view';

export const metadata: Metadata = { title: 'Sync status' };

/**
 * Console > Sync status: every change to what people may use, across all companies, and whether it reached the Super
 * Workspace, HR Workspaces and Employee Workspaces below it. Failed deliveries first, with Send again.
 */
export default async function SyncPage({ searchParams }: { searchParams: Promise<{ status?: string; tenantId?: string }> }) {
  const sp = await searchParams;
  const status = (ACCESS_SYNC_STATUSES as readonly string[]).includes(sp.status ?? '') ? (sp.status as AccessSyncStatus) : undefined;
  const tenantId = sp.tenantId && /^[0-9a-f-]{36}$/.test(sp.tenantId) ? sp.tenantId : undefined;
  const [me, list] = await Promise.all([
    load<Admin>('/platform/auth/me'),
    load<AccessSyncList>(`/platform/access-sync?${new URLSearchParams({ limit: '100', ...(status ? { status } : {}), ...(tenantId ? { tenantId } : {}) })}`),
  ]);
  return (
    <>
      <PageHeader
        title="Sync status"
        description="Each change to features, plans, permissions and settings, made here or in a Super Workspace or HR Workspace, and how it reached the levels below. A failed delivery is retried on its own with growing gaps; the change itself already applies to every request."
      />
      <SyncView list={list} status={status ?? null} tenantId={tenantId ?? null} canRetry={hasCap(me, 'access:manage')} />
    </>
  );
}
