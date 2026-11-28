import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { CareerContext } from '../../career-enquiry/career-types';
import { IntegrationView, type AccessRows, type IntegrationSettings, type SyncLog } from './integration-view';

export const metadata: Metadata = { title: 'Career Integration' };

export default async function CareerIntegrationPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const [ctx, settings, access, log] = await Promise.all([
    load<CareerContext>('/career-enquiry/context'), load<IntegrationSettings>('/career-enquiry/settings'), load<AccessRows>('/career-enquiry/access'), load<SyncLog>('/career-enquiry/settings/log'),
  ]);
  return (
    <>
      <PageHeader eyebrow="Settings · Career Enquiry · Super Workspace" title="Career Integration" description="Connect your website’s careers page. Applications, CVs and enquiries arrive in Career Enquiry, and every status change goes back to the website’s super admin." />
      <IntegrationView ctx={ctx} settings={settings} access={access} log={log} tab={sp.tab ?? 'connection'} />
    </>
  );
}
