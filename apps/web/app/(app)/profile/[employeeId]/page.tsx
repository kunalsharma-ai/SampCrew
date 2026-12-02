import { buttonClass, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { redirect } from 'next/navigation';
import { load, loadOptional } from '@/lib/api';
import type { Department, Designation, Employee, FullProfile, LegalEntity, Location, Me, Page } from '@/lib/types';
import type { ProfessionalOptions } from '../professional-form';
import { ProfileView } from '../profile-view';

export const metadata: Metadata = { title: 'Employee profile' };

export default async function FullProfilePage({ params, searchParams }: { params: Promise<{ employeeId: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ employeeId }, { tab }] = await Promise.all([params, searchParams]);
  const [profile, me] = await Promise.all([load<FullProfile>(`/profile/${employeeId}`), load<Me>('/me')]);
  if (profile.self) redirect(`/profile${tab ? `?tab=${tab}` : ''}`);
  // The Super Workspace and HR change job and reporting details here too (1 December 2026): the choices for the form.
  let options: ProfessionalOptions | null = null;
  if (profile.can.editJob || profile.can.editContact) {
    const [designations, departments, locations, entities, people] = await Promise.all([
      loadOptional<Designation[]>('/designations'),
      loadOptional<Department[]>('/org/departments'),
      loadOptional<Location[]>('/org/locations'),
      loadOptional<LegalEntity[]>('/org/legal-entities'),
      loadOptional<Page<Employee>>('/employees?limit=200'),
    ]);
    options = {
      designations: (designations ?? []).map((d) => ({ id: d.id, name: d.name })),
      departments: (departments ?? []).map((d) => ({ id: d.id, name: d.name })),
      locations: (locations ?? []).map((d) => ({ id: d.id, name: d.name })),
      entities: (entities ?? []).map((d) => ({ id: d.id, name: d.name })),
      people: (people?.items ?? []).filter((x) => x.status !== 'exited').map((x) => ({ id: x.id, name: x.legalName || `${x.firstName} ${x.lastName}`.trim(), designation: x.designationName })),
    };
  }
  const manageFields = Boolean(me.permissions['fields:manage']) && (profile.can.editDirect || profile.can.editJob);
  return (
    <>
      <PageHeader
        eyebrow={<Link href={`/employees/${employeeId}`} className="hover:underline">Employee record</Link>}
        title={profile.employee.legalName || profile.employee.name}
        description={profile.can.editDirect ? 'You can change every section directly. The employee is told, and every change is audited.' : 'Read only.'}
        actions={manageFields ? <Link className={buttonClass('secondary')} href="/settings/forms?form=employee_profile" data-testid="manage-profile-fields">Add, hide or require profile fields</Link> : undefined}
      />
      <ProfileView profile={profile} tab={tab} options={options} />
    </>
  );
}
