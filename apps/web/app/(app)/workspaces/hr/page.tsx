import type { HrWorkspaceCard, WorkspaceControlOverview } from '@crew/contracts';
import { Badge, Card, CardBody, EmptyState, PageHeader } from '@crew/ui';
import { ArrowRight, Network, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';

export const metadata: Metadata = { title: 'HR Workspaces' };

/** Every HR Workspace as a card: members, features, status and admins at a glance. */
export default async function HrWorkspacesListPage() {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const [{ items }, o] = await Promise.all([
    load<{ items: HrWorkspaceCard[] }>('/workspace-control/hr-workspaces'),
    load<WorkspaceControlOverview>('/workspace-control/overview'),
  ]);
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="HR Workspaces" description="Each HR Workspace with its people and the modules you gave it. Open one to see its menu, what it gets, what is not given yet, and change it."
        actions={me.permissions['hierarchy:manage'] ? <Link href="/hr-workspaces?create=hr-workspace" className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[0.8125rem] font-semibold text-accent-fg shadow-card hover:opacity-90"><Plus className="size-4" aria-hidden /> New HR Workspace</Link> : null} />
      <WorkspacesTabs active="hr" />
      {items.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="hr-workspace-cards">
          {items.map((w) => (
            <Link key={w.id} href={`/workspaces/hr/${w.id}`} className="group block" data-testid={`hr-card-${w.id}`}>
              <Card className="crew-ws-card h-full transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-pop">
                <CardBody className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 p-2.5 text-white shadow-card"><Network className="size-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{w.name}</div>
                      <div className="text-[0.75rem] text-fg-muted">{w.code ? `${w.code} · ` : ''}{w.admins.map((a) => a.name).filter(Boolean).join(', ') || 'No admin yet'}</div>
                    </div>
                    <Badge tone={w.status === 'active' ? 'success' : 'warning'} dot>{w.status === 'active' ? 'Active' : 'Suspended'}</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-lg bg-bg-subtle py-2"><div className="text-lg font-semibold tabular">{w.members}</div><div className="text-[0.6875rem] text-fg-muted">Members</div></div>
                    <div className="rounded-lg bg-bg-subtle py-2"><div className="text-lg font-semibold tabular" data-testid={`hr-card-modules-${w.id}`}>{w.features}<span className="text-[0.75rem] font-normal text-fg-subtle"> / {o.features.available}</span></div><div className="text-[0.6875rem] text-fg-muted">Modules given</div></div>
                  </div>
                  <div className="flex items-center justify-end gap-1 text-[0.75rem] font-medium text-accent">See what it gets <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden /></div>
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      ) : <EmptyState icon={<Network className="size-6" aria-hidden />} title="No HR Workspaces yet" description="Create one for a branch or a department; it gets the features you choose and its own admins." />}
    </div>
  );
}
