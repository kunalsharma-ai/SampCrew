import type { EmployeeDefaultsView } from '@crew/contracts';
import { Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';
import { DefaultsEditor } from '../ui';

export const metadata: Metadata = { title: 'Features & permissions' };

/** The Employee Workspace basics: what every employee (and every HR person's My Day) gets. */
export default async function BasicsPage() {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const view = await load<EmployeeDefaultsView>('/workspace-control/employee-defaults');
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="Features & permissions" description="The Employee Workspace basics: the sections every employee gets, and every HR Workspace person sees in My Day. A new employee always starts with these; only you can give someone more." />
      <WorkspacesTabs active="basics" />
      <Card><CardHeader title="Employee Workspace basics" description="Grouped like the menu. Always-on sections cannot be switched off." /><CardBody><DefaultsEditor view={view} /></CardBody></Card>
    </div>
  );
}
