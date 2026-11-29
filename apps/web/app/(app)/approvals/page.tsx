import { ModuleNotices } from '@/components/module-notices';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { InboxItem, Me } from '@/lib/types';
import { currentWorkView } from '@/lib/work-view';
import { ApprovalsBoard } from './approvals-board';
import type { ApprovalOverview, ApprovalRow } from './types';

export const metadata: Metadata = { title: 'Approvals' };

const VIEWS = ['waiting', 'mine', 'decided'] as const;

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Issue #93: My Day shows the person's own requests and their status (like any employee); My Workforce shows the
  // requests of the people they look after, waiting for them and decided by them. Others see every tab.
  const workView = await currentWorkView(await load<Me>('/me'));
  const views: readonly (typeof VIEWS)[number][] = workView === 'myday' ? ['mine'] : workView === 'workforce' ? ['waiting', 'decided'] : VIEWS;
  const view = (views as readonly string[]).includes(sp.view ?? '') ? (sp.view as (typeof VIEWS)[number]) : views[0]!;
  const category = sp.category && /^[a-z][a-z0-9_]{1,39}$/.test(sp.category) ? sp.category : null;
  const status = sp.status && ['pending', 'approved', 'rejected', 'cancelled'].includes(sp.status) ? sp.status : null;
  const listQuery = new URLSearchParams({ view, limit: '100' });
  if (category) listQuery.set('category', category);
  if (status) listQuery.set('status', status);
  const [overview, waitingCounts, mineCounts, inbox, rows] = await Promise.all([
    load<ApprovalOverview>(`/approvals/overview?view=${view}`),
    view === 'waiting' ? null : load<ApprovalOverview>('/approvals/overview?view=waiting'),
    view === 'mine' ? null : load<ApprovalOverview>('/approvals/overview?view=mine'),
    view === 'waiting' ? load<InboxItem[]>('/approvals/inbox') : Promise.resolve(null),
    view === 'waiting' ? Promise.resolve(null) : load<ApprovalRow[]>(`/approvals/requests?${listQuery}`),
  ]);
  const counts = {
    waiting: (view === 'waiting' ? overview : waitingCounts)!.pending,
    mine: (view === 'mine' ? overview : mineCounts)!.pending,
  };
  const description = workView === 'myday'
    ? 'Your own requests (leave, expenses, corrections and more) and where each one is. Every decision is recorded in the audit trail.'
    : workView === 'workforce'
      ? 'Requests from the people you look after: those waiting for your decision and those you decided. Your own requests are in My Day.'
      : 'Requests by category: those waiting for your decision, your own requests and their status, and what you decided. Every decision is recorded in the audit trail.';
  return (
    <>
      <PageHeader title={workView === 'myday' ? 'My approvals' : 'Approvals'} eyebrow={workView === 'myday' ? 'My Day' : workView === 'workforce' ? 'My Workforce' : undefined} description={description} />
      {/* Requests waiting for this person are the inbox below; the strip keeps the rest (their own requests decided). */}
      <ModuleNotices category="approvals" label="Approval" exceptKinds={['approval.requested']} />
      <ApprovalsBoard view={view} views={views} overview={overview} counts={counts} inbox={inbox} rows={rows} category={category} status={status} />
    </>
  );
}
