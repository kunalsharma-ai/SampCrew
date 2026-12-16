import type { CommActivityPage, CommSendingView, CommSmtpView } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { SubNav } from '@/components/sub-nav';
import { ApiError, api, load } from '@/lib/api';
import { CategoriesTab } from './categories-view';
import { DeliveryTab } from './delivery-view';
import { SmtpTab } from './smtp-view';

export const metadata: Metadata = { title: 'Mail setup' };

const TABS = [
  { key: 'smtp', label: 'SMTP connections' },
  { key: 'categories', label: 'Mail categories & activity log' },
  { key: 'delivery', label: 'Delivery log' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/**
 * Mail setup (16 December 2026, Kunal: "no need for individual mailbox for any individual, only SMTP setup required for
 * sending notification, newsletter or any type of mail category"). The Super Workspace sets up the SMTP connections
 * SampCrew sends through and picks the connection of each mail category. Replaces Communication Settings and the Email
 * page: nobody has a mailbox, nothing is received.
 */
export default async function MailSetupPage({ searchParams }: { searchParams: Promise<{ tab?: string; preset?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : 'smtp';
  let smtp: CommSmtpView[];
  try {
    smtp = await api<CommSmtpView[]>('/communication-settings/smtp');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Mail setup" />
          <Alert tone="info" title="Super Workspace only">{e.message} Emails from your workspace go out through the connections it set up.</Alert>
        </>
      );
    }
    return load<never>('/communication-settings/smtp');
  }
  return (
    <>
      <PageHeader
        title="Mail setup"
        description="The SMTP connections SampCrew sends all mail through: notifications, newsletters, payslips, invitations and every other mail category. Nobody has a mailbox in SampCrew; it only sends."
      />
      <SubNav
        label="Mail setup"
        current={`/mail-setup?tab=${tab}`}
        items={TABS.map((t) => ({
          href: `/mail-setup?tab=${t.key}`, label: t.label, testId: `mail-tab-${t.key}`,
          count: t.key === 'smtp' ? smtp.filter((r) => r.status === 'active' && r.health === 'failed').length || undefined : undefined, alert: t.key === 'smtp',
        }))}
      />
      {tab === 'smtp' && <SmtpTab rows={smtp} preset={sp.preset ?? null} />}
      {tab === 'categories' && <CategoriesTab data={await load<CommSendingView>('/communication-settings/sending')} />}
      {tab === 'delivery' && <DeliveryTab data={await load<CommActivityPage>('/communication-settings/activity?limit=100')} />}
    </>
  );
}
