import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import type { AiStatus } from '../../ai/types';
import type { CaseDetail, Category, Handler } from '../types';
import { CaseView } from './case-view';
import { DeleteRecordButton } from '@/components/delete-record-button';

export const metadata: Metadata = { title: 'HR case' };

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await load<CaseDetail>(`/helpdesk/cases/${id}`);
  const handler = c.role === 'handler';
  const [handlers, categories] = handler ? await Promise.all([load<Handler[]>('/helpdesk/handlers'), load<Category[]>('/helpdesk/categories')]) : [[], []];
  const ai = handler ? await loadOptional<AiStatus>('/ai/status') : null;
  return (
    <>
      <PageHeader
        eyebrow={c.ref}
        title={c.subject}
        description={handler ? `${c.employeeName} · ${c.categoryName}` : c.categoryName}
        actions={<span className="flex flex-wrap items-center gap-2">{<Link className="text-sm font-medium text-accent hover:underline" href={handler ? '/helpdesk/queue' : '/helpdesk'}>{handler ? 'Back to queue' : 'All my cases'}</Link>}{handler && <DeleteRecordButton kind="helpdesk-case" id={c.id} name={c.subject} after="/helpdesk/queue" />}</span>}
      />
      <CaseView c={c} handlers={handlers} categories={categories} aiDrafts={Boolean(ai?.features.helpdesk_draft.available)} />
    </>
  );
}
