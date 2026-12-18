import { ModuleNotices } from '@/components/module-notices';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { allowed, ModuleOverview } from '@/components/module-overview';
import type { Me, Requisition } from '@/lib/types';
import { JobsView } from './jobs-view';

export const metadata: Metadata = { title: 'Recruitment' };

/**
 * Issues #177 / #184: jobs are not created from the Jobs area (no Create job action, button, empty-state prompt or
 * ?create=requisition dialog). An old /recruitment?create=requisition link just shows this list.
 */
export default async function RecruitmentPage({ searchParams }: { searchParams: Promise<{ status?: string; scope?: string }> }) {
  const { status, scope } = await searchParams;
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (scope === 'mine') q.set('scope', 'mine');
  const [me, reqs] = await Promise.all([
    load<Me>('/me'),
    load<Requisition[]>(`/recruitment/requisitions?${q}`),
  ]);
  return (
    <>
      <PageHeader title="Recruitment" description="Job requisitions, from approval to hire. Open a job to manage its posting and pipeline." />
      <ModuleNotices category="recruitment" label="Recruitment" />
      <ModuleOverview module="recruitment" actions={allowed(me, [
        { label: 'Candidates', href: '/recruitment/candidates', icon: 'user-search', permission: 'candidates:read' },
        { label: 'Interviews', href: '/recruitment/interviews', icon: 'message-square', permission: 'interviews:feedback' },
        { label: 'Recruitment settings', href: '/settings/recruitment', icon: 'sliders', permission: 'recruitment:configure' },
      ])} />
      <JobsView
        reqs={reqs}
        filter={{ status: status ?? '', scope: scope === 'mine' ? 'mine' : 'all' }}
      />
    </>
  );
}
