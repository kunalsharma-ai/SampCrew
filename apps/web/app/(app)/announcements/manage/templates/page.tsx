import { Alert, PageHeader, buttonClass } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { ComposerTemplate } from '../composer';
import { TemplateList } from './template-list';

export const metadata: Metadata = { title: 'Announcement templates' };

/** Super Workspace and HR Workspace: their own templates beside the ready ones (Diwali, Holi, Christmas ...). */
export default async function AnnouncementTemplatesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const templates = await load<ComposerTemplate[]>('/announcements/templates');
  return (
    <>
      <PageHeader title="Announcement templates" description="Ready templates for festivals, holidays and company news, and your own. Starting an announcement from one copies it, so changing a template later changes nothing already sent."
        actions={<div className="flex gap-2"><Link className={buttonClass('primary', 'sm')} href="/announcements/manage/templates/new" data-testid="new-template">New template</Link><Link className={buttonClass('ghost', 'sm')} href="/announcements/manage">All announcements</Link></div>} />
      <div className="grid gap-4">
        {saved && <Alert tone="success">{saved}</Alert>}
        <TemplateList templates={templates} />
      </div>
    </>
  );
}
