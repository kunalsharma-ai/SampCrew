import { PageHeader, buttonClass } from '@crew/ui';
import Link from '@/components/app-link';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { Announcement } from '../../helpdesk/types';
import { ManageAnnouncements } from './manage-announcements';

export const metadata: Metadata = { title: 'Manage announcements' };

export default async function ManageAnnouncementsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const deleted = (await searchParams).deleted === 'true';
  const items = await load<Announcement[]>(`/announcements/manage${deleted ? '?deleted=true' : ''}`);
  return (
    <>
      <PageHeader title="Manage announcements" description="Write an announcement as a full post (or start from a template), choose who it is for, then publish it now or schedule it. Publishing notifies everyone in the audience, and can email them too. Edits after publishing are saved as new versions."
        actions={<div className="flex flex-wrap gap-2"><Link className={buttonClass('secondary', 'sm')} href="/announcements/manage/groups">Audience groups</Link><Link className={buttonClass('secondary', 'sm')} href="/announcements/manage/templates">Templates</Link></div>} />
      <ManageAnnouncements items={items} deleted={deleted} />
    </>
  );
}
