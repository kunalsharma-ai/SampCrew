import type { HubConnectionView, HubLogView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import { ConnStatus, ProviderTile } from '../../hub-parts';
import type { HubCatalogue } from '../../hub-view';
import { ConnectionDetail } from './connection-detail';

export const metadata: Metadata = { title: 'Integration' };

export default async function ConnectionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const [c, logs, catalogue, spaces] = await Promise.all([
    load<HubConnectionView>(`/integration-hub/connections/${id}`),
    load<HubLogView[]>(`/integration-hub/activity?connectionId=${id}`),
    load<HubCatalogue>('/integration-hub/catalogue'),
    loadOptional<{ items: { id: string; name: string }[] }>('/hr-workspaces?status=active'),
  ]);
  const item = catalogue.items.find((i) => i.key === c.provider) ?? null;
  return (
    <>
      <PageHeader
        eyebrow={<Link href="/settings/integrations" className="hover:underline">API & Integrations</Link>}
        title={<span className="flex items-center gap-3"><ProviderTile name={c.providerName} category={c.category} size={36} /> {c.name} <ConnStatus status={c.status} /></span>}
        description={`${c.providerName}${c.createdBy ? ` · connected by ${c.createdBy}` : ''}`}
      />
      <ConnectionDetail connection={c} logs={logs} item={item} workspaces={(spaces?.items ?? []).map((w) => ({ id: w.id, name: w.name }))} justMade={sp.new === '1'} />
    </>
  );
}
