'use client';
import { useFormRules } from '@/lib/form-rules';
import { EmploymentEditButton, type EmploymentOptions, type PersonOption } from './employment-card';
import { dateOfBirthError, dateOfBirthRange, phoneError } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, DatePicker, Dialog, EmptyState, Field, FormFieldErrors, Input, revealFieldErrors, Select, StatusPill, Table, TBody, TD, TH, THead, TR, Textarea } from '@crew/ui';
import { CheckCircle2, Circle, Download, Eye, FileText, Lock, Pencil, Upload } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMfaRetry } from '@/components/mfa-step-up';
import { DeleteRecordButton } from '@/components/delete-record-button';
import { RoleTags } from '@/components/role-tags';
import { AuthorityStatus } from '../../leave/authority-status';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/api';
import type { Catalogue, DocRow, RequestRow } from '../../documents/types';
import { DocumentTable, RequestDocumentButton, RequestTable } from '../../documents/ui';
import type { Department, Designation, Employee, EmployeeDocument, EmployeeProfile, JobRecord, LeaveBalance, LeaveRequest, LegalEntity, LifecycleEvent, Location, OnboardingTask } from '@/lib/types';
import {
  archiveDocumentAction, jobChangeAction, lifecycleAction, saveSensitiveAction, sensitiveAction, taskStatusAction, updateEmployeeAction, uploadDocumentAction,
} from '../actions';
import { PersonTags } from '@/components/person-tags';

const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 text-sm text-fg">{children ?? '—'}</dd>
    </div>
  );
}

/**
 * Small dialog form that posts through a server action, shows API errors and refreshes on success. Issue #207: each
 * field's error shows under the field itself, and the first one is scrolled into view, focused and ringed, so a
 * required field at the bottom of the dialog is not hidden behind the message at the top. Fields name their error
 * with `errorKey` (their input's name).
 */
function ActionDialog({ open, onClose, title, description, submit, danger, children, run, validate }: {
  open: boolean; onClose: () => void; title: string; description?: string; submit: string; danger?: boolean; children: ReactNode; run: (f: FormData) => Promise<ActionResult>;
  /** Checks before sending: field name to message. */
  validate?: (f: FormData) => Record<string, string>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [tries, setTries] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Errors for which the dialog has no field (from the server) stay listed in the message, with plain names.
  const [orphans, setOrphans] = useState<[string, string][]>([]);
  useEffect(() => {
    const form = formRef.current;
    if (!form || !Object.keys(fe).length) { setOrphans([]); return; }
    setOrphans(Object.entries(fe).filter(([k]) => !form.querySelector(`[data-error-key="${CSS.escape(k)}"]`)));
    // After the errors have rendered under their fields.
    const t = window.setTimeout(() => revealFieldErrors(form), 30);
    return () => window.clearTimeout(t);
  }, [fe, tries]);
  const count = Object.keys(fe).length - orphans.length;
  return (
    <Dialog
      open={open}
      onClose={() => { setError(null); setFe({}); onClose(); }}
      title={title}
      description={description}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="action-form" variant={danger ? 'danger' : 'primary'} loading={pending}>{submit}</Button></>}
    >
      <form
        id="action-form"
        ref={formRef}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setError(null);
          setTries((n) => n + 1);
          const bad = validate?.(f) ?? {};
          if (Object.keys(bad).length) { setError('Some fields need attention'); setFe(bad); return; }
          setFe({});
          start(async () => {
            const r = await run(f);
            if (r.ok) { onClose(); router.refresh(); } else { setError(r.message); setFe(r.fieldErrors ?? {}); }
          });
        }}
      >
        {error && (
          <Alert tone="danger" className="sm:col-span-2" data-testid="action-form-error">
            {error}
            {count > 0 && <span className="block text-xs">{count === 1 ? 'The field marked below needs' : `The ${count} fields marked below need`} attention.</span>}
            {orphans.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs">{orphans.map(([k, v]) => <li key={k}>{humanize(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())}: {v}</li>)}</ul>}
          </Alert>
        )}
        <FormFieldErrors errors={fe}>{children}</FormFieldErrors>
      </form>
    </Dialog>
  );
}

/** The date of birth calendar on the profile, limited by the joining date as on the hire form. */
function BirthDate({ joining, initial, ...p }: { joining: string; initial: string; id: string }) {
  const [value, setValue] = useState(initial);
  const range = dateOfBirthRange(joining);
  const openTo = `${Number(joining.slice(0, 4)) - 25}${joining.slice(4)}`;
  return <DatePicker {...p} name="dateOfBirth" value={value} onChange={setValue} min={range.min} max={range.max} openTo={openTo} calendarLabel="Choose date of birth" />;
}

const pick = (f: FormData, keys: string[], nullable = false) => {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = String(f.get(k) ?? '').trim();
    if (v) out[k] = v;
    else if (nullable && f.has(k)) out[k] = null;
  }
  return out;
};

// -------------------------------------------------------------------------------------------------------------
// Overview
// -------------------------------------------------------------------------------------------------------------

export function OverviewTab({ e, people = [], options, extras }: { e: EmployeeProfile; people?: PersonOption[]; options?: EmploymentOptions; extras?: Record<string, string> }) {
  const [edit, setEdit] = useState(false);
  const editable = e.can.update || e.can.updateOwn;
  // The Employee profile form as the Super Workspace set it up (Form management, issue #91).
  const form = useFormRules('employee_profile');
  const fields = (e.can.update ? ['firstName', 'lastName', 'preferredName', 'workEmail', 'personalEmail', 'phone', 'dateOfBirth', 'gender'] : ['preferredName', 'personalEmail', 'phone']).filter((k) => form.show(k));
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Personal and contact details" action={editable && <Button size="sm" variant="secondary" onClick={() => setEdit(true)}><Pencil className="size-3.5" /> Edit</Button>} />
        <CardBody>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Detail label="Legal name">{`${e.firstName} ${e.lastName}`.trim()}</Detail>
            <Detail label="Preferred name">{e.preferredName}</Detail>
            <Detail label="Work email">{e.workEmail}</Detail>
            <Detail label="Personal email">{e.personalEmail}</Detail>
            <Detail label="Phone">{e.phone}</Detail>
            <Detail label="Date of birth">{e.dateOfBirth}</Detail>
            <Detail label="Gender">{e.gender ? humanize(e.gender) : null}</Detail>
            <Detail label="SampCrew login">{e.membershipId ? humanize(e.loginStatus ?? 'linked') : 'No login (records only)'}</Detail>
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Employment" action={<EmploymentEditButton e={e} people={people} options={options} extras={extras} testId="overview-employment-edit" />} />
        <CardBody>
          <dl className="grid gap-4">
            <Detail label="Designation">{e.designationName}</Detail>
            <Detail label="Department">{e.departmentName}</Detail>
            <Detail label="Workspace access">{e.membershipId ? (e.accessLabel ?? 'Employee Workspace') : 'None (no login)'}</Detail>
            <Detail label="Status">{humanize(e.status)}</Detail>
            <Detail label="Joined">{e.dateOfJoining}</Detail>
            <Detail label="Probation ends">{e.probationEndDate}</Detail>
            <Detail label="Confirmed on">{e.confirmationDate}</Detail>
            <Detail label="Type">{humanize(e.employmentType)}</Detail>
            <Detail label="Reports to">{e.managerEmployeeId ? <span className="inline-flex flex-wrap items-center gap-1.5"><Link className="text-accent hover:underline" href={`/employees/${e.managerEmployeeId}`}>{e.managerName}</Link><RoleTags tags={e.managerRoleTags} size="xs" /></span> : null}</Detail>
            <Detail label="HR manager">{e.hrManagerName ? <span className="inline-flex flex-wrap items-center gap-1.5">{e.hrManagerEmployeeId ? <Link className="text-accent hover:underline" href={`/employees/${e.hrManagerEmployeeId}`}>{e.hrManagerName}</Link> : e.hrManagerName}<RoleTags tags={e.hrManagerRoleTags} size="xs" /></span> : null}</Detail>
            {e.lastWorkingDay && <Detail label="Last working day">{e.lastWorkingDay}</Detail>}
          </dl>
        </CardBody>
      </Card>
      {e.can.viewSensitive && <SensitiveCard e={e} />}
      <ActionDialog
        open={edit}
        onClose={() => setEdit(false)}
        title="Edit details"
        description={e.can.update ? undefined : 'You can change your preferred name and contact details. HR maintains the rest.'}
        submit="Save"
        run={(f) => {
          const body = pick(f, fields, true);
          // Issue #208: someone with a single name has no last name; an empty last name is saved as empty, never refused.
          if (body.lastName === null) body.lastName = '';
          return updateEmployeeAction(e.id, body);
        }}
        validate={(f) => {
          const out: Record<string, string> = {};
          const get = (k: string) => String(f.get(k) ?? '').trim();
          if (f.has('firstName') && !get('firstName')) out.firstName = 'Enter the first name';
          for (const r of form.rules) if (r.visible && r.required && fields.includes(r.key) && f.has(r.key) && !get(r.key)) out[r.key] = `${r.label} is required`;
          const ph = phoneError(get('phone'));
          if (ph) out.phone = ph;
          const born = f.has('dateOfBirth') ? dateOfBirthError(get('dateOfBirth'), e.dateOfJoining) : null;
          if (born) out.dateOfBirth = born;
          const work = f.has('workEmail') ? get('workEmail') : (e.workEmail ?? '');
          if (work && work.toLowerCase() === get('personalEmail').toLowerCase()) out.personalEmail = 'The work email and the personal email must be different';
          return out;
        }}
      >
        {e.can.update && <>
          <Field errorKey="firstName" help={form.help('firstName')} style={form.order('firstName')} label={form.label('firstName', 'First name')} hint={form.hint('firstName')} required>{(p) => <Input {...p} name="firstName" placeholder={form.placeholder('firstName')} defaultValue={e.firstName} />}</Field>
          {form.show('lastName') && <Field errorKey="lastName" help={form.help('lastName')} style={form.order('lastName')} label={form.label('lastName', 'Last name')} hint={form.hint('lastName')} required={form.required('lastName')}>{(p) => <Input {...p} name="lastName" placeholder={form.placeholder('lastName')} defaultValue={e.lastName} />}</Field>}
        </>}
        {form.show('preferredName') && <Field errorKey="preferredName" help={form.help('preferredName')} style={form.order('preferredName')} label={form.label('preferredName', 'Preferred name')} hint={form.hint('preferredName')} required={form.required('preferredName')}>{(p) => <Input {...p} name="preferredName" placeholder={form.placeholder('preferredName')} defaultValue={e.preferredName ?? ''} />}</Field>}
        {e.can.update && form.show('workEmail') && <Field errorKey="workEmail" help={form.help('workEmail')} style={form.order('workEmail')} label={form.label('workEmail', 'Work email')} required={form.required('workEmail')} hint={form.hint('workEmail', 'Their company address, not a personal one')}>{(p) => <Input {...p} name="workEmail" type="email" autoComplete="off" placeholder={form.placeholder('workEmail')} defaultValue={e.workEmail ?? ''} />}</Field>}
        {form.show('personalEmail') && <Field errorKey="personalEmail" help={form.help('personalEmail')} style={form.order('personalEmail')} label={form.label('personalEmail', 'Personal email')} hint={form.hint('personalEmail')} required={form.required('personalEmail')}>{(p) => <Input {...p} name="personalEmail" type="email" autoComplete="off" placeholder={form.placeholder('personalEmail')} defaultValue={e.personalEmail ?? ''} />}</Field>}
        {form.show('phone') && <Field errorKey="phone" help={form.help('phone')} style={form.order('phone')} label={form.label('phone', 'Phone')} required={form.required('phone')} hint={form.hint('phone', 'With the country code, such as +91 98201 23456')}>{(p) => <Input {...p} name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} placeholder={form.placeholder('phone')} defaultValue={e.phone ?? ''} />}</Field>}
        {e.can.update && <>
          {form.show('dateOfBirth') && <Field errorKey="dateOfBirth" help={form.help('dateOfBirth')} style={form.order('dateOfBirth')} label={form.label('dateOfBirth', 'Date of birth')} required={form.required('dateOfBirth')} hint={form.hint('dateOfBirth', `At least 14 on the joining date, ${e.dateOfJoining}`)}>{(p) => <BirthDate {...p} joining={e.dateOfJoining} initial={e.dateOfBirth ?? ''} />}</Field>}
          {form.show('gender') && <Field errorKey="gender" help={form.help('gender')} style={form.order('gender')} label={form.label('gender', 'Gender')} required={form.required('gender')} hint={form.hint('gender')}>
            {(p) => (
              <Select {...p} name="gender" defaultValue={e.gender ?? ''}>
                <option value="">Not recorded</option><option value="female">Female</option><option value="male">Male</option><option value="non_binary">Non-binary</option><option value="undisclosed">Prefer not to say</option>
              </Select>
            )}
          </Field>}
        </>}
      </ActionDialog>
    </div>
  );
}

function SensitiveCard({ e }: { e: EmployeeProfile }) {
  const [data, setData] = useState<Record<string, string | null> | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [edit, setEdit] = useState(false);
  const [pending, start] = useTransition();
  const withMfa = useMfaRetry();
  const reveal = () => start(async () => {
    const r = await withMfa(() => sensitiveAction(e.id));
    if (r.ok) { setData(r.data ?? {}); setError(null); } else setError({ message: r.message, code: r.code });
  });
  const canEdit = e.can.update || e.can.updateOwn;
  return (
    <Card className="lg:col-span-3">
      <CardHeader
        title={<span className="flex items-center gap-2"><Lock className="size-4 text-fg-subtle" /> Bank, tax and ID details</span>}
        description="Stored encrypted. Viewing them needs two-step verification and is recorded in the audit trail."
        action={<span className="flex gap-2">
          {!data && <Button size="sm" variant="secondary" loading={pending} onClick={reveal}><Eye className="size-3.5" /> Show</Button>}
          {data && canEdit && <Button size="sm" variant="secondary" onClick={() => setEdit(true)}><Pencil className="size-3.5" /> Edit</Button>}
        </span>}
      />
      <CardBody>
        {error && (
          <Alert tone="warning">
            {error.message}
            {error.code === 'mfa_required' && <> <button type="button" className="font-medium underline" onClick={reveal}>Verify with your authenticator app</button> to see them.</>}
          </Alert>
        )}
        {data ? (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Detail label="Bank">{data.bankName}</Detail>
            <Detail label="Account number"><span className="font-mono">{data.bankAccount}</span></Detail>
            <Detail label="IFSC / sort code / routing"><span className="font-mono">{data.bankRouting}</span></Detail>
            <Detail label="Tax ID (e.g. PAN)"><span className="font-mono">{data.taxId}</span></Detail>
            <Detail label="National ID"><span className="font-mono">{data.nationalId}</span></Detail>
          </dl>
        ) : !error && <p className="text-sm text-fg-subtle">Hidden. Select Show to view.</p>}
      </CardBody>
      <ActionDialog
        open={edit}
        onClose={() => setEdit(false)}
        title="Edit bank, tax and ID details"
        description="Leave a field empty to clear it. The employee is notified when someone else changes these."
        submit="Save"
        run={async (f) => {
          const r = await saveSensitiveAction(e.id, pick(f, ['bankName', 'bankAccount', 'bankRouting', 'taxId', 'nationalId'], true));
          if (r.ok) reveal();
          return r;
        }}
      >
        <Field label="Bank name">{(p) => <Input {...p} name="bankName" defaultValue={data?.bankName ?? ''} />}</Field>
        <Field label="Account number">{(p) => <Input {...p} name="bankAccount" defaultValue={data?.bankAccount ?? ''} autoComplete="off" />}</Field>
        <Field label="IFSC / sort code / routing">{(p) => <Input {...p} name="bankRouting" defaultValue={data?.bankRouting ?? ''} autoComplete="off" />}</Field>
        <Field label="Tax ID (PAN in India)" hint="In India: 5 letters, 4 digits, 1 letter, like ABCDE1234F">{(p) => <Input {...p} name="taxId" defaultValue={data?.taxId ?? ''} autoComplete="off" />}</Field>
        <Field label="National ID (Aadhaar in India)" hint="In India: exactly 12 digits">{(p) => <Input {...p} name="nationalId" defaultValue={data?.nationalId ?? ''} autoComplete="off" />}</Field>
      </ActionDialog>
    </Card>
  );
}

// -------------------------------------------------------------------------------------------------------------
// Job and history
// -------------------------------------------------------------------------------------------------------------

const EVENT_LABEL: Record<string, string> = {
  hired: 'Hired', confirmed: 'Confirmed', probation_extended: 'Probation extended', transferred: 'Job changed', promoted: 'Promoted', manager_changed: 'Manager changed',
  resigned: 'Resigned', exit_scheduled: 'Exit scheduled', exit_withdrawn: 'Exit withdrawn', exited: 'Left', rehired: 'Rehired', linked_login: 'SampCrew login linked',
};

export function JobTab({ e, history, reports, departments, entities, locations, designations, managers }: {
  e: EmployeeProfile; history: { records: JobRecord[]; events: LifecycleEvent[] }; reports: Employee[];
  departments: Department[]; entities: LegalEntity[]; locations: Location[]; designations: Designation[]; managers: Employee[];
}) {
  const [dialog, setDialog] = useState<null | 'change' | 'confirm' | 'extend' | 'exit'>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [entity, setEntity] = useState(e.legalEntityId ?? '');
  const lc = e.can.lifecycle && e.status !== 'exited';
  return (
    <div className="grid gap-6">
      {error && <Alert tone="danger">{error}</Alert>}
      {lc && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog('change')}>Transfer, promote or change manager</Button>
          {e.status === 'probation' && <Button variant="secondary" onClick={() => setDialog('confirm')}>Confirm</Button>}
          {e.status === 'probation' && <Button variant="secondary" onClick={() => setDialog('extend')}>Extend probation</Button>}
          {e.status !== 'notice' && <Button variant="secondary" onClick={() => setDialog('exit')}>Record exit</Button>}
          {e.status === 'notice' && (
            <Button variant="secondary" loading={pending} onClick={() => start(async () => { const r = await lifecycleAction(e.id, 'withdraw-exit'); if (r.ok) router.refresh(); else setError(r.message); })}>
              Withdraw exit
            </Button>
          )}
        </div>
      )}
      <Card>
        <CardHeader title="Job history" description="Each row is in effect from its start date. Future rows take effect automatically on their date." />
        <Table>
          <THead><tr><TH>From</TH><TH>To</TH><TH>Change</TH><TH>Designation</TH><TH>Department</TH><TH>Location</TH><TH>Manager</TH><TH>Entity</TH></tr></THead>
          <TBody>
            {history.records.map((r) => (
              <TR key={r.id}>
                <TD className="whitespace-nowrap">{r.effectiveFrom}{r.scheduled && <Badge tone="info" className="ml-2">Scheduled</Badge>}</TD>
                <TD className="whitespace-nowrap text-fg-muted">{r.effectiveTo ?? 'Current'}</TD>
                <TD>{humanize(r.reason)}{r.note && <span className="block text-xs text-fg-subtle">{r.note}</span>}</TD>
                <TD className="text-fg-muted">{r.designationName ?? '—'}{r.grade && ` (${r.grade})`}</TD>
                <TD className="text-fg-muted">{r.departmentName ?? '—'}</TD>
                <TD className="text-fg-muted">{r.locationName ?? '—'}</TD>
                <TD className="text-fg-muted">{r.managerName ?? '—'}</TD>
                <TD className="text-fg-muted">{r.legalEntityName}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Timeline" />
          <CardBody>
            <ol className="grid gap-3">
              {history.events.map((ev) => (
                <li key={ev.id} className="flex gap-3 text-sm">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" />
                  <span>
                    <span className="font-medium">{EVENT_LABEL[ev.kind] ?? humanize(ev.kind)}</span> <span className="text-fg-muted">effective {ev.effectiveOn}</span>
                    <span className="block text-xs text-fg-subtle">{ev.by ? `by ${ev.by} · ` : ''}{new Date(ev.createdAt).toLocaleString()}</span>
                  </span>
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={`Direct reports (${reports.length})`} />
          <CardBody>
            {reports.length ? (
              <ul className="grid gap-2">{reports.map((r) => <li key={r.id}><Link className="text-sm text-accent hover:underline" href={`/employees/${r.id}`}>{r.displayName}</Link><PersonTags employeeId={r.id} name={r.displayName} className="ml-1.5" /> <span className="text-xs text-fg-subtle">{r.designationName}</span></li>)}</ul>
            ) : <p className="text-sm text-fg-subtle">No one reports to {e.displayName}.</p>}
          </CardBody>
        </Card>
      </div>

      <ActionDialog
        open={dialog === 'change'}
        onClose={() => setDialog(null)}
        title="Change job"
        description="Only the fields you change are updated. History is kept, and a future date is applied automatically."
        submit="Record change"
        run={(f) => {
          const body: Record<string, unknown> = { effectiveFrom: f.get('effectiveFrom'), reason: f.get('reason') };
          const note = String(f.get('note') ?? '').trim();
          if (note) body.note = note;
          for (const k of ['legalEntityId', 'departmentId', 'locationId', 'designationId', 'managerEmployeeId', 'grade']) {
            const v = String(f.get(k) ?? '');
            const current = (e as unknown as Record<string, string | null>)[k] ?? '';
            if (v !== current) body[k] = v === '' ? null : v;
          }
          return jobChangeAction(e.id, body);
        }}
      >
        <Field label="Effective from" required>{(p) => <Input {...p} type="date" name="effectiveFrom" defaultValue={today} required />}</Field>
        <Field label="Reason" required>
          {(p) => <Select {...p} name="reason" defaultValue="transfer"><option value="transfer">Transfer</option><option value="promotion">Promotion</option><option value="manager_change">Manager change</option><option value="correction">Correction</option><option value="other">Other</option></Select>}
        </Field>
        <Field label="Legal entity">{(p) => <Select {...p} name="legalEntityId" value={entity} onChange={(ev) => setEntity(ev.target.value)}>{entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field>
        <Field label="Department">{(p) => <Select {...p} name="departmentId" defaultValue={e.departmentId ?? ''}><option value="">None</option>{departments.filter((d) => !d.legalEntityId || d.legalEntityId === entity).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
        <Field label="Location">{(p) => <Select {...p} name="locationId" defaultValue={e.locationId ?? ''}><option value="">None</option>{locations.filter((l) => l.legalEntityId === entity).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>
        <Field label="Designation">{(p) => <Select {...p} name="designationId" defaultValue={e.designationId ?? ''}><option value="">None</option>{designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
        <Field label="Reports to">{(p) => <Select {...p} name="managerEmployeeId" defaultValue={e.managerEmployeeId ?? ''}><option value="">No manager</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}</Select>}</Field>
        <Field label="Grade">{(p) => <Input {...p} name="grade" defaultValue={e.grade ?? ''} maxLength={20} />}</Field>
        <Field label="Note" className="sm:col-span-2">{(p) => <Textarea {...p} name="note" maxLength={500} />}</Field>
      </ActionDialog>
      <ActionDialog open={dialog === 'confirm'} onClose={() => setDialog(null)} title="Confirm employment" submit="Confirm" run={(f) => lifecycleAction(e.id, 'confirm', pick(f, ['effectiveOn', 'note']))}>
        <Field label="Confirmed on" required>{(p) => <Input {...p} type="date" name="effectiveOn" defaultValue={e.probationEndDate && e.probationEndDate < today ? e.probationEndDate : today} required />}</Field>
        <Field label="Note">{(p) => <Input {...p} name="note" />}</Field>
      </ActionDialog>
      <ActionDialog open={dialog === 'extend'} onClose={() => setDialog(null)} title="Extend probation" submit="Extend" run={(f) => lifecycleAction(e.id, 'extend-probation', pick(f, ['newEndDate', 'note']))}>
        <Field label="New end date" required>{(p) => <Input {...p} type="date" name="newEndDate" min={e.probationEndDate ?? undefined} required />}</Field>
        <Field label="Note">{(p) => <Input {...p} name="note" />}</Field>
      </ActionDialog>
      <ActionDialog
        open={dialog === 'exit'}
        onClose={() => setDialog(null)}
        title="Record exit"
        description="They keep access until the last working day. After it, their SampCrew login is suspended and pending leave is cancelled."
        submit="Record exit"
        danger
        run={(f) => lifecycleAction(e.id, 'exit', pick(f, ['exitType', 'resignationDate', 'lastWorkingDay', 'reason']))}
      >
        <Field label="Type" required>
          {(p) => <Select {...p} name="exitType" defaultValue="resignation"><option value="resignation">Resignation</option><option value="termination">Termination</option><option value="retirement">Retirement</option><option value="contract_end">End of contract</option><option value="other">Other</option></Select>}
        </Field>
        <Field label="Resignation date">{(p) => <Input {...p} type="date" name="resignationDate" />}</Field>
        <Field label="Last working day" required>{(p) => <Input {...p} type="date" name="lastWorkingDay" required />}</Field>
        <Field label="Reason" className="sm:col-span-2">{(p) => <Textarea {...p} name="reason" maxLength={1000} />}</Field>
      </ActionDialog>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------
// Leave
// -------------------------------------------------------------------------------------------------------------

export function BalanceCards({ balances }: { balances: LeaveBalance[] }) {
  if (!balances.length) return <EmptyState title="No leave types apply yet" description="A leave type reaches people as soon as it is visible to their workspace." />;
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="leave-balances">
      {balances.map((b) => (
        <Card key={b.leaveTypeId} className="p-4">
          <div className="flex items-center gap-2 text-[0.8125rem] font-medium"><span className="size-2.5 rounded-full" style={{ background: b.color }} />{b.name}</div>
          {b.tracked ? (
            <>
              <div className="mt-2 text-2xl font-semibold tabular-nums">{b.available}</div>
              <div className="text-xs text-fg-subtle">days available</div>
              <div className="mt-2 text-[0.6875rem] text-fg-muted tabular-nums">
                {b.assigned} assigned · {b.used} used{Number(b.pending) ? ` · ${b.pending} pending` : ''}
              </div>
            </>
          ) : (
            <>
              <div className="mt-2 text-lg font-semibold text-fg-muted" data-testid={b.quotaFree ? 'quota-free' : 'not-assigned'}>{b.quotaFree ? 'No quota (unpaid)' : 'Not Assigned'}</div>
              <div className="text-xs text-fg-subtle">{b.used} days used{Number(b.pending) ? ` · ${b.pending} pending` : ''}</div>
            </>
          )}
        </Card>
      ))}
    </div>
  );
}

const range = (r: LeaveRequest) => {
  const s = `${r.startDate}${r.startHalf === 'second_half' ? ' (2nd half)' : ''}`;
  if (r.startDate === r.endDate) return r.startHalf === 'full' && r.endHalf === 'full' ? r.startDate : `${r.startDate} (half day)`;
  return `${s} to ${r.endDate}${r.endHalf === 'first_half' ? ' (1st half)' : ''}`;
};

/** Leave history extras (Leave Management): the matching request and its approved-request email. */
export interface LeaveHistoryExtra { requestId: string; emailStatus: 'sending' | 'sent' | 'failed' | 'not_sent' | null; canEmail: boolean }

const shortDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "Kunal Sharma has applied for 2 days of Casual Leave from 3 Dec 2026 to 4 Dec 2026." */
export function leaveSentence(r: LeaveRequest, who?: string) {
  const name = who ?? r.employeeName;
  const days = Number(r.days);
  const span = r.startDate === r.endDate ? `on ${longDay(r.startDate)}` : `from ${longDay(r.startDate)} to ${longDay(r.endDate)}`;
  const verb = r.status === 'approved' ? 'has been approved for' : r.status === 'rejected' ? 'was not approved for' : r.status === 'cancelled' ? 'cancelled' : 'has applied for';
  const what = days === 0.5 ? `half a day of ${r.leaveTypeName}` : `${days} day${days === 1 ? '' : 's'} of ${r.leaveTypeName}`;
  return `${name} ${verb} ${what} ${span}.`;
}

const EMAIL_LABEL: Record<string, string> = { sent: 'Emailed', sending: 'Sending', failed: 'Email failed', not_sent: 'Not sent' };
const EMAIL_TONE: Record<string, string> = { sent: 'text-success', sending: 'text-accent', failed: 'text-danger', not_sent: 'text-fg-subtle' };

export function RequestsTable({ requests, actions, history, who }: { requests: LeaveRequest[]; actions?: (r: LeaveRequest) => ReactNode; history?: Record<string, LeaveHistoryExtra>; who?: string }) {
  if (!requests.length) return <EmptyState title="No leave requests" />;
  return (
    <Table>
      <THead><tr><TH>Type</TH><TH>Dates</TH><TH>Days</TH>{history ? <TH>Approval</TH> : <TH>Reason</TH>}<TH>Status</TH>{history && <TH>Email</TH>}{actions && <TH />}</tr></THead>
      <TBody>
        {requests.map((r) => {
          const decided = (r.approvalTrail ?? []).filter((s) => s.decidedAt && (s.status === 'approved' || s.status === 'rejected'));
          const by = [...new Set(decided.map((s) => s.decidedBy ?? s.approver).filter(Boolean))].join(', ');
          const at = decided.map((s) => s.decidedAt!).sort().at(-1) ?? r.decidedAt;
          const extra = history?.[r.id];
          return (
            <TR key={r.id} data-testid="leave-history-row" data-status={r.status}>
              <TD>
                <Link href={extra ? `/requests/${extra.requestId}` : `/leave/requests/${r.id}`} className="flex items-center gap-2 font-medium hover:underline"><span className="size-2 rounded-full" style={{ background: r.color }} />{r.leaveTypeName}</Link>
                {r.reference && <span className="block text-xs text-fg-subtle">{r.reference}{r.approvalRouteLabel ? ` · to ${r.approvalRouteLabel}` : ''}</span>}
                {history && <span className="mt-0.5 block max-w-sm text-xs text-fg-muted" data-testid="leave-sentence">{leaveSentence(r, who)}</span>}
                {history && r.reason && <span className="mt-0.5 block max-w-sm truncate text-xs italic text-fg-subtle" data-testid="leave-reason" title={r.reason}>Reason: {r.reason}</span>}
              </TD>
              <TD className="whitespace-nowrap">{range(r)}</TD>
              <TD className="tabular-nums">{r.days}</TD>
              {history ? (
                <TD className="text-xs" data-testid="leave-approval">
                  {r.status === 'pending' ? <span className="text-fg-muted" data-testid={r.waitingOn ? 'leave-waiting-on' : undefined}>{r.waitingOn ? `Waiting for ${r.waitingOn}` : 'Waiting for approval'}</span> : by ? <><span className="block font-medium text-fg">{by}</span><span className="text-fg-subtle">{shortDay(at)}</span></> : <span className="text-fg-subtle">{shortDay(at) ?? '—'}</span>}
                </TD>
              ) : (
                <TD className="max-w-xs truncate text-fg-muted">{r.reason ?? '—'}{r.cancelReason && <span className="block text-xs">Cancelled: {r.cancelReason}</span>}</TD>
              )}
              <TD>
                <StatusPill status={r.status} />
                {!history && r.status === 'pending' && r.waitingOn && <span className="mt-1 block text-xs text-fg-muted" data-testid="leave-waiting-on">Waiting for {r.waitingOn}</span>}
                {history && r.cancelReason && <span className="mt-1 block max-w-48 text-xs text-fg-muted" data-testid="leave-cancel-reason">{r.cancelReason}</span>}
                {(r.authorities?.length ?? 0) > 1 && <AuthorityStatus authorities={r.authorities} className="mt-1" />}
                {r.sameDay && <span className="mt-1 block text-xs text-warning">Same-day leave</span>}
                {r.penalty && <span className={`block text-xs ${r.penalty.status === 'active' ? 'text-danger' : 'text-fg-subtle'}`}>Penalty {r.penalty.days} day(s) of pay{r.penalty.status === 'active' ? '' : `, ${r.penalty.status}`}</span>}
              </TD>
              {history && (
                <TD className="whitespace-nowrap text-xs" data-testid="leave-email-status">
                  {extra?.emailStatus ? <span className={`font-semibold ${EMAIL_TONE[extra.emailStatus]}`}>{EMAIL_LABEL[extra.emailStatus]}</span>
                    : extra?.canEmail ? <Link href={`/requests/${extra.requestId}`} className="font-medium text-accent hover:underline">Email record</Link>
                    : <span className="text-fg-subtle">—</span>}
                </TD>
              )}
              {actions && <TD className="text-right">{actions(r)}</TD>}
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

export function LeaveTab({ balances, requests }: { balances: { year: number; balances: LeaveBalance[] }; requests: LeaveRequest[] }) {
  return (
    <div className="grid gap-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold">Balances for {balances.year}</h2>
        <BalanceCards balances={balances.balances} />
      </div>
      <Card>
        <CardHeader title="Requests" />
        <RequestsTable requests={requests} actions={(r) => <DeleteRecordButton kind="leave-request" id={r.id} name={`${r.leaveTypeName} ${r.startDate} to ${r.endDate}`} iconOnly />} />
      </Card>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------
// Documents
// -------------------------------------------------------------------------------------------------------------

const CATEGORIES = [['id_proof', 'Identity proof'], ['address_proof', 'Address proof'], ['contract', 'Contract'], ['offer_letter', 'Offer letter'], ['policy', 'Policy acknowledgement'], ['certificate', 'Certificate'], ['tax', 'Tax'], ['other', 'Other']] as const;
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function DocumentsTab({ e, documents, requests, catalogue }: { e: EmployeeProfile; documents: DocRow[]; requests: RequestRow[]; catalogue: Catalogue | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const canUpload = e.can.manageDocuments || e.isSelf;
  const openRequests = requests.filter((r) => !['completed', 'cancelled'].includes(r.status));
  return (
    <div className="grid gap-5">
      {(openRequests.length > 0 || catalogue) && (
        <Card>
          <CardHeader
            title="Document requests"
            description={e.isSelf ? 'Documents HR Workspace or Super Workspace asked you for. Open one to upload the file.' : 'Open requests to this employee, with who asked and the deadline.'}
            action={catalogue && <RequestDocumentButton catalogue={catalogue} preset={{ target: 'employee', employeeIds: [e.id], employeeName: e.displayName }} />}
          />
          <RequestTable rows={openRequests} empty={catalogue ? 'Use "Request document" to ask this employee for a document. They get a task and a notification.' : undefined} />
        </Card>
      )}
      <Card>
        <CardHeader
          title="Documents"
          description="Every document in this profile with its status, who asked for it and who verified it. Files open through short-lived links and every view is recorded."
          action={canUpload && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Upload className="size-3.5" /> Upload</Button>}
        />
        {error && <div className="px-5"><Alert tone="danger">{error}</Alert></div>}
        <DocumentTable rows={documents} filterable empty={e.isSelf ? 'Documents you upload or are asked for appear here.' : 'Documents uploaded to this profile appear here.'}
          rowAction={e.can.manageDocuments ? (d) => (
            <button data-delete-area="documents" data-delete={`document ${d.title}`} className="text-xs text-fg-subtle hover:text-danger" disabled={pending} onClick={() => {
              if (!confirm(`Archive "${d.title}"? The file is kept for records but hidden from the profile.`)) return;
              start(async () => { const r = await archiveDocumentAction(e.id, d.id); if (r.ok) router.refresh(); else setError(r.message); });
            }}>Archive</button>
          ) : undefined} />
      </Card>
      <ActionDialog open={open} onClose={() => setOpen(false)} title="Upload document" submit="Upload" run={(f) => uploadDocumentAction(e.id, f)}>
        <Field label="Title" required>{(p) => <Input {...p} name="title" required maxLength={200} />}</Field>
        <Field label="Category" required>{(p) => <Select {...p} name="category" defaultValue="other">{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        {e.can.manageDocuments ? (
          <Field label="Who can see it">{(p) => <Select {...p} name="visibility" defaultValue="employee"><option value="employee">The employee and HR</option><option value="hr_only">HR only</option></Select>}</Field>
        ) : <input type="hidden" name="visibility" value="employee" />}
        <Field label="File" required hint="PDF, images, Word, Excel or text, up to 10 MB.">{(p) => <Input {...p} type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.xls,.xlsx" className="py-1.5" />}</Field>
      </ActionDialog>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------------------
// Onboarding
// -------------------------------------------------------------------------------------------------------------

const OWNER_LABEL: Record<string, string> = { hr: 'HR', manager: 'Manager', employee: 'Employee', it: 'IT' };

export function TaskList({ tasks, showEmployee }: { tasks: OnboardingTask[]; showEmployee?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toggle = (t: OnboardingTask) => start(async () => {
    const r = await taskStatusAction(t.id, t.status === 'open' ? 'done' : 'open');
    if (r.ok) router.refresh(); else setError(r.message);
  });
  if (!tasks.length) return <EmptyState title="Nothing to do" description={showEmployee ? 'Onboarding tasks assigned to you appear here.' : 'No onboarding checklist for this employee.'} />;
  return (
    <>
      {error && <div className="px-5 pt-3"><Alert tone="danger">{error}</Alert></div>}
      <ul className="divide-y divide-border">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-5 py-3">
            <button onClick={() => toggle(t)} disabled={pending} aria-label={t.status === 'open' ? `Mark "${t.title}" done` : `Reopen "${t.title}"`} className="mt-0.5 text-fg-subtle hover:text-accent">
              {t.status === 'open' ? <Circle className="size-5" /> : <CheckCircle2 className="size-5 text-success" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className={`text-sm ${t.status !== 'open' ? 'text-fg-subtle line-through' : 'font-medium'}`}>{t.title}</div>
              <div className="text-xs text-fg-subtle">
                {showEmployee && <><Link className="text-accent hover:underline" href={`/employees/${t.employeeId}?tab=onboarding`}>{t.employeeName}<PersonTags employeeId={t.employeeId} name={t.employeeName} className="ml-1.5" /></Link> · </>}
                {OWNER_LABEL[t.owner]}{t.assigneeName ? ` (${t.assigneeName})` : t.owner === 'it' ? ' queue' : ''}
                {t.dueOn && <> · due {t.dueOn}</>}
                {t.completedBy && <> · done by {t.completedBy}</>}
              </div>
            </div>
            {t.overdue && <Badge tone="danger">Overdue</Badge>}
          </li>
        ))}
      </ul>
    </>
  );
}

export function OnboardingTab({ tasks }: { e: EmployeeProfile; tasks: OnboardingTask[] }) {
  const done = tasks.filter((t) => t.status !== 'open').length;
  return (
    <Card>
      <CardHeader title="Onboarding checklist" description={tasks.length ? `${done} of ${tasks.length} done` : undefined} />
      <TaskList tasks={tasks} />
    </Card>
  );
}
