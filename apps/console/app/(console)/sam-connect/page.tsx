import type { SamConnectOverview } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { SamConnectView } from './sam-connect-view';

export const metadata: Metadata = { title: 'SampConnect' };

/**
 * Console > SampConnect (23 December 2026): whether SampConnect answers, and for every company whether its
 * organization and its Super, HR and Employee Workspace accounts are in step, with the history of every sync. Counts,
 * names and errors only: the Console never sees a conversation, message, call or file.
 */
export default async function SamConnectPage() {
  const [me, overview] = await Promise.all([load<Admin>('/platform/auth/me'), load<SamConnectOverview>('/platform/sam-connect')]);
  return (
    <>
      <PageHeader
        title="SampConnect"
        description="SampConnect is the only way people communicate in SampCrew. SampCrew makes each company's SampConnect organization and an account for every Super, HR and Employee Workspace login by itself, and keeps them in step as people join, change level, are suspended or leave. This page shows how far that got. It never shows anyone's conversations."
      />
      <SamConnectView overview={overview} canManage={hasCap(me, 'integrations:manage')} canSeePeople={hasCap(me, 'users:read')} />
    </>
  );
}
