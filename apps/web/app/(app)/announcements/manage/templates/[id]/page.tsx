import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { notFound } from 'next/navigation';
import { load } from '@/lib/api';
import { AnnouncementComposer, type ComposerTemplate } from '../../composer';

export const metadata: Metadata = { title: 'Edit announcement template' };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const template = (await load<ComposerTemplate[]>('/announcements/templates')).find((t) => t.id === id && !t.builtIn);
  if (!template) notFound();
  return (
    <>
      <PageHeader eyebrow="Template" title={`Edit: ${template.name}`} description="Changing a template does not change announcements already made from it."
        actions={<Link className="text-sm font-medium text-accent hover:underline" href="/announcements/manage/templates">All templates</Link>} />
      <AnnouncementComposer a={null} mode="template" template={template} />
    </>
  );
}
