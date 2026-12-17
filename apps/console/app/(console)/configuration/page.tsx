import type { FeatureFlowView } from '@crew/contracts';
import { EmptyState, PageHeader } from '@crew/ui';
import { Workflow } from 'lucide-react';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin, Page, TenantRow } from '@/lib/types';
import { ConfigurationView, type ConsoleRow } from './configuration-view';

export const metadata: Metadata = { title: 'Master configuration' };

const UUID = /^[0-9a-f-]{36}$/;

/**
 * Master Feature & Workspace Configuration (17 December 2026): one company at a time, every module and page from the
 * Console down to its Employee Workspaces, with the Console's names, locks, switches and archive in one place.
 */
export default async function ConfigurationPage({ searchParams }: { searchParams: Promise<{ t?: string; hr?: string }> }) {
  const sp = await searchParams;
  const [me, tenants] = await Promise.all([load<Admin>('/platform/auth/me'), load<Page<TenantRow>>('/platform/tenants?limit=200')]);
  const list = tenants.items.filter((t) => t.status !== 'closed').map((t) => ({ id: t.id, name: t.name, plan: t.plan }));
  const chosen = sp.t && UUID.test(sp.t) ? sp.t : list[0]?.id;
  const hr = sp.hr && UUID.test(sp.hr) ? sp.hr : null;
  const view = chosen ? await load<FeatureFlowView & { console: ConsoleRow[]; tenant: { id: string; name: string } }>(`/platform/configuration/${chosen}${hr ? `?hrWorkspaceId=${hr}` : ''}`) : null;
  return (
    <>
      <PageHeader title="Master Feature & Workspace Configuration"
        description="Pick a company to see every module and page on its way from the Console to its Super Workspace, HR Workspaces and Employee Workspaces. Rename or describe a module for every company, lock it, switch it for one company, archive it, or turn it on for one level everywhere at once. Records are never deleted." />
      {view ? (
        <ConfigurationView view={view} tenants={list} canEdit={hasCap(me, 'access:manage')} />
      ) : (
        <EmptyState icon={<Workflow className="size-6" aria-hidden />} title="No companies yet" description="Create a Super Workspace first; its features show here." />
      )}
    </>
  );
}
