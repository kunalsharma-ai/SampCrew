import type { FieldRulesView, HrWorkspaceCard } from '@crew/contracts';
import { Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';
import { FieldRulesEditor } from '../ui';

export const metadata: Metadata = { title: 'Field management' };

/** Field rules for the Add Employee form: for every HR Workspace, or one of them. */
export default async function FieldsPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const { scope = 'all' } = await searchParams;
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const [view, spaces] = await Promise.all([
    load<FieldRulesView>(`/workspace-control/field-rules?scope=${encodeURIComponent(scope)}`),
    load<{ items: HrWorkspaceCard[] }>('/workspace-control/hr-workspaces'),
  ]);
  const name = scope === 'all' ? 'every HR Workspace' : spaces.items.find((w) => w.id === scope)?.name ?? 'this HR Workspace';
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="Field management" description="Hide, require or lock the fields of the Add Employee form, for every HR Workspace or one of them. A locked field is filled only by you." />
      <WorkspacesTabs active="fields" />
      <div className="mb-4 flex flex-wrap gap-1.5" data-testid="field-scopes">
        {[{ id: 'all', name: 'All HR Workspaces' }, ...spaces.items].map((w) => (
          <Link key={w.id} href={`/workspaces/fields?scope=${w.id}`} aria-current={scope === w.id ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-[0.75rem] font-medium ${scope === w.id ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg'}`}>{w.name}</Link>
        ))}
      </div>
      <Card><CardHeader title={`Fields for ${name}`} description={view.updatedAt ? `Last changed${view.updatedBy ? ` by ${view.updatedBy}` : ''} on ${new Date(view.updatedAt).toLocaleDateString()}` : undefined} />
        <CardBody><FieldRulesEditor key={scope} scope={scope} rows={view.rows} scopeName={name} /></CardBody></Card>
    </div>
  );
}
