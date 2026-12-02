import { IMPORT_TYPE_INFO, type ImportJobView, MASTER_LIST_INFO } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { notFound } from 'next/navigation';
import { load, loadOptional, loadSession } from '@/lib/api';
import type { Me } from '@/lib/types';
import { ImportWizard } from './wizard';
import { DeleteRecordButton } from '@/components/delete-record-button';
import { can } from '@/lib/nav';
import type { AssignOptions } from '../../onboarding-documents/types';

export const metadata: Metadata = { title: 'Import' };

export default async function ImportJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [job, me] = await Promise.all([load<ImportJobView>(`/imports/${id}`), loadSession<Me>('/me')]);
  // After an employee import: invite the people it added (welcome email with a temporary password).
  const invite = job.type === 'employees' && can(me, 'employees:update') && can(me, 'users:manage')
    ? { onboardingOptions: me.features.includes('documents') ? await loadOptional<AssignOptions>('/onboarding-documents/assign-options') : null }
    : null;
  const info = IMPORT_TYPE_INFO[job.type];
  const what = job.list ? MASTER_LIST_INFO[job.list as keyof typeof MASTER_LIST_INFO]?.label ?? info.label : info.label;
  return (
    <>
      <PageHeader
        eyebrow={<Link href="/imports" className="hover:underline">Data import</Link>}
        title={`Import #${job.number}: ${what.toLowerCase()}`}
        description={`${job.fileName} · ${job.rowCount.toLocaleString('en-IN')} rows · ${job.headers.length} columns`}
        actions={job.status !== 'importing' ? <DeleteRecordButton kind="import-job" id={job.id} name={`#${job.number}`} after="/imports" /> : undefined}
      />
      <ImportWizard initial={job} invite={invite} />
    </>
  );
}
