'use client';
import type { OfferTemplateView } from '@crew/contracts';
import type { CustomFieldDefinition, EmployeeFilterCounts, EmployeeFilterDropdown, EmployeeFilterDropdownView, SavedView, ViewState } from '@crew/contracts';
import { Alert, Avatar, Button, Card, type DataColumn, DataTable, EmptyState, Input, buttonClass } from '@crew/ui';
import { Contact, Copy, Download, FilePen, Search, SlidersHorizontal, Trash2, UserPlus, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { RoleTags } from '@/components/role-tags';
import { SavedViews } from '@/components/saved-views';
import { photoUrl } from '@/lib/photo';
import { useCreateParam } from '@/lib/use-create-param';
import type { Department, Designation, Employee, LegalEntity, Location, OnboardingTemplate, Page } from '@/lib/types';
import type { Structure } from '../payroll/types';
import type { DeviceOption, ShiftOption } from './[id]/profile-extras';
import { TemporaryPassword } from './[id]/profile-extras';
import { discardHireDraftAction } from './actions';
import { BulkChange } from './bulk-change';
import { ImportEmployeesButton } from './import-employees';
import type { CompensationSettings, EmployeeFormSettings, RoleTagKind } from '@crew/contracts';
import type { AssignOptions } from '../onboarding-documents/types';
import { type AssetOption, type EmployeeDraft, HIRE_STEPS, HireWizard, type LeavePolicyOption } from './hire-wizard';
import { EmployeeStatus } from './status';
import { FilterMenu } from './filter-menu';
import { DEFAULT_COLUMNS, viewUrl } from './view-url';

export type { EmployeeDraft };
const TYPE_LABEL: Record<string, string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern', temporary: 'Temporary' };
const muted = (v: string | null | undefined) => <span className="text-fg-muted">{v ?? '—'}</span>;
const COLUMNS: DataColumn<Employee>[] = [
  {
    key: 'name', label: 'Name', sort: 'name', required: true,
    render: (e) => (
      <Link href={`/employees/${e.id}`} className="flex items-center gap-3" onClick={(ev) => ev.stopPropagation()}>
        <Avatar name={e.legalName ?? e.displayName} size={32} src={photoUrl(e)} />
        <span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-medium">{e.legalName ?? e.displayName}<RoleTags tags={e.roleTags} size="xs" max={2} /></span>
          <span className="block text-xs text-fg-subtle">{e.designationName ?? 'No designation'}{e.membershipId ? '' : ' · no SampCrew login'}</span>
        </span>
      </Link>
    ),
  },
  { key: 'code', label: 'Code', sort: 'code', className: 'font-mono text-xs text-fg-muted', render: (e) => e.employeeCode },
  { key: 'designation', label: 'Designation', render: (e) => muted(e.designationName) },
  { key: 'department', label: 'Department', sort: 'department', render: (e) => muted(e.departmentName) },
  { key: 'location', label: 'Location', sort: 'location', render: (e) => muted(e.locationName) },
  { key: 'entity', label: 'Legal entity', render: (e) => muted(e.legalEntityName) },
  { key: 'manager', label: 'Manager', render: (e) => (e.managerName ? <span className="flex flex-wrap items-center gap-1 text-fg-muted">{e.managerName}<RoleTags tags={e.managerRoleTags} size="xs" max={1} /></span> : muted(null)) },
  { key: 'workEmail', label: 'Work email', render: (e) => muted(e.workEmail) },
  { key: 'type', label: 'Employment type', render: (e) => muted(TYPE_LABEL[e.employmentType] ?? e.employmentType) },
  { key: 'joined', label: 'Joined', sort: 'joined', className: 'whitespace-nowrap', render: (e) => muted(e.dateOfJoining) },
  { key: 'status', label: 'Status', sort: 'status', render: (e) => <EmployeeStatus status={e.status} /> },
  { key: 'access', label: 'Workspace access', render: (e) => muted(e.membershipId ? (e.accessLabel ?? 'Employee Workspace') : null) },
];

/** The Employees list filters (staff status, department, workspace) with the choice of each and per-option counts. */
export interface ListFilters {
  dropdowns: EmployeeFilterDropdownView[];
  picked: Record<EmployeeFilterDropdown, string>;
  counts: EmployeeFilterCounts | null;
  canEdit: boolean;
}

const LEGACY_STATUS: Record<string, string> = { pre_boarding: 'Joining soon', probation: 'On probation', active: 'Confirmed', notice: 'Serving notice', exited: 'Left' };

interface Props {
  listFilters: ListFilters;
  page: Page<Employee> & { total?: number };
  state: ViewState;
  cursor: string | null;
  views: SavedView[];
  activeViewId: string | null;
  departments: Department[];
  entities: LegalEntity[];
  locations: Location[];
  designations: Designation[];
  managers: Employee[];
  templates: OnboardingTemplate[];
  drafts: EmployeeDraft[];
  structures: Structure[];
  canHire: boolean;
  canPay: boolean;
  canDocs: boolean;
  shifts: ShiftOption[] | null;
  /** The weekdays the company gives off every week, and its weekly off in words (Add Employee's WO switches). */
  companyWeeklyOff?: { days: number[]; description: string } | null;
  devices: DeviceOption[] | null;
  leavePolicies: LeavePolicyOption[] | null;
  availableAssets: AssetOption[] | null;
  /** The HR Workspace whose Add Employee field rules apply to this person's form (null: the company-wide rules). */
  formPlace?: string | null;
  /** Special tags (Founder, CEO...) for Add Employee; listOnly: HR may only pick from the Super Workspace's list. */
  tagSetup?: { catalogue: { label: string; kind: RoleTagKind }[]; listOnly: boolean } | null;
  /** Who may give workspace access while adding someone (Super Workspace people); null: Employee Workspace only. */
  accessChoice: { canGiveSuper: boolean; hrWorkspaces: { id: string; name: string }[] } | null;
  /** Set when the plan's Employee Workspaces are all in use (no new logins). */
  loginsFull: string | null;
  canManageOrg: boolean;
  canAttendance: boolean;
  canConfigureShifts: boolean;
  setupPending: boolean;
  employeeForm?: EmployeeFormSettings | null;
  viewerLevel?: 'super' | 'hr' | 'employee';
  /** Custom employee fields the Add Employee form asks for (Form management, issue #91). */
  hireFields?: CustomFieldDefinition[];
  onboardingOptions?: AssignOptions | null;
  canImport?: boolean;
  /** Opened from the dashboard's "Import employees in bulk" quick action (issue #134). */
  openImport?: boolean;
  /** Bulk changes: dated job changes (employees:lifecycle) and custom fields (employees:update). */
  bulk: { canMove: boolean; canFields: boolean; canWfh?: boolean; fields: CustomFieldDefinition[] } | null;
  salary?: CompensationSettings | null;
  /** Offer letter templates for Add employee's offer letter (3 December 2026); null hides it. */
  offerTemplates?: OfferTemplateView[] | null;
  companyName?: string;
}

export type HireDone = { inviteUrl: string | null; warnings: string[]; name: string; login?: { email: string; temporaryPassword: string } | null; invitation?: { emails: string[]; mailReady: boolean } | null; employeeId?: string };

export function EmployeesView(props: Props) {
  const { page, state, departments, canHire, drafts } = props;
  const router = useRouter();
  const [hireOpen, setHireOpen] = useCreateParam('employee');
  const [draft, setDraft] = useState<EmployeeDraft | null>(null);
  const [done, setDone] = useState<HireDone | null>(null);
  const [login, setLogin] = useState<{ email: string; temporaryPassword: string } | null>(null);
  const [, start] = useTransition();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const filters = state.filters ?? {};
  // Every change keeps the active view selected; the menu shows when it no longer matches what is saved.
  const go = (patch: Partial<ViewState>) => router.push(viewUrl({ ...state, ...patch }, props.activeViewId));
  const filter = (patch: Record<string, string>) => go({ filters: { ...filters, ...patch } });
  const lf = props.listFilters;
  // A dropdown's default choice stays out of the address bar; the export always names every choice.
  const choose = (d: EmployeeFilterDropdownView, id: string) => filter({
    [d.param]: id === d.defaultOptionId ? '' : id,
    ...(d.key === 'staff' ? { status: '' } : d.key === 'department' ? { departmentId: '' } : {}),
  });
  const picks = Object.fromEntries(lf.dropdowns.filter((d) => d.enabled).map((d) => [d.param, lf.picked[d.key]]));
  const changed = lf.dropdowns.filter((d) => d.enabled && lf.picked[d.key] !== d.defaultOptionId);
  const legacy = [
    filters.status ? { key: 'status', label: `Status: ${LEGACY_STATUS[filters.status] ?? filters.status}` } : null,
    filters.departmentId ? { key: 'departmentId', label: `Department: ${departments.find((d) => d.id === filters.departmentId)?.name ?? 'removed'}` } : null,
  ].filter((x): x is { key: string; label: string } => !!x);
  const exportQs = new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), ...picks, sort: state.sort ?? 'name', dir: state.dir ?? 'asc', columns: (state.columns ?? DEFAULT_COLUMNS).filter((c) => c !== 'workspace').join(',') });
  const filtered = Object.values(filters).some(Boolean);
  const shown = page.items.length;
  return (
    <>
      {props.setupPending && (
        <Alert tone="info" title="Finish your company setup first" className="mb-4">
          {props.canManageOrg
            ? <>Add your company details, departments and designations so every new employee can be placed properly. <Link className="font-medium text-accent hover:underline" href="/setup">Open company setup</Link></>
            : 'Your workspace administrator has not finished the company setup yet, so departments and designations may be missing.'}
        </Alert>
      )}
      {done?.inviteUrl && (
        <Alert tone="info" title="Invitation queued" className="mb-4">
          An invitation email has been queued. If email delivery is not configured in this environment, share this one-time link instead:
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1 font-mono text-[0.6875rem] text-fg">{done.inviteUrl}</code>
            <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(done.inviteUrl!)}><Copy className="size-3.5" /> Copy</Button>
          </div>
        </Alert>
      )}
      {done?.invitation && (
        <Alert tone={done.invitation.mailReady ? 'success' : 'warning'} title={done.invitation.mailReady ? `Invitation sent to ${done.name}` : `${done.name} was added; the welcome email waits for email setup`} className="mb-4" data-testid="hire-invited">
          {done.invitation.mailReady
            ? <>The welcome email with their sign-in name and temporary password went to {done.invitation.emails.join(' and ')}. You can follow its delivery and send it again from{' '}</>
            : <>Email is not set up for your company yet, so {done.invitation.emails.join(' and ')} will not receive it. Hand over the temporary password shown, or set up email and send it again from{' '}</>}
          {done.employeeId ? <Link className="font-medium underline" href={`/employees/${done.employeeId}`}>their profile</Link> : 'their profile'}.
        </Alert>
      )}
      {done && done.warnings.length > 0 && (
        <Alert tone="warning" title={`${done.name} was added, with something left to finish`} className="mb-4">
          <ul className="list-disc pl-5">{done.warnings.map((w) => <li key={w}>{w}{/statutory settings/i.test(w) && <> <Link className="font-medium underline" href="/settings/payroll">Open statutory settings</Link></>}</li>)}</ul>
          Finish these from their profile.
        </Alert>
      )}
      {canHire && drafts.length > 0 && (
        <Card className="mb-4" aria-label="Unfinished hires">
          <div className="flex items-center gap-2 border-b border-border px-5 py-2.5 text-[0.8125rem] font-medium"><FilePen className="size-4 text-fg-subtle" /> Unfinished hires</div>
          <ul className="divide-y divide-border">
            {drafts.map((d) => {
              const who = [d.data.firstName, d.data.lastName].filter(Boolean).join(' ') || 'Unnamed';
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[0.8125rem]">
                  <span className="font-medium">{who}</span>
                  <span className="text-fg-subtle">Next: {HIRE_STEPS[Math.min(d.step, HIRE_STEPS.length - 1)]} · saved {new Date(d.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <span className="flex-1" />
                  <Button size="sm" variant="secondary" onClick={() => { setDraft(d); setHireOpen(true); }} aria-label={`Resume hiring ${who}`}>Resume</Button>
                  <Button size="sm" variant="ghost" onClick={() => start(async () => { await discardHireDraftAction(d.id); router.refresh(); })} aria-label={`Discard draft for ${who}`}><Trash2 className="size-3.5" /></Button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {filters.importId && <Alert tone="info" className="mb-4">Showing the people added or updated by one import. <Link className="font-medium text-accent hover:underline" href={`/imports/${filters.importId}`}>Open the import</Link> · <Link className="font-medium text-accent hover:underline" href="/employees?view=all">Show everyone</Link></Alert>}
      <Card>
        {props.bulk && picked.size > 0 && (
          <BulkChange ids={[...picked]} onDone={() => setPicked(new Set())} departments={departments} designations={props.designations} locations={props.locations} managers={props.managers}
            fields={props.bulk.fields} canMove={props.bulk.canMove} canFields={props.bulk.canFields} canWfh={props.bulk.canWfh} />
        )}
        <DataTable
          label="Employees"
          columns={COLUMNS}
          visible={state.columns ?? DEFAULT_COLUMNS}
          onVisibleChange={(columns) => go({ columns })}
          rows={page.items}
          rowKey={(e) => e.id}
          onRowClick={(e) => router.push(`/employees/${e.id}`)}
          selection={props.bulk ? { selected: picked, onChange: setPicked } : undefined}
          sort={state.sort}
          dir={state.dir}
          onSort={(sort, dir) => go({ sort, dir })}
          density={state.density}
          onDensityChange={(density) => go({ density })}
          toolbar={
            <>
              <form className="relative min-w-48 flex-1" onSubmit={(e) => { e.preventDefault(); filter({ q: String(new FormData(e.currentTarget).get('q') ?? '') }); }}>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
                <Input key={filters.q ?? ''} name="q" defaultValue={filters.q ?? ''} placeholder="Search by name, employee code or email" className="pl-9" aria-label="Search employees" />
              </form>
              {lf.dropdowns.filter((d) => d.enabled).map((d) => (
                <FilterMenu key={d.key} dropdown={d} counts={lf.counts?.[d.key]} value={lf.picked[d.key]} onChange={(id) => choose(d, id)} />
              ))}
              {lf.canEdit && (
                <Link href="/settings/employee-filters" className={buttonClass('ghost', 'sm')} title="Rename, hide, add or remove filter options" data-testid="customize-filters">
                  <SlidersHorizontal className="size-3.5" /> <span className="sm:hidden xl:inline">Customize filters</span>
                </Link>
              )}
              {(changed.length > 0 || legacy.length > 0) && (
                <div className="flex w-full flex-wrap items-center gap-2" data-testid="active-filters">
                  {changed.map((d) => (
                    <button key={d.key} type="button" onClick={() => choose(d, d.defaultOptionId)} className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-xs font-medium text-fg hover:bg-accent/15">
                      {d.label}: {lf.picked[d.key] === 'all' ? d.allLabel : (d.options.find((o) => o.id === lf.picked[d.key])?.label ?? '')}
                      <X className="size-3" aria-label={`Clear ${d.label}`} />
                    </button>
                  ))}
                  {legacy.map((l) => (
                    <button key={l.key} type="button" onClick={() => filter({ [l.key]: '' })} className="flex items-center gap-1.5 rounded-full border border-border bg-surface-sunken px-2.5 py-1 text-xs font-medium text-fg hover:bg-surface">
                      {l.label}<X className="size-3" aria-label={`Clear ${l.label}`} />
                    </button>
                  ))}
                  <button type="button" className="text-xs font-medium text-accent hover:underline" onClick={() => filter({ staff: '', dept: '', level: '', status: '', departmentId: '' })}>Clear filters</button>
                </div>
              )}
            </>
          }
          actions={
            <>
              <SavedViews
                page="employees"
                allLabel="All employees"
                views={props.views}
                activeId={props.activeViewId}
                current={state}
                onApply={(v) => router.push(v ? viewUrl(v.state, v.id) : '/employees?view=all')}
              />
              <a className={buttonClass('secondary', 'sm')} href={`/employees-export?${exportQs}`} download data-feature="core_hr.people_export">
                <Download className="size-3.5" /> Export CSV
              </a>
              <a className={buttonClass('secondary', 'sm')} href={`/employees-export?${exportQs}&format=xlsx`} download data-feature="core_hr.people_export">
                <Download className="size-3.5" /> Export Excel
              </a>
              {/* Everything stored about each person, in the Import employees columns (2 December 2026). */}
              <a className={buttonClass('secondary', 'sm')} href={`/employees-export?${exportQs}&format=xlsx&full=1`} download data-feature="core_hr.people_export" data-testid="export-full" title="Every detail: job, personal, address, emergency contact, salary, bank and ID (when you may see them), custom fields. Opens in Import employees again.">
                <Download className="size-3.5" /> Export all details
              </a>
              {/* Issue #93: bulk import (Excel or CSV) sits beside Add employee. */}
              {canHire && props.canImport && <ImportEmployeesButton defaultOpen={props.openImport} />}
              {canHire && (props.setupPending && props.canManageOrg
                ? <Link className={buttonClass('primary', 'sm')} href="/setup"><UserPlus className="size-4" /> Add employee</Link>
                : <Button size="sm" onClick={() => { setDraft(null); setHireOpen(true); }}><UserPlus className="size-4" /> Add employee</Button>)}
            </>
          }
          empty={<EmptyState icon={<Contact className="size-5" />} title={filtered ? 'No one matches these filters' : 'No employee records yet'} description={canHire ? 'Add employees one by one with the guided hire, or bring many in at once from Data import.' : undefined} />}
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-[0.8125rem] text-fg-muted">
              <span>{page.total !== undefined ? `${shown} shown of ${page.total}` : `${shown} shown`}{props.cursor ? ' (later page)' : ''}</span>
              <span className="flex gap-4">
                {props.cursor && <Link className="font-medium text-accent hover:underline" href={viewUrl(state, props.activeViewId)}>First page</Link>}
                {page.nextCursor && <Link className="font-medium text-accent hover:underline" href={`${viewUrl(state, props.activeViewId)}&cursor=${encodeURIComponent(page.nextCursor)}`}>Next page</Link>}
              </span>
            </div>
          }
        />
      </Card>
      {canHire && (
        <HireWizard
          {...props}
          open={hireOpen}
          draft={draft}
          onClose={() => { setHireOpen(false); setDraft(null); }}
          onDone={(d) => { setDone(d); if (d.login) setLogin(d.login); }}
        />
      )}
      <TemporaryPassword login={login} onClose={() => setLogin(null)} title={done?.invitation ? `Invitation sent to ${done.name}` : undefined} emailed={Boolean(done?.invitation)} />
    </>
  );
}
