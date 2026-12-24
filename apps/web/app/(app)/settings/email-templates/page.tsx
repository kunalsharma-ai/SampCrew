import { Alert, Card, CardBody, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { TemplatesEditor } from './templates-editor';
import type { EmailTemplates } from './types';

export const metadata: Metadata = { title: 'Email templates' };

export default async function EmailTemplatesPage() {
  const data = await load<EmailTemplates>('/settings/email-templates');
  return (
    <>
      <PageHeader
        title="Email templates"
        eyebrow="Advanced: your own HTML"
        description="Make the emails SampCrew sends for your company look like your company's. Import your own HTML design for every email, or for one kind of email. The message goes where the template has {{content}}."
        actions={<Link className="text-sm font-medium text-accent hover:underline" href="/mail-setup">Mail setup</Link>}
      />
      {/* Issue #199: the no-code builder (ready-made designs, logo, colours of each part, sections to show or hide, phone
          preview, test send, one template per email) is Email Studio. This HTML import stays as the advanced option. */}
      <Card className="mb-5 border-accent" data-testid="email-templates-studio">
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <p className="font-semibold text-fg">Design emails without HTML in Email Studio</p>
            <p className="text-[0.8125rem] text-fg-muted">Pick one of the ready-made designs (Corporate professional, Minimal, Modern gradient, Card layout, Dark premium and more), add your logo, choose the colour of each part, show or hide sections, preview on desktop and phone and send a test. Each kind of email can have its own design; the rest use your default. While Email Studio is on, its designs are used and the HTML below is the fallback.</p>
          </div>
          <span className="flex flex-wrap gap-2">
            <Link href="/email-studio?tab=library" className="inline-flex h-9 items-center rounded-lg bg-accent px-3 text-sm font-medium text-accent-fg hover:opacity-90" data-testid="open-email-studio">Open Email Studio</Link>
            <Link href="/email-studio?tab=branding" className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-bg-subtle">Logo and colours</Link>
          </span>
        </CardBody>
      </Card>
      {data.canChange === false && <Alert tone="info" className="mb-4" data-testid="email-templates-read-only">Only the Super Workspace designs email templates. It can hand them to your HR Workspace in its Admin Control Centre.</Alert>}
      <TemplatesEditor data={data} />
    </>
  );
}
