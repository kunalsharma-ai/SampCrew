import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { WorkspaceTabs } from '@/components/neon';
import { load } from '@/lib/api';
import { capsOf, hasCap } from '@/lib/caps';
import type { Admin, TenantDetail } from '@/lib/types';
import { CompanyIntegrations, type CompanyHub } from './company-integrations';

export const metadata: Metadata = { title: 'Company integrations' };

export default async function TenantIntegrationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, t, data] = await Promise.all([load<Admin>('/platform/auth/me'), load<TenantDetail>(`/platform/tenants/${id}`), load<CompanyHub>(`/platform/integration-catalogue/companies/${id}`)]);
  return (
    <>
      <PageHeader
        eyebrow={<><Link href="/tenants" className="hover:underline">Workspaces</Link> / <Link href={`/tenants/${id}`} className="hover:underline">{t.name}</Link></>}
        title="Integrations"
        description="What this company may connect, its limits and its usage. Its Super Workspace connects and manages its own integrations; their keys and settings are never shown here."
      />
      <WorkspaceTabs tenantId={id} current="integrations" caps={capsOf(me)} />
      <CompanyIntegrations data={data} canManage={hasCap(me, 'access:manage')} />
    </>
  );
}
