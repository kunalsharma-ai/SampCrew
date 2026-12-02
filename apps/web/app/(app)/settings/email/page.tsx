import { MAIL_PRESETS, type TenantMailView } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { MailSetupView } from './mail-view';

export const metadata: Metadata = { title: 'Email setup' };

/**
 * Settings > Email setup: the company's own outgoing email server, so invitations, password resets and notices reach
 * people from the company's address. Without it, SAMPLEDGE's server is used when it is set up; with neither, nothing
 * is sent and this page says so.
 */
export default async function EmailSetupPage({ searchParams }: { searchParams: Promise<{ preset?: string }> }) {
  const { preset } = await searchParams;
  const chosen = preset && Object.hasOwn(MAIL_PRESETS, preset) ? MAIL_PRESETS[preset]! : null;
  const me = await load<Me>('/me');
  if (!can(me, 'mail:configure')) {
    return (
      <>
        <PageHeader title="Email setup" />
        <Alert tone="info">The company's email is set up by the Super Workspace or company-wide HR Workspace. Ask them to set it up.</Alert>
      </>
    );
  }
  const view = await load<TenantMailView>('/settings/mail');
  return (
    <>
      <PageHeader
        title="Email setup"
        description="Connect your company's email server so SampCrew sends invitations, verification and password reset emails, and notices from your own address."
      />
      {chosen && <Alert tone="info" title={`Setting up ${chosen.name}`}>{chosen.hint}</Alert>}
      {can(me, 'mail:connect') && (
        <Alert tone="info" title="Send from each employee's own mailbox">
          This is the company address. To send an employee&rsquo;s emails to HR and their reporting manager from their own work email, connect them on{' '}
          <Link href="/email-connections" className="font-medium text-accent hover:underline">Email connections</Link>.
        </Alert>
      )}
      <MailSetupView view={view} me={{ email: me.user.email }} preset={chosen} />
    </>
  );
}
