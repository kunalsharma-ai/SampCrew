import { PageHeader } from '@crew/ui';
import { ACCESS_SYNC_STATUSES, type AccessSyncList, type AccessSyncStatus } from '@crew/contracts';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { SyncView } from './sync-view';

export const metadata: Metadata = { title: 'Sync status' };

/**
 * Settings > Sync status. Every change to what people may use (Console Admin, Super Workspace, HR Workspace), who made
 * it, when, which HR Workspaces and how many people it reached, and whether it was delivered. A delivery that failed is
 * retried on its own and can be sent again here by the Super Workspace. HR Workspace people see company-wide changes
 * and those that reached their own HR Workspaces.
 */
export default async function SyncStatusPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = (ACCESS_SYNC_STATUSES as readonly string[]).includes(sp.status ?? '') ? (sp.status as AccessSyncStatus) : undefined;
  const [me, list] = await Promise.all([
    load<Me>('/me'),
    load<AccessSyncList>(`/access/sync?${new URLSearchParams({ limit: '100', ...(status ? { status } : {}) })}`),
  ]);
  return (
    <>
      <PageHeader
        eyebrow={<Link href="/settings" className="hover:underline">Settings</Link>}
        title="Sync status"
        description="Each change to features, permissions, forms and settings, and how it reached the HR Workspaces and Employee Workspaces below. Changes apply on the next request; open screens reload on their own."
      />
      <SyncView list={list} status={status ?? null} canRetry={can(me, 'hierarchy:manage')} />
    </>
  );
}
