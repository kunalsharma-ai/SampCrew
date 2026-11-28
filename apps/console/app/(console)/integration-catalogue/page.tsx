import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { CatalogueView, type ConsoleHubCatalogue } from './catalogue-view';

export const metadata: Metadata = { title: 'Integration catalogue' };

export default async function IntegrationCataloguePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab }, me, data] = await Promise.all([searchParams, load<Admin>('/platform/auth/me'), load<ConsoleHubCatalogue>('/platform/integration-catalogue')]);
  return (
    <>
      <PageHeader
        title="Integration catalogue"
        description="What companies may connect in their API & Integrations, by plan and add-on, with limits. Each company's Super Workspace connects and manages its own; the Console never sees, enters or switches on a company's connection."
      />
      <CatalogueView data={data} canManage={hasCap(me, 'plans:manage')} initialTab={tab === 'plans' || tab === 'new' ? tab : 'catalogue'} />
    </>
  );
}
