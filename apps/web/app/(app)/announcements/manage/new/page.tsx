import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { LegalEntity, Location } from '@/lib/types';
import { loadAudienceOptions } from '../../../communication/audience-options';
import { AnnouncementComposer, type ComposerTemplate } from '../composer';

export const metadata: Metadata = { title: 'New announcement' };

export default async function NewAnnouncementPage({ searchParams }: { searchParams: Promise<{ group?: string; template?: string }> }) {
  const { group, template } = await searchParams;
  const [{ options, knownNames }, entities, locations, templates] = await Promise.all([
    loadAudienceOptions(), load<LegalEntity[]>('/org/legal-entities'), load<Location[]>('/org/locations'), load<ComposerTemplate[]>('/announcements/templates'),
  ]);
  return (
    <>
      <PageHeader title="New announcement" description="Start from a template or write your own post with a cover, pictures and attachments. Choose who it is for, then publish now or schedule it; people are notified, and emailed too if you choose."
        actions={<div className="flex gap-3"><Link className="text-sm font-medium text-accent hover:underline" href="/announcements/manage/templates">Templates</Link><Link className="text-sm font-medium text-accent hover:underline" href="/announcements/manage">All announcements</Link></div>} />
      <AnnouncementComposer a={null} initialGroup={group && /^[0-9a-f-]{36}$/.test(group) ? group : undefined} options={options} knownNames={knownNames} entities={entities} locations={locations} templates={templates} template={template ? (templates.find((t) => t.id === template) ?? null) : null} />
    </>
  );
}
