import type { AccessSyncList, HrWorkspaceCard, WorkspaceControlOverview } from '@crew/contracts';
import { Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import { Activity, ArrowRight, Building2, Crown, Network, UserRound, UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import type { Me } from '@/lib/types';
import { SyncBadge } from './centre';
import { superOnly, WorkspacesTabs } from './guard';

export const metadata: Metadata = { title: 'Workspaces' };

/**
 * Workspaces, the Super Workspace's permission centre (2 December 2026, Kunal): one page that shows how access flows
 * from the Console to the Super Workspace, its HR Workspaces and the Employee Workspaces (and My Day), whether every
 * change arrived, and where to open each workspace to see exactly what it gets.
 */
export default async function WorkspacesOverviewPage() {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const [o, spaces, sync] = await Promise.all([
    load<WorkspaceControlOverview>('/workspace-control/overview'),
    load<{ items: HrWorkspaceCard[] }>('/workspace-control/hr-workspaces'),
    loadOptional<AccessSyncList>('/access/sync?limit=1'),
  ]);
  const last = sync?.items[0];
  const syncState = { version: sync?.version ?? 0, lastChangeAt: last?.createdAt ?? null, lastDeliveredAt: last?.deliveredAt ?? null, waiting: (sync?.counts.pending ?? 0) + (sync?.counts.retrying ?? 0), failed: sync?.counts.failed ?? 0 };
  const steps = [
    { key: 'console', icon: <Building2 className="size-5" aria-hidden />, title: 'Console', line: `Your plan gives ${o.company.name} ${o.features.available} modules`, href: '/settings/billing', tone: 'from-slate-500 to-slate-700' },
    { key: 'super', icon: <Crown className="size-5" aria-hidden />, title: 'Super Workspace (you)', line: 'You decide what each workspace below gets', href: '/workspaces', tone: 'from-indigo-500 to-violet-600' },
    { key: 'hr', icon: <Network className="size-5" aria-hidden />, title: `HR Workspaces (${o.hrWorkspaces.total})`, line: `${o.features.assigned} modules given in all`, href: '/workspaces/hr', tone: 'from-teal-500 to-emerald-600' },
    { key: 'employee', icon: <UsersRound className="size-5" aria-hidden />, title: `Employee Workspaces (${o.employeeWorkspaces.total})`, line: `${o.defaults.sections} of ${o.defaults.total} sections predefined, also every My Day`, href: '/workspaces/employee-workspace', tone: 'from-sky-500 to-blue-600' },
  ];
  return (
    <div className="crew-workspaces" data-testid="workspaces-overview">
      <PageHeader eyebrow="Super Workspace" title="Workspaces" description="Your permission centre: open an HR Workspace or the Employee Workspace rules to see exactly what they get, what they do not get yet, and what each tab in their menu opens."
        actions={<SyncBadge sync={syncState} />} />
      <WorkspacesTabs active="overview" />

      <ol className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="How access flows" data-testid="access-flow">
        {steps.map((s, i) => (
          <li key={s.key} className="relative">
            <Link href={s.href} className="group block h-full" data-testid={`flow-${s.key}`}>
              <Card className="h-full transition-shadow group-hover:shadow-pop">
                <CardBody className="flex items-start gap-3">
                  <span className={`rounded-xl bg-gradient-to-br ${s.tone} p-2.5 text-white shadow-card`}>{s.icon}</span>
                  <div className="min-w-0">
                    <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">Step {i + 1}</div>
                    <div className="font-semibold">{s.title}</div>
                    <div className="text-[0.75rem] text-fg-muted">{s.line}</div>
                  </div>
                </CardBody>
              </Card>
            </Link>
          </li>
        ))}
      </ol>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader title="Your HR Workspaces" description="Open one to see its menu, what it gets and what is not given yet." />
          <CardBody>
            {spaces.items.length ? (
              <ul className="divide-y divide-border" data-testid="overview-hr-list">
                {spaces.items.map((w) => (
                  <li key={w.id}>
                    <Link href={`/workspaces/hr/${w.id}`} className="group flex items-center gap-3 py-2.5" data-testid={`overview-hr-${w.id}`}>
                      <Network className="size-4 shrink-0 text-teal-600 dark:text-teal-300" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.8125rem] font-medium">{w.name}</span>
                        <span className="block text-[0.6875rem] text-fg-muted">{w.features} of {o.features.available} modules · {w.members} {w.members === 1 ? 'person' : 'people'}{w.status !== 'active' ? ' · suspended' : ''}</span>
                      </span>
                      <ArrowRight className="size-4 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[0.8125rem] text-fg-muted">No HR Workspaces yet. Create one under HR Workspaces.</p>}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Employee Workspace rules" description="One set of rules for every employee and every My Day." />
            <CardBody className="space-y-2 text-[0.8125rem]">
              <p className="flex items-center gap-2"><UserRound className="size-4 text-sky-600" aria-hidden /> {o.employeeWorkspaces.total} employees · {o.employeeWorkspaces.pendingLogins} without a login yet</p>
              <p className="text-fg-muted">{o.overrides.added + o.overrides.removed ? `${o.overrides.added} sections added and ${o.overrides.removed} taken away for single people.` : 'Nobody has sections of their own.'}</p>
              <Link href="/workspaces/employee-workspace" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" data-testid="open-employee-rules">See what employees get <ArrowRight className="size-3.5" aria-hidden /></Link>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Latest changes" description="Who gave or took away what, and when." />
            <CardBody>
              {o.recent.length ? (
                <ol className="space-y-3" data-testid="workspaces-recent">
                  {o.recent.map((r) => (
                    <li key={r.id} className="flex gap-3 text-[0.8125rem]">
                      <Activity className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
                      <div className="min-w-0">
                        <div className="break-words"><span className="font-medium">{r.target}</span>: {r.summary}</div>
                        <div className="text-[0.6875rem] text-fg-subtle">{r.by ?? 'Someone'} · {new Date(r.at).toLocaleString()}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : <p className="text-[0.8125rem] text-fg-muted">Nothing changed yet.</p>}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
