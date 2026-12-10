import type {
  CommAccountView, CommActivityRow, CommDelegationView, CommHealthRow, CommImapView, CommOAuthAppView, CommOverview, CommSendingView, CommSmtpView,
} from '@crew/contracts';
import { Alert, PageHeader, buttonClass } from '@crew/ui';
import { MailPlus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { SubNav } from '@/components/sub-nav';
import { ApiError, api, load } from '@/lib/api';
import { AccountsTab, AllocationTab, PermissionsTab } from './accounts-view';
import { ActivityTab, HealthTab, OAuthAppsTab } from './health-view';
import { ImapTab, SmtpTab } from './connections-view';
import { OverviewTab } from './overview-view';
import { SendingTab } from './sending-view';

export const metadata: Metadata = { title: 'Communication Settings' };

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'smtp', label: 'SMTP Management' },
  { key: 'sending', label: 'Sending rules & activity log' },
  { key: 'imap', label: 'IMAP Management' },
  { key: 'accounts', label: 'Connected Email Accounts' },
  { key: 'allocation', label: 'Workspace Email Allocation' },
  { key: 'permissions', label: 'Email Permissions & Access Control' },
  { key: 'health', label: 'Connection Health & Diagnostics' },
  { key: 'activity', label: 'Email Activity Logs' },
  { key: 'oauth', label: 'OAuth apps' },
] as const;
type Tab = (typeof TABS)[number]['key'];

/**
 * Communication Settings (3 December 2026): every SMTP and IMAP connection of the company in one place, kept apart
 * from Integrations. The Super Workspace runs it and hands parts to HR Workspaces; each tab shows only what the
 * person may do (the API checks every call again).
 */
export default async function CommunicationSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; account?: string }> }) {
  const sp = await searchParams;
  let overview: CommOverview;
  try {
    overview = await api<CommOverview>('/communication-settings/overview');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Communication Settings" />
          <Alert tone="info" title="Not handed to you">
            {e.message} The email accounts you were given are on the <Link className="font-medium text-accent hover:underline" href="/mail">Email</Link> page.
          </Alert>
        </>
      );
    }
    return load<never>('/communication-settings/overview');
  }
  const s = overview.scope;
  const isSuper = s.level === 'super';
  const allowed: Record<Tab, boolean> = {
    overview: true,
    smtp: isSuper || s.abilities.manageSmtp,
    sending: isSuper,
    imap: isSuper || s.abilities.manageImap,
    accounts: true,
    allocation: isSuper,
    permissions: isSuper || s.abilities.assignEmployees || s.abilities.changeEmployeePermissions,
    health: true,
    activity: isSuper || s.abilities.viewActivity,
    oauth: isSuper,
  };
  const tab: Tab = TABS.some((t) => t.key === sp.tab && allowed[t.key]) ? (sp.tab as Tab) : 'overview';
  const canConnect = isSuper || s.abilities.manageSmtp || s.abilities.manageImap || s.abilities.connectOwn;

  return (
    <>
      <PageHeader
        title="Communication Settings"
        description="Every outgoing (SMTP) and incoming (IMAP) email connection of the company, which workspaces may use each account, and what each person may do with it."
        actions={canConnect ? <Link href="/communication-settings/connect" className={buttonClass('primary')} data-testid="comm-connect"><MailPlus className="size-4" aria-hidden /> Connect an email account</Link> : undefined}
      />
      <SubNav
        label="Communication Settings"
        current={`/communication-settings?tab=${tab}`}
        items={TABS.filter((t) => allowed[t.key]).map((t) => ({
          href: `/communication-settings?tab=${t.key}`, label: t.label, testId: `comm-tab-${t.key}`,
          count: t.key === 'health' ? overview.totals.attention : undefined, alert: t.key === 'health',
        }))}
      />
      {tab === 'overview' && <OverviewTab overview={overview} />}
      {tab === 'smtp' && <SmtpTab rows={await load<CommSmtpView[]>('/communication-settings/smtp')} scope={s} />}
      {tab === 'sending' && <SendingTab data={await load<CommSendingView>('/communication-settings/sending')} />}
      {tab === 'imap' && <ImapTab rows={await load<CommImapView[]>('/communication-settings/imap')} scope={s} />}
      {tab === 'accounts' && <AccountsTab accounts={await load<CommAccountView[]>('/communication-settings/accounts')} scope={s} focus={sp.account ?? null} />}
      {tab === 'allocation' && <AllocationTab accounts={await load<CommAccountView[]>('/communication-settings/accounts')} scope={s} />}
      {tab === 'permissions' && (
        <PermissionsTab
          accounts={await load<CommAccountView[]>('/communication-settings/accounts')}
          delegations={isSuper ? await load<CommDelegationView[]>('/communication-settings/delegations') : null}
          scope={s}
        />
      )}
      {tab === 'health' && <HealthTab rows={await load<CommHealthRow[]>('/communication-settings/health')} />}
      {tab === 'activity' && <ActivityTab data={await load<{ rows: CommActivityRow[]; next: string | null; queue: { id: string; to: string; subject: string; status: string; at: string; via: string | null; from: string | null; error: string | null }[] }>('/communication-settings/activity?limit=100')} />}
      {tab === 'oauth' && <OAuthAppsTab apps={await load<CommOAuthAppView[]>('/communication-settings/oauth-apps')} />}
    </>
  );
}
