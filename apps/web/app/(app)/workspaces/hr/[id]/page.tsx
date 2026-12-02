import type { FormSummary, HrWorkspaceControlDetail, WorkspaceAccessMap, WorkspacePermissionsView } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, PageHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import { explorerOf, notGivenOf, tabsOfModules, tabsOfSwitches } from '@/lib/permission-centre';
import type { Me } from '@/lib/types';
import { PermissionsEditor } from '../../../settings/workspace-permissions/permissions-editor';
import { MenuExplorer, NotGiven, Summary, SyncBadge } from '../../centre';
import { FormsTable, SectionTabs } from '../../fields';
import { superOnly, WorkspacesTabs } from '../../guard';
import { loginLabel, loginTone } from '../../login-status';
import { FeatureBoard, FieldRulesEditor, LoginCard } from '../../ui';

export const metadata: Metadata = { title: 'HR Workspace' };

const TABS = ['overview', 'modules', 'permissions', 'fields', 'people', 'admins'] as const;
type Tab = (typeof TABS)[number];

/**
 * One HR Workspace in the permission centre (2 December 2026, Kunal): what it gets and what it does not get yet, its
 * menu exactly as its people see it with every tab explained, its modules and permission switches with what each one
 * shows, its fields, its employees and its admins. Everything here changes the HR Workspace view only: its people's
 * My Day follows the Employee Workspace rules.
 */
export default async function HrWorkspaceControlPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as Tab) : 'overview';
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const [w, map] = await Promise.all([
    load<HrWorkspaceControlDetail>(`/workspace-control/hr-workspaces/${id}`),
    load<WorkspaceAccessMap>(`/workspace-control/access-map?level=hr&hrWorkspaceId=${id}`),
  ]);
  const groups = explorerOf(map);
  const tabCount = groups.reduce((n, g) => n + g.tabs.length, 0);
  const editable = w.status === 'active' && Boolean(me.permissions['hierarchy:manage']);
  const base = `/workspaces/hr/${id}?`;
  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'What it gets' },
    { key: 'modules', label: `Modules (${w.featureCount})` },
    { key: 'permissions', label: `Permissions (${map.switches.on}/${map.switches.total})` },
    { key: 'fields', label: 'Fields & sections' },
    { key: 'people', label: `Employees (${w.employees.length})` },
    { key: 'admins', label: `Admins & logins (${w.admins.length})` },
  ];
  return (
    <div className="crew-workspaces" data-testid="hr-workspace-detail">
      <PageHeader eyebrow={<Link href="/workspaces/hr" className="hover:underline">HR Workspaces</Link>} title={w.name}
        description={w.description || `${w.members} members · created ${w.createdAt ? new Date(w.createdAt).toLocaleDateString() : ''}`}
        actions={<div className="flex flex-wrap items-center gap-2"><SyncBadge sync={map.sync} /><Badge tone={w.status === 'active' ? 'success' : 'warning'} dot>{w.status === 'active' ? 'Active' : 'Suspended'}</Badge></div>} />
      <WorkspacesTabs active="hr" />
      <SectionTabs label="HR Workspace" tabs={tabs.map((t) => ({ ...t, href: `${base}tab=${t.key}`, testId: `hr-tab-${t.key}` }))} active={tab} />

      {tab === 'overview' && (
        <div className="space-y-5">
          <Summary map={map} tabs={tabCount} people={w.employees.length} base={base} />
          <Card>
            <CardHeader title={`The ${w.name} menu`} description="Exactly what its HR Workspace admins see in the HR Workspace view. Click a tab to see the screen it opens, what it is for, and which module or permission puts it there." />
            <CardBody><MenuExplorer groups={groups} title={`${w.name} menu`} /></CardBody>
          </Card>
          <Card>
            <CardHeader title="Not given yet" description="Modules your company has that this HR Workspace does not get. Give one on the Modules tab; its tabs appear in their menu at once." />
            <CardBody><NotGiven items={notGivenOf(map)} href={editable ? `${base}tab=modules` : undefined} /></CardBody>
          </Card>
          <Card>
            <CardHeader title="My Day stays separate" />
            <CardBody className="space-y-1.5 text-[0.8125rem] text-fg-muted">
              <p>The people of {w.name} also have <span className="font-medium text-fg">My Day</span>: their own attendance, leave, requests and approvals as an employee.</p>
              <p>My Day follows the <Link className="font-medium text-accent hover:underline" href={`/workspaces/employee-workspace?hr=${id}`}>Employee Workspace rules</Link>, never this HR Workspace&apos;s modules or permissions, so nothing you change here changes anyone&apos;s My Day.</p>
            </CardBody>
          </Card>
        </div>
      )}

      {tab === 'modules' && (
        <Card><CardHeader title="Modules this HR Workspace gets" description="Default: given when it was set up. Added: given later. Each module says which tabs it shows in their menu. Switch one to give it or take it away; it saves at once." />
          <CardBody><FeatureBoard id={w.id} features={w.features} version={w.version} editable={editable} opens={tabsOfModules()} /></CardBody></Card>
      )}

      {tab === 'permissions' && <Permissions id={id} name={w.name} canEdit={Boolean(me.permissions['hierarchy:manage'])} />}

      {tab === 'fields' && <Fields id={id} name={w.name} rules={w.fieldRules.rows} />}

      {tab === 'people' && (
        <Card><CardHeader title="Employees" description="Default sections come from the Employee Workspace rules; added and removed ones are your changes for one person." />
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
    </div>
  );
}

/** The Workspace Permissions switches of this HR Workspace, with the tabs each switch shows. */
async function Permissions({ id, name, canEdit }: { id: string; name: string; canEdit: boolean }) {
  const view = await load<WorkspacePermissionsView>(`/workspace-permissions?level=hr&groupId=${id}`);
  return (
    <div className="space-y-3">
      <p className="text-[0.8125rem] text-fg-muted">What the admins of {name} may do. A switch can only take away: a module that is not given stays off whatever its switches say. Press Save Changes to apply; everyone in {name} gets it at once.</p>
      <PermissionsEditor key={`${view.groupId}:${view.updatedAt ?? ''}`} view={view} canEdit={canEdit} embedded opens={tabsOfSwitches('hr')} />
    </div>
  );
}

/** Predefined and special fields of the forms this HR Workspace uses, and its Add Employee field rules. */
async function Fields({ id, name, rules }: { id: string; name: string; rules: HrWorkspaceControlDetail['fieldRules']['rows'] }) {
  const forms = (await loadOptional<FormSummary[]>('/forms')) ?? [];
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Forms the HR Workspace uses" description="Predefined fields come with SampCrew; special fields are the ones your company added. Open a form to add, rename, hide or require fields." />
        <CardBody><FormsTable forms={forms.filter((f) => f.levels.includes('hr'))} /></CardBody>
      </Card>
      <Card>
        <CardHeader title={`Add Employee field rules for ${name}`} description="Hide, require or lock a field of the Add Employee form for this HR Workspace only, or follow the rule for every HR Workspace." />
        <CardBody><FieldRulesEditor scope={id} rows={rules} scopeName={name} /></CardBody>
      </Card>
    </div>
  );
}
