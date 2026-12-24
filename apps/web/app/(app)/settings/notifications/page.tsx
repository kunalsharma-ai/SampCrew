import type { NotificationPreferences, SamConnectMyNoticesView, SamConnectStatusView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import { NotificationSettings } from './notification-settings';
import { SamConnectNotices } from './sam-connect-notices';

export const metadata: Metadata = { title: 'Notification settings' };

export default async function NotificationSettingsPage() {
  const [prefs, sam] = await Promise.all([load<NotificationPreferences>('/notifications/preferences'), loadOptional<SamConnectStatusView>('/sam-connect/status')]);
  // SampConnect notices, once the person's SampConnect account is ready.
  const notices = sam?.on && sam.ready ? await loadOptional<SamConnectMyNoticesView>('/sam-connect/my-notices') : null;
  return (
    <>
      <PageHeader title="Notification settings" description="Choose what you are told about in SampCrew and by email, and whether important notices make a sound. These settings are yours alone." />
      <NotificationSettings initial={prefs} />
      {notices && (
        <div className="mt-4">
          <SamConnectNotices initial={notices} />
        </div>
      )}
    </>
  );
}
