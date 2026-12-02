import type { OrgChartView } from '@crew/contracts';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import type { Department, Me } from '@/lib/types';
import { OrgHierarchyView } from './org-hierarchy-view';

export const metadata: Metadata = { title: 'Organization Hierarchy' };

/** Every workspace (Super, HR and Employee) sees the company tree; the Super Workspace builds it. */
export default async function OrganizationHierarchyPage() {
  const [chart, me] = await Promise.all([load<OrgChartView>('/org-hierarchy'), load<Me>('/me')]);
  const departments = chart.canEdit ? await loadOptional<Department[]>('/org/departments') : null;
  const flat: { id: string; name: string }[] = [];
  const walk = (list: Department[] | null | undefined) => { for (const d of list ?? []) { flat.push({ id: d.id, name: d.name }); walk(d.children); } };
  walk(departments);
  const read = me.permissions['employees:read'];
  return <OrgHierarchyView chart={chart} departments={flat} canOpenProfiles={Boolean(read) && read !== 'own'} />;
}
