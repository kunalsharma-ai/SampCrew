import type { HelpArticleView } from '@crew/contracts';
import { Alert, HelpArticlePageView, buttonClass } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError, load } from '@/lib/api';
import { ConsoleHelp } from '@/components/help-centre';

export const metadata: Metadata = { title: 'Preview help article' };

/** The article exactly as readers will see it, whatever its status (drafts, scheduled, waiting for approval). */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const a = await load<HelpArticleView>(`/platform/help/manage/articles/${id}/preview`).catch((e) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div className="grid gap-3" data-testid="article-preview-page">
      <Alert tone="info">
        Preview: this is how readers will see it.{' '}
        <Link href={`/help-content/articles/${id}`} className={buttonClass('ghost', 'sm')}>
          Back to the editor
        </Link>
      </Alert>
      <ConsoleHelp>
        <HelpArticlePageView article={a} raise={false} />
      </ConsoleHelp>
    </div>
  );
}
