import { PLATFORM_INTEGRATIONS, type PlatformIntegrationView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { IntegrationsView } from './integrations-view';

export const metadata: Metadata = { title: 'Platform services' };

export default async function IntegrationsPage() {
  const [me, list] = await Promise.all([load<Admin>('/platform/auth/me'), load<PlatformIntegrationView[]>('/platform/integrations')]);
  return (
    <>
      <PageHeader
        title="Platform services"
        description="SAMPLEDGE's own keys for the services SampCrew runs for every company: Claude AI, email, mobile push, virus scanning, mobile sign-in, payments and off-site backups. Every key is entered here and kept only in the database, encrypted; nothing goes in the server's settings file. Changes take effect within a few seconds, with no restart, and keys are never shown again. A company's own connections (its CRM, chat, payroll, its own Claude key) are made by its Super Workspace; you decide what each company may connect in Integration catalogue."
      />
      <IntegrationsView defs={PLATFORM_INTEGRATIONS} list={list} canManage={hasCap(me, 'integrations:manage')} />
    </>
  );
}
