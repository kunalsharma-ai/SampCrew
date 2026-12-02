import type { HrWorkspaceControlDetail } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, PageHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../../guard';
import { loginLabel, loginTone } from '../../login-status';
import { FeatureBoard, FieldRulesEditor, LoginCard } from '../../ui';

export const metadata: Metadata = { title: 'HR Workspace' };

/** One HR Workspace in full: admins and their logins, every feature as a badge, its employees and its field rules. */
export default async function HrWorkspaceControlPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab = 'features' } = await searchParams;
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const w = await load<HrWorkspaceControlDetail>(`/workspace-control/hr-workspaces/${id}`);
  const tabs = [
    { key: 'features', label: `Features (${w.featureCount})` },
    { key: 'people', label: `Employees (${w.employees.length})` },
    { key: 'admins', label: `Admins & logins (${w.admins.length})` },
    { key: 'fields', label: 'Field rules' },
  ];
  return (
    <div className="crew-workspaces" data-testid="hr-workspace-detail">
      <PageHeader eyebrow={<Link href="/workspaces/hr" className="hover:underline">HR Workspaces</Link>} title={w.name}
        description={w.description || `${w.members} members · ${w.featureCount} features · created ${w.createdAt ? new Date(w.createdAt).toLocaleDateString() : ''}`}
        actions={<Badge tone={w.status === 'active' ? 'success' : 'warning'} dot>{w.status === 'active' ? 'Active' : 'Suspended'}</Badge>} />
      <WorkspacesTabs active="hr" />
      <div className="mb-5 flex flex-wrap gap-1.5" role="tablist" aria-label="HR Workspace">
        {tabs.map((t) => (
          <Link key={t.key} href={`/workspaces/hr/${id}?tab=${t.key}`} role="tab" aria-selected={tab === t.key} data-testid={`hr-tab-${t.key}`}
            className={`rounded-lg border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors ${tab === t.key ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg'}`}>{t.label}</Link>
        ))}
      </div>
      {tab === 'features' && (
        <Card><CardHeader title="Features this HR Workspace gets" description="Default: given when it was set up. Added: given later by the Super Workspace. Switch one to give or take it away." />
          <CardBody><FeatureBoard id={w.id} features={w.features} version={w.version} editable={w.status === 'active' && Boolean(me.permissions['hierarchy:manage'])} /></CardBody></Card>
      )}
      {tab === 'people' && (
        <Card><CardHeader title="Employees" description="Default sections come from the Employee Workspace basics; added and removed ones are your personal overrides." />
          <Table aria-label="Employees of this HR Workspace">
            <THead><TR><TH>Employee</TH><TH>Login</TH><TH>Default</TH><TH>Added</TH><TH>Removed</TH></TR></THead>
            <TBody>
              {w.employees.map((e) => (
                <TR key={e.employeeId}>
                  <TD><Link href={`/workspaces/employees/${e.employeeId}`} className="font-medium hover:underline">{e.name}</Link><div className="text-[0.6875rem] text-fg-subtle">{e.code}</div></TD>
                  <TD><Badge tone={loginTone(e.login)}>{loginLabel(e.login)}</Badge></TD>
                  <TD className="tabular">{e.defaults}</TD>
                  <TD className="tabular">{e.added ? <Badge tone="success">+{e.added}</Badge> : 0}</TD>
                  <TD className="tabular">{e.removed ? <Badge tone="danger">-{e.removed}</Badge> : 0}</TD>
                </TR>
              ))}
              {!w.employees.length && <TR><TD colSpan={5} className="text-center text-fg-muted">No employees in this HR Workspace yet.</TD></TR>}
            </TBody>
          </Table>
        </Card>
      )}
      {tab === 'admins' && (
        <div className="grid gap-4 md:grid-cols-2">
          {w.admins.map((a) => (
            <Card key={a.membershipId}><CardHeader title={a.name ?? 'HR Workspace admin'} description="HR Workspace" /><CardBody><LoginCard membershipId={a.membershipId} login={a.login} name={a.name ?? 'This admin'} /></CardBody></Card>
          ))}
          {!w.admins.length && <p className="text-[0.8125rem] text-fg-muted">No admins yet. Name them under <Link className="text-accent hover:underline" href={`/hr-workspaces/${w.id}`}>Create &amp; set up HR Workspaces</Link>.</p>}
        </div>
      )}
      {tab === 'fields' && (
        <Card><CardHeader title="Add Employee field rules for this HR Workspace" /><CardBody><FieldRulesEditor scope={w.id} rows={w.fieldRules.rows} scopeName={w.name} /></CardBody></Card>
      )}
    </div>
  );
}
