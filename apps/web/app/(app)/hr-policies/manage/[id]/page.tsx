import type { MyPolicies, PolicyAdminDetail } from '@crew/contracts';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { load, loadOptional } from '@/lib/api';
import type { Department, Employee, Page } from '@/lib/types';
import { PolicyEditor } from './policy-editor';

export const metadata: Metadata = { title: 'Edit policy' };

/** Create or edit a policy (Super Workspace, or an HR Workspace handed "Create and edit HR policies"). */
export default async function ManagePolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id !== 'new' && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const mine = await load<MyPolicies>('/hr-policies/mine');
  if (!mine.can.manage) redirect('/hr-policies');
  const [detail, departments, designations, hrWorkspaces, employees] = await Promise.all([
    id === 'new' ? null : load<PolicyAdminDetail>(`/hr-policies/admin/${id}`),
    loadOptional<Department[]>('/org/departments'),
    loadOptional<{ id: string; name: string }[]>('/designations'),
    loadOptional<{ items: { id: string; name: string }[] }>('/hr-workspaces?status=active'),
    loadOptional<Page<Employee>>('/employees?limit=200'),
  ]);
  const flat: { id: string; name: string }[] = [];
  const walk = (list: Department[] | null | undefined) => { for (const d of list ?? []) { flat.push({ id: d.id, name: d.name }); walk(d.children); } };
  walk(departments);
  return (
    <PolicyEditor
      key={detail ? `${detail.id}:${detail.rev}` : 'new'}
      detail={detail}
      isSuper={mine.level === 'super'}
      options={{
        departments: flat,
        designations: (designations ?? []).map((d) => ({ id: d.id, name: d.name })),
        hrWorkspaces: hrWorkspaces?.items ?? [],
        employees: (employees?.items ?? []).map((e) => ({ id: e.id, name: `${e.displayName}${e.employeeCode ? ` (${e.employeeCode})` : ''}` })),
      }}
    />
  );
}
