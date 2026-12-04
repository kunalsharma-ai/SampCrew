import type { CommOAuthAppView, CommOverview } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { ApiError, api, load } from '@/lib/api';
import { ConnectWizard } from './wizard';

export const metadata: Metadata = { title: 'Connect an email account' };

/** The 8-step connection wizard: provider, sign-in, SMTP, IMAP, test, workspaces, people, activate. */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ preset?: string; provider?: string; oauth?: string }> }) {
  const sp = await searchParams;
  let overview: CommOverview;
  try {
    overview = await api<CommOverview>('/communication-settings/overview');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Connect an email account" />
          <Alert tone="info">{e.message}</Alert>
        </>
      );
    }
    return load<never>('/communication-settings/overview');
  }
  const s = overview.scope;
  if (s.level !== 'super' && !s.abilities.manageSmtp && !s.abilities.manageImap && !s.abilities.connectOwn) {
    return (
      <>
        <PageHeader title="Connect an email account" />
        <Alert tone="info">Your Super Workspace has not allowed your HR Workspace to connect email accounts. <Link className="font-medium text-accent hover:underline" href="/communication-settings">Back to Communication Settings</Link></Alert>
      </>
    );
  }
  const apps = await load<CommOAuthAppView[]>('/communication-settings/oauth-apps');
  const preset = sp.provider ?? sp.preset ?? null;
  return (
    <>
      <PageHeader title="Connect an email account" description="Eight short steps. Sending and receiving are tested before anything is saved; passwords are stored encrypted and never shown again." />
      <ConnectWizard scope={s} oauth={Object.fromEntries(apps.map((a) => [a.provider, a.configured]))} preset={preset} resumeOAuth={sp.oauth === '1'} />
    </>
  );
}
