import type { MobileUsersView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { MobileUsers } from './mobile-users';

export const metadata: Metadata = { title: 'Mobile app users' };

export default async function MobileUsersPage() {
  const view = await load<MobileUsersView>('/mobile-app/users');
  return (
    <>
      <PageHeader
        eyebrow="Super Workspace"
        title="Mobile app users"
        description="Who is using the SampCrew app right now, when each person signed in and was last seen, their phone, app version and notifications, and who has not got the app yet."
      />
      <MobileUsers initial={view} />
    </>
  );
}
