import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { AnnouncementComposer } from '../../composer';

export const metadata: Metadata = { title: 'New announcement template' };

export default function NewTemplatePage() {
  return (
    <>
      <PageHeader title="New announcement template" description="Write the subject, summary, cover and message once; start announcements from it whenever you need."
        actions={<Link className="text-sm font-medium text-accent hover:underline" href="/announcements/manage/templates">All templates</Link>} />
      <AnnouncementComposer a={null} mode="template" />
    </>
  );
}
