import { PageHeader } from '@crew/ui';
import { SamConnectChatButton } from '@/components/sam-connect-chat-button';
import { DeleteRecordButton } from '@/components/delete-record-button';
import { RoleTags } from '@/components/role-tags';
import { RoleTagsEditor } from '@/components/role-tags-editor';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { notFound } from 'next/navigation';
import { ApiError, api, load, loadOptional } from '@/lib/api';
import type { AttendanceRegistration, Department, Designation, Employee, EmployeeProfile, JobRecord, LeaveBalance, LeaveRequest, LegalEntity, LifecycleEvent, Location, LoginDetails, Me, OnboardingTask, Page } from '@/lib/types';
import { EmployeeStatus } from '../status';
import type { EmployeeRecord, EmployeeSkill, PageAccessView } from '@crew/contracts';
import { PageAccessCard } from './page-access-card';
import { RecordTab } from './record-tab';
import { ActivityTab, AtAGlance, type Summary360 } from './at-a-glance';
import { AttendanceCard, type DeviceOption, LoginCard, LoginControlCard, PhotoAvatar, type ShiftOption } from './profile-extras';
import { SkillsCard } from './skills-card';
import { CompensationCard, type CompensationView, InvitationCard } from './hire-cards';
import { EmploymentCard } from './employment-card';
import { ConfirmationCard } from '@/components/confirmation-decision';
import type { CompensationSettings, InvitationView } from '@crew/contracts';
import type { Catalogue, DocRow, MyDocAccess, RequestRow } from '../../documents/types';
import { DocumentsTab, JobTab, LeaveTab, OnboardingTab, OverviewTab } from './tabs';
import { AssetsTab, type EmployeeAsset, VerificationTab } from './hr-tabs';
import { CustomFieldsCard, type FieldValue } from '@/components/custom-fields-card';
import { PersonWeeklyOffCard } from '@/components/person-weekly-off';
import { PersonWfhCard } from '@/components/person-wfh';
import type { PersonWeeklyOffView, PersonWfhView } from '@crew/contracts';
import type { CaseRow } from '../../verification/types';

export const metadata: Metadata = { title: 'Employee' };

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'record', label: 'Record' },
  { key: 'job', label: 'Job & history' },
  { key: 'leave', label: 'Leave' },
  { key: 'documents', label: 'Documents' },
  { key: 'onboarding', label: 'Onboarding' },
  { key: 'verification', label: 'Verification' },
  { key: 'assets', label: 'Assets' },
  { key: 'activity', label: 'Activity' },
] as const;

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; confirm?: string }> }) {
  const { id } = await params;
  const { tab: rawTab, confirm } = await searchParams;
  let e: EmployeeProfile;
  try {
    e = await api<EmployeeProfile>(`/employees/${id}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    return load<never>(`/employees/${id}`);
  }
  const me = await load<Me>('/me');
  const has = (perm: string, feature: string) => Boolean(me.permissions[perm]) && me.features.includes(feature);
  // Verification is for HR with explicit access; an employee sees their own assets, not their own checks.
  const canBgv = has('bgv:view', 'background_verification') && !e.isSelf;
  const canAssets = has('assets:view', 'asset_management') && (me.permissions['assets:view'] !== 'own' || e.isSelf);
  const visible: Record<string, boolean> = { documents: e.can.readDocuments, leave: e.can.readLeave, onboarding: e.can.onboarding !== false, verification: canBgv, assets: canAssets };
  const tabs = TABS.filter((t) => visible[t.key] ?? true);
  const tab = tabs.find((t) => t.key === rawTab)?.key ?? 'overview';
  // Role tags (1 December 2026): the Super Workspace, or an HR Workspace it handed the Organization Hierarchy to.
  const canTag = e.can.update && !e.isSelf && Boolean((await loadOptional<{ canEdit: boolean }>('/org-hierarchy/can-edit'))?.canEdit);

  let content: React.ReactNode;
  if (tab === 'overview') {
    const editEmployment = e.can.update && !e.isSelf;
    const [summary, skills, registration, shifts, devices, login, fields, pageAccess, pay, paySettings, invitations, weeklyOff, wfh, people, designations, departments, locations, entities, employmentExtras] = await Promise.all([
      loadOptional<Summary360>(`/employees/${id}/360`),
      loadOptional<{ skills: EmployeeSkill[]; canEdit: boolean }>(`/employees/${id}/skills`),
      loadOptional<AttendanceRegistration>(`/employees/${id}/attendance-registration`),
      e.can.update ? loadOptional<ShiftOption[]>('/shifts/templates') : null,
      e.can.update ? loadOptional<DeviceOption[]>('/attendance/devices') : null,
      // Only people with users:manage get an answer; everyone else gets a 403 or 404 and sees no card.
      e.membershipId && !e.isSelf ? loadOptional<LoginDetails>(`/employees/${id}/login`) : null,
      loadOptional<FieldValue[]>(`/custom-fields/values/employee/${id}`),
      e.membershipId && !e.isSelf ? loadOptional<PageAccessView>(`/employees/${id}/page-access`) : null,
      // Add Employee redesign: the salary breakup (HR who add employees and payroll) and the welcome emails.
      !e.isSelf ? loadOptional<{ current: CompensationView | null; history: CompensationView[] }>(`/employees/${id}/compensation`) : null,
      !e.isSelf && e.can.update ? loadOptional<CompensationSettings>('/compensation/settings') : null,
      !e.isSelf && e.can.update ? loadOptional<{ items: InvitationView[]; mailReady: boolean }>(`/employees/${id}/invitations`) : null,
      // Issue #145: their weekly off (the default and their own exception); HR and the Super Workspace change it here.
      loadOptional<PersonWeeklyOffView>(`/attendance/weekly-off/people/${id}`),
      // Issue #191: their work from home days, next to the weekly off (HR and the Super Workspace change them here).
      loadOptional<PersonWfhView>(`/attendance/wfh/employees/${id}`),
      // Issue #149: the people HR can pick as Reports To and HR manager in Edit employment details.
      editEmployment ? loadOptional<Page<Employee>>('/employees?limit=200') : null,
      // Issue #161: the choices of Edit employment details, and the values of fields added to it in Form management.
      editEmployment ? loadOptional<Designation[]>('/designations') : null,
      editEmployment ? loadOptional<Department[]>('/org/departments') : null,
      editEmployment ? loadOptional<Location[]>('/org/locations') : null,
      editEmployment ? loadOptional<LegalEntity[]>('/org/legal-entities') : null,
      loadOptional<Record<string, string>>(`/employees/${id}/employment-extras`),
    ]);
    const named = (list: { id: string; name: string }[] | null) => (list ?? []).map((x) => ({ id: x.id, name: x.name }));
    const employmentOptions = { designations: named(designations), departments: named(departments), locations: named(locations), entities: named(entities) };
    const choices = (people?.items ?? []).filter((p) => p.status !== 'exited').map((p) => ({ id: p.id, displayName: p.displayName, employeeCode: p.employeeCode }));
    content = (
      <>
        {summary && <AtAGlance s={summary} />}
        {/* Probation until the Confirmed on date (10 December 2026): HR lets it go ahead or extends it. */}
        {e.status === 'probation' && e.confirmationDate && editEmployment && (
          <div className="mb-6"><ConfirmationCard employeeId={e.id} name={e.displayName} confirmationDate={e.confirmationDate} approved={Boolean(e.confirmationApproved)} autoOpen={confirm === '1'} /></div>
        )}
        <OverviewTab e={e} people={choices} options={employmentOptions} extras={employmentExtras ?? {}} />
        {!e.isSelf && <div className="mt-6"><EmploymentCard e={e} people={choices} options={employmentOptions} extras={employmentExtras ?? {}} /></div>}
        {(registration || login || weeklyOff || wfh || (!e.membershipId && e.can.update)) && (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {registration && <AttendanceCard e={e} reg={registration} shifts={shifts} devices={devices} canEdit={e.can.update} />}
            {weeklyOff && <PersonWeeklyOffCard view={weeklyOff} self={e.isSelf} />}
            {wfh && <PersonWfhCard view={wfh} self={e.isSelf} />}
            <LoginCard e={e} />
            {login && <LoginControlCard e={e} details={login} />}
            {pageAccess?.pages && <PageAccessCard employeeId={id} view={pageAccess} />}
          </div>
        )}
        {(pay || invitations) && (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {pay && <CompensationCard employeeId={id} data={pay} settings={paySettings} canEdit={e.can.update} joining={e.dateOfJoining ?? null}
              person={{ name: [e.firstName, e.lastName].filter(Boolean).join(' ') || e.displayName, joining: e.dateOfJoining ?? null, position: e.designationName ?? null, department: e.departmentName ?? null }} />}
            {invitations && <InvitationCard e={{ id, displayName: e.displayName, workEmail: e.workEmail ?? null, personalEmail: e.personalEmail ?? null, signedIn: Boolean(login?.lastLoginAt) || (login ? !login.mustChangePassword : false) }} data={invitations} canSend={Boolean(me.permissions['users:manage'])} />}
          </div>
        )}
        {fields && fields.length > 0 && <div className="mt-6"><CustomFieldsCard entity="employee" recordId={id} initial={fields} path={`/employees/${id}`} /></div>}
        {skills && <SkillsCard employeeId={id} initial={skills.skills} canEdit={skills.canEdit} />}
      </>
    );
  } else if (tab === 'record') {
    content = <RecordTab record={await load<EmployeeRecord>(`/employees/${id}/record`)} />;
  } else if (tab === 'activity') {
    content = <ActivityTab s={await load<Summary360>(`/employees/${id}/360`)} />;
  } else if (tab === 'job') {
    const [history, reports, departments, entities, locations, designations, managers] = await Promise.all([
      load<{ records: JobRecord[]; events: LifecycleEvent[] }>(`/employees/${id}/history`),
      load<Employee[]>(`/employees/${id}/reports`),
      e.can.lifecycle ? loadOptional<Department[]>('/org/departments') : null,
      e.can.lifecycle ? loadOptional<LegalEntity[]>('/org/legal-entities') : null,
      e.can.lifecycle ? loadOptional<Location[]>('/org/locations') : null,
      e.can.lifecycle ? loadOptional<Designation[]>('/designations') : null,
      e.can.lifecycle ? loadOptional<Page<Employee>>('/employees?limit=200') : null,
    ]);
    content = (
      <JobTab
        e={e} history={history} reports={reports} departments={departments ?? []} entities={entities ?? []} locations={locations ?? []}
        designations={designations ?? []} managers={(managers?.items ?? []).filter((m) => m.id !== e.id)}
      />
    );
  } else if (tab === 'leave') {
    const [balances, requests] = await Promise.all([
      load<{ year: number; balances: LeaveBalance[] }>(`/leave/balances?employeeId=${id}`),
      load<LeaveRequest[]>(`/leave/requests?scope=visible&employeeId=${id}&limit=50`),
    ]);
    content = <LeaveTab balances={balances} requests={requests} />;
  } else if (tab === 'verification') {
    content = <VerificationTab employeeId={id} cases={await load<CaseRow[]>(`/employees/${id}/bgv`)} canCreate={Boolean(me.permissions['bgv:create'])} />;
  } else if (tab === 'assets') {
    content = <AssetsTab assets={await load<EmployeeAsset[]>(`/employees/${id}/assets`)} canAssign={Boolean(me.permissions['assets:create'])} />;
  } else if (tab === 'documents') {
    const [documents, requests, mine, catalogue] = await Promise.all([
      load<DocRow[]>(`/employees/${id}/documents`),
      loadOptional<{ items: RequestRow[] }>(`/document-requests?scope=all&employeeId=${id}&limit=100`),
      loadOptional<MyDocAccess>('/documents/access/mine'),
      loadOptional<Catalogue>('/documents/catalogue'),
    ]);
    const mayRequest = !e.isSelf && !!catalogue && (mine?.level === 'super_workspace' || (mine?.level === 'hr_workspace' && !!mine.access?.request));
    content = <DocumentsTab e={e} documents={documents} requests={requests?.items ?? []} catalogue={mayRequest ? catalogue : null} />;
  } else {
    content = <OnboardingTab e={e} tasks={await load<OnboardingTask[]>(`/onboarding/employees/${id}/tasks`)} />;
  }

  return (
    <>
      <div className="mb-2 text-[0.8125rem]"><Link href="/employees" className="text-fg-subtle hover:text-fg">Employees</Link></div>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <PhotoAvatar e={e} size={56} />
            <span>
              <span className="block">{e.displayName}</span>
              <span className="block text-sm font-normal text-fg-muted">{[e.designationName, e.departmentName, e.locationName].filter(Boolean).join(' · ') || 'No placement yet'}</span>
              {(e.roleTags?.length || canTag) ? (
                <span className="mt-1.5 flex flex-wrap items-center gap-2 text-sm font-normal">
                  <RoleTags tags={e.roleTags} size="sm" />
                  {canTag && <RoleTagsEditor employeeId={e.id} name={[e.firstName, e.lastName].filter(Boolean).join(' ') || e.displayName} tags={e.roleTags ?? []} designation={e.designationName} department={e.departmentName} compact />}
                </span>
              ) : null}
            </span>
          </span>
        }
        actions={<span className="flex flex-wrap items-center gap-3">{!e.isSelf && <SamConnectChatButton membershipId={e.membershipId} name={e.displayName} />}<Link className="text-sm font-medium text-accent hover:underline" href={`/profile/${e.id}`}>Full profile</Link>{me.levels.super && <Link className="text-sm font-medium text-accent hover:underline" href={`/workspaces/employees/${e.id}`} data-testid="employee-access-link">Access and features</Link>}<span className="font-mono text-xs text-fg-subtle">{e.employeeCode}</span><EmployeeStatus status={e.status} /><DeleteRecordButton kind="employee" id={e.id} name={[e.firstName, e.lastName].filter(Boolean).join(' ')} after="/employees" /></span>}
      />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-border" aria-label="Employee sections">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/employees/${id}?tab=${t.key}`}
            aria-current={t.key === tab ? 'page' : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[0.8438rem] ${t.key === tab ? 'border-accent font-medium text-fg' : 'border-transparent text-fg-muted hover:text-fg'}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {content}
    </>
  );
}
