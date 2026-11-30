import type { HubConnectionView, HubLogView } from '@crew/contracts';
import { Badge, Card, CardBody, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import { type HubCatalogue, type HubUsage, HubView } from './hub-view';
import type { IntegrationsCatalogue } from './types';

export const metadata: Metadata = { title: 'API & Integrations' };

const TABS = ['connected', 'browse', 'activity', 'usage', 'developer'] as const;

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ tab?: string; connect?: string }> }) {
  const sp = await searchParams;
  const [catalogue, connections, activity, usage, spaces, legacy] = await Promise.all([
    load<HubCatalogue>('/integration-hub/catalogue'),
    load<HubConnectionView[]>('/integration-hub/connections'),
    load<HubLogView[]>('/integration-hub/activity'),
    load<HubUsage>('/integration-hub/usage'),
    loadOptional<{ items: { id: string; name: string }[] }>('/hr-workspaces?status=active'),
    // Services SAMPLEDGE runs for every company (Claude AI default, email fallback, push...): shown on or off only.
    loadOptional<IntegrationsCatalogue>('/integrations/catalogue'),
  ]);
  const tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as (typeof TABS)[number]) : sp.connect ? 'browse' : 'connected';
  const apiBase = (process.env.CREW_PUBLIC_API_URL ?? process.env.CREW_API_URL ?? '').replace(/\/+$/, '');
  return (
    <>
      <PageHeader
        title="API & Integrations"
        description="Connect your company's own systems: chat, CRM, payroll, storage, AI and more. Only the Super Workspace connects and manages them; you choose which HR Workspaces and whether Employee Workspace may use each one, and nobody else ever sees a key."
      />
      <HubView catalogue={catalogue} connections={connections} activity={activity} usage={usage} workspaces={(spaces?.items ?? []).map((w) => ({ id: w.id, name: w.name }))} initialTab={tab} connectKey={sp.connect ?? null} apiBase={apiBase} />
      {legacy && (
        <section className="mt-10">
          <h2 className="mb-1 text-sm font-semibold text-fg">Provided by SAMPLEDGE</h2>
          <p className="mb-3 text-[0.8125rem] text-fg-muted">Services SampCrew runs for every company, connected by SAMPLEDGE. There is nothing to set up; this shows which are on. Your own connections above (for example your own Claude key) take over where they exist.</p>
          <div className="grid gap-4 md:grid-cols-3" data-testid="platform-services">
            {legacy.platformServices.map((s) => (
              <Card key={s.key} data-testid={`platform-${s.key}`}>
                <CardBody className="pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[0.9375rem] font-semibold text-fg">{s.name}</h3>
                    <Badge tone={s.on ? 'success' : 'neutral'} dot>{s.on ? 'On' : 'Off'}</Badge>
                  </div>
                  <p className="mt-1 text-[0.8125rem] text-fg-muted">{s.description}</p>
                  {!s.on && <p className="mt-2 text-xs text-fg-subtle">{s.whenOff}</p>}
                </CardBody>
              </Card>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
