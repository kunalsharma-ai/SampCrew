import type { StudioAccessView, StudioBrandingView, StudioTemplateDetail } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { TemplateEditor } from './template-editor';

export const metadata: Metadata = { title: 'Email template' };

/** The drag-and-drop editor of one template (or a read-only view of a built-in one with "Customise"). */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, access, branding] = await Promise.all([
    load<StudioTemplateDetail>(`/email-studio/templates/${encodeURIComponent(decodeURIComponent(id))}`),
    load<StudioAccessView>('/email-studio/access'),
    load<StudioBrandingView>('/email-studio/branding'),
  ]);
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/email-studio" className="hover:underline">
            Email Studio
          </Link>
        }
        title={t.name}
        description={t.eventKey ? `Template of “${t.name}”.` : 'Custom template: send it with an automation rule or a test.'}
      />
      <TemplateEditor
        key={`${t.id}:${t.version}:${t.updatedAt ?? ''}`}
        template={t}
        access={access}
        images={branding.assets.filter((a) => a.kind === 'image' || a.kind === 'banner').map((a) => ({ id: a.id, url: a.url, name: a.name }))}
      />
    </>
  );
}
