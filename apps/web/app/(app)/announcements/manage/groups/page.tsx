import { PageHeader, buttonClass } from '@crew/ui';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import type { Group } from '../../audience/types';
import { GroupsView } from './groups-view';

export const metadata: Metadata = { title: 'Audience groups' };

export default async function GroupsPage() {
  const me = await load<Me>('/me');
  if (!can(me, 'helpdesk:manage')) redirect('/announcements/manage');
  const groups = await load<{ items: Group[] }>('/communication/groups');
  return (
    <>
      <PageHeader title="Audience groups" description="Your own lists of people, for example night-shift leads or first aiders. Choose a group as the audience of an announcement, as you can with departments and designations."
        actions={<Link className={buttonClass('secondary', 'sm')} href="/announcements/manage">Back to announcements</Link>} />
      <GroupsView groups={groups.items} />
    </>
  );
}
