import type { EmployeeFiltersView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import type { Department } from '@/lib/types';
import { FiltersEditor } from './filters-editor';

const flatten = (list: Department[]): Department[] => list.flatMap((d) => [d, ...flatten(d.children ?? [])]);

export const metadata: Metadata = { title: 'Employees list filters' };

/**
 * Employees list filters (1 December 2026, Kunal): the Super Workspace decides what the staff status, department and
 * workspace dropdowns of the Employees list offer: names, order, hidden options, its own options and the rule behind
 * each. An HR Workspace edits them once the Super Workspace hands the area over (Admin Control Centre); everyone else
 * sees them read only.
 */
export default async function EmployeeFiltersPage() {
  const [view, departments, spaces] = await Promise.all([
    load<EmployeeFiltersView>('/employee-filters'),
    loadOptional<Department[]>('/org/departments'),
    loadOptional<{ items: { id: string; name: string }[] }>('/hr-workspaces?status=active'),
  ]);
  return (
    <>
      <PageHeader
        title="Employees list filters"
        description="The three dropdowns above the Employees list: staff status, department and workspace. Rename them, put the options in your order, hide the ones you do not use, add your own, and choose who each option shows. Every option shows how many people it matches."
      />
      <FiltersEditor
        view={view}
        departments={flatten(departments ?? []).map((d) => ({ id: d.id, name: d.name }))}
        hrWorkspaces={(spaces?.items ?? []).map((w) => ({ id: w.id, name: w.name }))}
      />
    </>
  );
}
