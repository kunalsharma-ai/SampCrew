import type { EmployeeDefaultsView, FormSummary, HrWorkspaceCard, WorkspaceAccessMap, WorkspaceControlOverview, WorkspacePermissionsView } from '@crew/contracts';
import { Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import { explorerOf, tabsOfSwitches } from '@/lib/permission-centre';
import { MENU_TAB_HREFS, flatNav, NAV } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { PermissionsEditor } from '../../settings/workspace-permissions/permissions-editor';
import { MenuExplorer, Summary, SyncBadge } from '../centre';
import { FormsTable, SectionTabs } from '../fields';
import { superOnly, WorkspacesTabs } from '../guard';
import { DefaultsEditor } from '../ui';

export const metadata: Metadata = { title: 'Employee Workspace rules' };

const TABS = ['overview', 'sections', 'permissions', 'fields'] as const;
type Tab = (typeof TABS)[number];
const LABEL = new Map(flatNav(NAV).map((i) => [i.href, i.employeeLabel ?? i.label] as const));

/**
 * The Employee Workspace rules (2 December 2026, Kunal): what every Employee Workspace gets, and every HR Workspace
 * person's My Day too: the menu exactly as an employee sees it with every tab explained, the predefined sections and the
 * special ones, the Employee Workspace permission switches, and the fields of the forms employees fill in.
 */
export default async function EmployeeWorkspaceRulesPage({ searchParams }: { searchParams: Promise<{ tab?: string; hr?: string }> }) {
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as Tab) : 'overview';
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const spaces = await load<{ items: HrWorkspaceCard[] }>('/workspace-control/hr-workspaces');
  const hr = sp.hr && spaces.items.some((w) => w.id === sp.hr) ? sp.hr : 'central';
  const map = await load<WorkspaceAccessMap>(`/workspace-control/access-map?level=employee&hrWorkspaceId=${hr}`);
  const groups = explorerOf(map);
  const base = `/workspaces/employee-workspace?${hr !== 'central' ? `hr=${hr}&` : ''}`;
  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'What they get' },
    { key: 'sections', label: `Sections (${map.sections.length})` },
    { key: 'permissions', label: `Permissions (${map.switches.on}/${map.switches.total})` },
    { key: 'fields', label: 'Fields' },
  ];
  return (
    <div className="crew-workspaces" data-testid="employee-workspace-rules">
      <PageHeader eyebrow="Super Workspace" title="Employee Workspace rules"
        description="What every employee gets, and every HR Workspace person in My Day. A new employee always starts with these; only you change them."
        actions={<SyncBadge sync={map.sync} />} />
      <WorkspacesTabs active="employee" />
      <SectionTabs label="Employee Workspace" tabs={tabs.map((t) => ({ ...t, href: `${base}tab=${t.key}`, testId: `emp-tab-${t.key}` }))} active={tab} />

      {tab === 'overview' && (
        <div className="space-y-5">
          <form className="flex flex-wrap items-center gap-2 text-[0.8125rem]" action="/workspaces/employee-workspace">
            <label htmlFor="emp-hr" className="text-fg-muted">Show the menu of employees in</label>
            <select id="emp-hr" name="hr" defaultValue={hr} className="h-9 rounded-lg border border-border bg-surface px-2" data-testid="emp-hr-select">
              <option value="central">No HR Workspace (central group)</option>
              {spaces.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <button className="h-9 rounded-lg bg-accent px-3 font-semibold text-accent-fg">Show</button>
          </form>
          <Summary map={map} tabs={groups.reduce((n, g) => n + g.tabs.length, 0)} base={base} />
          <Card>
            <CardHeader title={`What an employee of ${map.name} sees`} description="The Employee Workspace menu, and the My Day menu of HR Workspace people there. Click a tab to see the screen it opens and why it is there." />
            <CardBody><MenuExplorer groups={groups} title="Employee Workspace menu" testId="employee-explorer" /></CardBody>
          </Card>
          <Card>
            <CardHeader title="How it fits together" />
            <CardBody className="space-y-1.5 text-[0.8125rem] text-fg-muted">
              <p><span className="font-medium text-fg">Sections</span> decide which of their own pages employees have (Leave, Expenses, Payslips ...). Some are always on.</p>
              <p><span className="font-medium text-fg">Modules</span> come from your plan and, for employees of an HR Workspace, from what you gave that HR Workspace.</p>
              <p><span className="font-medium text-fg">Permissions</span> switch single actions off for every Employee Workspace (applying for leave, punching in ...).</p>
              <p>For one person only, open them under <Link href="/workspaces/employees" className="font-medium text-accent hover:underline">Employee Workspaces</Link> and give or take a section.</p>
            </CardBody>
          </Card>
        </div>
      )}

      {tab === 'sections' && <Sections map={map} />}

      {tab === 'permissions' && <Permissions canEdit={Boolean(me.permissions['hierarchy:manage'])} />}

      {tab === 'fields' && <Fields />}
    </div>
  );
}

async function Sections({ map }: { map: WorkspaceAccessMap }) {
  const [view, overview] = await Promise.all([
    load<EmployeeDefaultsView>('/workspace-control/employee-defaults'),
    loadOptional<WorkspaceControlOverview>('/workspace-control/overview'),
  ]);
  const extra = map.menu.employeeExtra.filter((h) => MENU_TAB_HREFS.includes(h));
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Predefined sections" description="Every Employee Workspace (and every My Day) gets these. Always-on ones cannot be switched off. Press Save to apply to everyone at once." />
        <CardBody><DefaultsEditor view={view} /></CardBody>
      </Card>
      <Card>
        <CardHeader title="Special sections" description="Extra you gave on top of the predefined set." />
        <CardBody className="space-y-3 text-[0.8125rem]" data-testid="special-sections">
          <div>
            <div className="font-medium">Extra tabs opened to every Employee Workspace</div>
            {extra.length ? <ul className="mt-1 flex flex-wrap gap-1.5">{extra.map((h) => <li key={h} className="rounded-full bg-success-subtle px-2.5 py-0.5 text-[0.75rem] text-success">{LABEL.get(h) ?? h}</li>)}</ul> : <p className="text-fg-muted">None yet.</p>}
            <Link href="/workspaces/menu" className="mt-1 inline-block text-[0.75rem] font-medium text-accent hover:underline">Open a tab to every Employee Workspace in Menu management</Link>
          </div>
          <div>
            <div className="font-medium">Given to one person only</div>
            <p className="text-fg-muted">{overview ? `${overview.overrides.added} sections added and ${overview.overrides.removed} taken away for single people.` : 'Sections added or taken away for single people.'}</p>
            <Link href="/workspaces/employees?overridden=true" className="mt-1 inline-block text-[0.75rem] font-medium text-accent hover:underline">See who has their own sections</Link>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

async function Permissions({ canEdit }: { canEdit: boolean }) {
  const view = await load<WorkspacePermissionsView>('/workspace-permissions?level=employee');
  return (
    <div className="space-y-3">
      <p className="text-[0.8125rem] text-fg-muted">What every Employee Workspace may do, and every HR Workspace person in My Day. Switches only take away. Press Save Changes to apply to everyone at once.</p>
      <PermissionsEditor key={view.updatedAt ?? 'never'} view={view} canEdit={canEdit} embedded opens={tabsOfSwitches('employee')} />
    </div>
  );
}

async function Fields() {
  const forms = (await loadOptional<FormSummary[]>('/forms')) ?? [];
  return (
    <Card>
      <CardHeader title="Forms employees fill in" description="Predefined fields come with SampCrew; special fields are the ones your company added. Open a form to add, rename, hide or require fields." />
      <CardBody><FormsTable forms={forms.filter((f) => f.levels.includes('employee'))} /></CardBody>
    </Card>
  );
}
