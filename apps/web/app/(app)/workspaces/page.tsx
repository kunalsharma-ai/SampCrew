import type { WorkspaceControlOverview } from '@crew/contracts';
import { Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import { Activity, LayoutGrid, Network, SlidersHorizontal, Sparkles, UserCheck, UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from './guard';
import { CountCard } from './ui';

export const metadata: Metadata = { title: 'Workspaces' };

/**
 * Workspaces (30 November 2026, Kunal's spec): the Super Workspace's overview of its HR Workspaces and Employee
 * Workspaces, simple at the top level, detailed only when opened.
 */
export default async function WorkspacesOverviewPage() {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const o = await load<WorkspaceControlOverview>('/workspace-control/overview');
  return (
    <div className="crew-workspaces" data-testid="workspaces-overview">
      <PageHeader eyebrow="Super Workspace" title="Workspaces" description={`Everything ${o.company.name} gives its HR Workspaces and Employee Workspaces, in one place. Open a workspace to see and change exactly what it gets.`} />
      <WorkspacesTabs active="overview" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CountCard testId="count-hr" label="HR Workspaces" value={o.hrWorkspaces.total} hint={`${o.hrWorkspaces.active} active · ${o.hrWorkspaces.disabled} suspended`} href="/workspaces/hr" tone="teal" icon={<Network className="size-4" aria-hidden />} />
        <CountCard testId="count-employees" label="Employee Workspaces" value={o.employeeWorkspaces.total} hint={`${o.employeeWorkspaces.active} signed in · ${o.employeeWorkspaces.disabled} disabled`} href="/workspaces/employees" tone="sky" icon={<UsersRound className="size-4" aria-hidden />} />
        <CountCard testId="count-features" label="Features assigned to HR Workspaces" value={`${o.features.assigned} / ${o.features.available}`} hint="Modules your plan gives the company" href="/workspaces/hr" tone="violet" icon={<LayoutGrid className="size-4" aria-hidden />} />
        <CountCard testId="count-overrides" label="Personal overrides" value={o.overrides.added + o.overrides.removed} hint={`${o.overrides.added} added · ${o.overrides.removed} removed`} href="/workspaces/employees?overridden=true" tone="amber" icon={<Sparkles className="size-4" aria-hidden />} />
        <CountCard testId="count-basics" label="Employee Workspace basics" value={`${o.defaults.sections} / ${o.defaults.total}`} hint={o.defaults.customised ? 'Changed by your company' : 'SampCrew basics'} href="/workspaces/basics" tone="indigo" icon={<SlidersHorizontal className="size-4" aria-hidden />} />
        <CountCard testId="count-pending" label="Logins waiting" value={o.employeeWorkspaces.pendingLogins} hint="Invited, or no login yet" href="/workspaces/employees" tone="rose" icon={<UserCheck className="size-4" aria-hidden />} />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader title="Latest changes" description="Who gave or took away what, and when." />
          <CardBody>
            {o.recent.length ? (
              <ol className="space-y-3" data-testid="workspaces-recent">
                {o.recent.map((r) => (
                  <li key={r.id} className="flex gap-3 text-[0.8125rem]">
                    <Activity className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
                    <div className="min-w-0">
                      <div><span className="font-medium">{r.target}</span>: {r.summary}</div>
                      <div className="text-[0.6875rem] text-fg-subtle">{r.by ?? 'Someone'} · {new Date(r.at).toLocaleString()}</div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <p className="text-[0.8125rem] text-fg-muted">Nothing changed yet.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="How it works" />
          <CardBody className="space-y-2 text-[0.8125rem] text-fg-muted">
            <p><span className="font-medium text-fg">Console</span> gives your company its modules.</p>
            <p><span className="font-medium text-fg">You (Super Workspace)</span> pass any of them to an HR Workspace, or to one employee.</p>
            <p><span className="font-medium text-fg">HR Workspaces</span> look after their people. New employees get only the Employee Workspace basics; HR cannot give more.</p>
            <p><span className="font-medium text-fg">Employee Workspaces</span> and every HR person&apos;s <span className="font-medium text-fg">My Day</span> show the same basics.</p>
            <Link href="/workspaces/basics" className="inline-block pt-1 font-medium text-accent hover:underline">Review the basics</Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
