import { SAM_CONNECT_SYNC_LABEL, type SamConnectCompanyRow, type SamConnectSettingsView } from '@crew/contracts';
import { Badge, Card, CardBody, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { loadOptional } from '@/lib/api';
import { SamConnectSettings } from './sam-connect-settings';

export const metadata: Metadata = { title: 'SampConnect' };

/**
 * Super Workspace > API & Integrations > SampConnect: where the company's SampConnect accounts stand, what each level may
 * use (within what Console allows) and which SampConnect notices SampCrew shows. Switches only: no message, call or
 * conversation is ever shown here.
 */
export default async function SamConnectSettingsPage() {
  const [company, settings] = await Promise.all([loadOptional<SamConnectCompanyRow>('/sam-connect/company'), loadOptional<SamConnectSettingsView>('/sam-connect/company/settings')]);
  return (
    <>
      <PageHeader
        title="SampConnect"
        description="Your company's chat, calls and meetings. Everyone has one SampConnect account: SampCrew opens its workplace view (colleagues only), and Open full SampConnect opens the whole app. You never see anyone's messages here."
        actions={
          <Link href="/settings/integrations" className="text-[0.8125rem] font-medium text-accent hover:underline">
            Back to API &amp; Integrations
          </Link>
        }
      />
      {company && (
        <Card className="mb-4" data-testid="sam-connect-company">
          <CardBody className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-5 text-[0.8125rem]">
            <Badge tone={company.syncStatus === 'synced' ? 'success' : company.syncStatus === 'failed' ? 'danger' : 'neutral'} dot>
              {SAM_CONNECT_SYNC_LABEL[company.syncStatus]}
            </Badge>
            <span>
              <b>{company.people.synced}</b> accounts ready
            </span>
            <span className="text-fg-muted">
              Super {company.people.super} · HR {company.people.hr} · Employee {company.people.employee}
            </span>
            {company.people.failed > 0 && <span className="text-danger">{company.people.failed} failed</span>}
            {company.lastError && <span className="text-fg-muted">Last problem: {company.lastError}</span>}
          </CardBody>
        </Card>
      )}
      {settings ? (
        <SamConnectSettings initial={settings} />
      ) : (
        <Card>
          <CardBody className="pt-5 text-[0.8125rem] text-fg-muted">SampConnect is not set up for your company yet. It appears here once SAMPLEDGE switches it on.</CardBody>
        </Card>
      )}
    </>
  );
}
