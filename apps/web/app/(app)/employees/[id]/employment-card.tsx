'use client';
import { EMPLOYMENT_TYPES, type CorrectEmploymentInput } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, DatePicker, Dialog, Field, FormFieldRules, Input, revealFieldErrors, Select, Textarea } from '@crew/ui';
import { Pencil } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { EmployeeProfile } from '@/lib/types';
import { useFormRules } from '@/lib/form-rules';
import { extrasBody, FormExtraInputs, FormExtraValues } from '@/components/form-extras';
import { correctEmploymentAction } from '../actions';

const TYPE_LABEL: Record<string, string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern', temporary: 'Temporary' };
const show = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

export interface PersonOption { id: string; displayName: string; employeeCode: string }
/** The choices of Edit employment details (issue #161): designations, departments, offices and companies. */
export interface EmploymentOptions {
  designations: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  entities: { id: string; name: string }[];
}
/** Built-in names of the fields, for the reason written from the changes (Form management can rename them). */
const FIELD_LABEL: Record<string, string> = {
  designationId: 'Designation', departmentId: 'Department', locationId: 'Office location', legalEntityId: 'Company', employeeCode: 'Employee ID',
  dateOfJoining: 'Date of joining', employmentType: 'Employment type', grade: 'Grade', confirmationDate: 'Confirmed on',
  managerEmployeeId: 'Reports to', hrManagerEmployeeId: 'HR manager',
};
const NO_OPTIONS: EmploymentOptions = { designations: [], departments: [], locations: [], entities: [] };

/** HR (not the person themselves) edits employment details of someone who has not left. */
export const canEditEmployment = (e: EmployeeProfile) => e.can.update && !e.isSelf && e.status !== 'exited';

/**
 * Employment details on the profile, and changing them (3 December 2026, Kunal: "after upload, HR can edit or change
 * employee details later"; issue #149: the HR Workspace sets Reports To and HR manager here too). Details entered
 * wrongly are changed in place with a reason, which the audit trail keeps. A new reporting manager is recorded as a
 * manager change from today, so the Job tab keeps who they reported to before. Issue #161 (10 December 2026): the
 * dialog follows Form management > Edit employment details: every field turned on there is shown and saved
 * (designation, department, Reports To, HR manager, office, company, employment type, grade, employee ID, dates),
 * a field turned off is not offered, renamed fields keep their name, and fields added there are kept with the person.
 */
export function EmploymentCard({ e, people, options = NO_OPTIONS, extras = {} }: { e: EmployeeProfile; people: PersonOption[]; options?: EmploymentOptions; extras?: Record<string, string> }) {
  const form = useFormRules('employee_employment');
  const rows: [string, string][] = [
    [form.label('designationId', 'Designation'), e.designationName ?? '—'], [form.label('departmentId', 'Department'), e.departmentName ?? '—'],
    [form.label('employeeCode', 'Employee ID'), e.employeeCode], [form.label('dateOfJoining', 'Date of joining'), show(e.dateOfJoining)],
    [form.label('employmentType', 'Employment type'), TYPE_LABEL[e.employmentType] ?? e.employmentType],
    [form.label('grade', 'Grade'), e.grade ?? '—'], [form.label('confirmationDate', 'Confirmed on'), show(e.confirmationDate)],
    [form.label('managerEmployeeId', 'Reports to'), e.managerName ?? '—'], [form.label('hrManagerEmployeeId', 'HR manager'), e.hrManagerName ?? '—'],
    [form.label('locationId', 'Office location'), e.locationName ?? '—'],
  ];
  const added = form.extras.filter((x) => extras[x.key]).map((x) => ({ key: x.key, label: x.label, value: x.type === 'yes_no' ? (extras[x.key] === 'yes' ? 'Yes' : 'No') : extras[x.key]! }));
  return (
    <Card data-testid="employment-card">
      <CardHeader title="Employment details" description="As recorded at hire or by an import."
        action={<EmploymentEditButton e={e} people={people} options={options} extras={extras} testId="employment-edit" />} />
      <CardBody>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[0.8125rem] sm:grid-cols-3">
          {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-fg-subtle">{k}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
        <FormExtraValues items={added} className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[0.8125rem] sm:grid-cols-3" />
      </CardBody>
    </Card>
  );
}

/** The Edit button and its dialog, on the Employment details card and on the Overview's Employment section. */
export function EmploymentEditButton({ e, people, options = NO_OPTIONS, extras = {}, testId }: {
  e: EmployeeProfile; people: PersonOption[]; options?: EmploymentOptions; extras?: Record<string, string>; testId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const editable = canEditEmployment(e);
  // Form management > Edit employment details (issue #161): shown, required, renamed, help, order and added fields.
  const form = useFormRules('employee_employment', editable);
  const blank = () => ({
    designationId: e.designationId ?? '', departmentId: e.departmentId ?? '', locationId: e.locationId ?? '', legalEntityId: e.legalEntityId ?? '',
    employeeCode: e.employeeCode, dateOfJoining: e.dateOfJoining, employmentType: e.employmentType, grade: e.grade ?? '', confirmationDate: e.confirmationDate ?? '',
    managerEmployeeId: e.managerEmployeeId ?? '', hrManagerEmployeeId: e.hrManagerEmployeeId ?? '', reason: '',
  });
  const [f, setF] = useState(blank);
  const [extra, setExtra] = useState<Record<string, string>>(extras);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  // Issue #207: the reason is written from the changes until HR types their own (clearing it writes it again).
  const reasonTyped = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!tries || !Object.keys(errors).length) return;
    // After the messages have rendered under their fields: the first one is scrolled to, focused and ringed.
    const t = window.setTimeout(() => revealFieldErrors(formRef.current), 30);
    return () => window.clearTimeout(t);
  }, [errors, tries]);
  if (!editable) return null;
  type Key = keyof ReturnType<typeof blank>;
  const nameOf = (list: { id: string; name?: string; displayName?: string }[], id: string) => (id ? (list.find((x) => x.id === id)?.name ?? list.find((x) => x.id === id)?.displayName ?? 'someone else') : '');
  /** A value as people read it: names for the choices, dates as on the card. */
  const readable = (k: Key, v: string): string => {
    switch (k) {
      case 'designationId': return nameOf(designations, v);
      case 'departmentId': return nameOf(departments, v);
      case 'locationId': return nameOf(locations, v);
      case 'legalEntityId': return nameOf(options.entities, v);
      case 'managerEmployeeId': return nameOf(managerChoices, v);
      case 'hrManagerEmployeeId': return v ? nameOf(hrChoices, v) : (e.hrManagerName && !e.hrManagerEmployeeId ? e.hrManagerName : '');
      case 'employmentType': return TYPE_LABEL[v] ?? v;
      case 'dateOfJoining': case 'confirmationDate': return v ? show(v) : '';
      default: return v.trim();
    }
  };
  /** The reason written from what changed, field by field, with the names set in Form management. */
  const describe = (next: ReturnType<typeof blank>, nextExtra: Record<string, string>): string => {
    const was = blank();
    const parts: string[] = [];
    const line = (label: string, from: string, to: string) => {
      if (from === to) return;
      parts.push(!from ? `${label} set to ${to}` : !to ? `${label} removed (was ${from})` : `${label} changed from ${from} to ${to}`);
    };
    for (const k of Object.keys(was) as Key[]) {
      if (k === 'reason' || !shown(k) || (k === 'legalEntityId' && options.entities.length < 2)) continue;
      const fallback = FIELD_LABEL[k] ?? k;
      line(form.label(k, fallback), readable(k, was[k]), readable(k, next[k]));
    }
    for (const x of form.extras) {
      const fmt = (v: string | undefined) => (x.type === 'yes_no' ? (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : '') : (v ?? '').trim());
      line(x.label, fmt(extras[x.key]), fmt(nextExtra[x.key]));
    }
    return parts.length ? `${parts.join('; ')}.`.slice(0, 500) : '';
  };
  const set = (k: Key) => (v: string) => setF((x) => {
    const next = { ...x, [k]: v };
    if (k === 'reason') reasonTyped.current = v.trim() !== '';
    else if (!reasonTyped.current) next.reason = describe(next, extra);
    return next;
  });
  const setExtras = (next: Record<string, string>) => {
    setExtra(next);
    if (!reasonTyped.current) setF((x) => ({ ...x, reason: describe(x, next) }));
  };
  const shown = (k: string) => form.show(k);
  const choices = people.filter((p) => p.id !== e.id);
  // Someone set before who is not in the list (left, or outside what this HR sees) stays selectable as they are.
  const keep = (id: string | null | undefined, name: string | null | undefined) => (id && !choices.some((p) => p.id === id) ? [{ id, displayName: name ?? 'Current', employeeCode: '' }] : []);
  const managerChoices = [...keep(e.managerEmployeeId, e.managerName), ...choices];
  const hrChoices = [...keep(e.hrManagerEmployeeId, e.hrManagerName), ...choices];
  // The same for a designation, department or office no longer in the list.
  const withCurrent = (list: { id: string; name: string }[], id: string | null | undefined, name: string | null | undefined) =>
    (id && !list.some((x) => x.id === id) ? [{ id, name: name ?? 'Current' }, ...list] : list);
  const designations = withCurrent(options.designations, e.designationId, e.designationName);
  const departments = withCurrent(options.departments, e.departmentId, e.departmentName);
  const locations = withCurrent(options.locations, e.locationId, e.locationName);
  const label = (p: PersonOption) => (p.employeeCode ? `${p.displayName} (${p.employeeCode})` : p.displayName);
  const save = () => {
    const body: CorrectEmploymentInput = { reason: f.reason.trim() };
    const was: Record<Key, string> = blank();
    const text = (k: Key) => (k === 'employeeCode' || k === 'grade' ? f[k].trim() : f[k]);
    for (const k of Object.keys(was) as Key[]) {
      if (k === 'reason' || !shown(k) || text(k) === was[k]) continue;
      const v = text(k);
      (body as Record<string, unknown>)[k] = v === '' && k !== 'employeeCode' && k !== 'dateOfJoining' ? null : v;
    }
    const errs: Record<string, string> = {};
    // Required in Form management: a field shown on the form cannot be left empty.
    for (const r of form.rules) {
      if (!r.visible || r.deleted || !r.required || r.key === 'reason' || !(r.key in f)) continue;
      if (r.key === 'legalEntityId' && options.entities.length < 2) continue;
      if (!String(f[r.key as Key] ?? '').trim()) errs[r.key] = `${r.label} is required`;
    }
    for (const x of form.extras) if (x.required && !String(extra[x.key] ?? '').trim()) errs[x.key] = `${x.label} is required`;
    if (form.extras.length) {
      const next = Object.fromEntries(form.extras.map((x) => [x.key, extra[x.key] ?? '']));
      if (form.extras.some((x) => (next[x.key] ?? '') !== (extras[x.key] ?? ''))) body.extras = { ...Object.fromEntries(form.extras.map((x) => [x.key, null])), ...extrasBody(next) };
    }
    if (Object.keys(body).length === 1) errs.form = 'Change at least one value';
    if (body.reason.length < 3) errs.reason = 'Say why it changes';
    if (shown('employeeCode') && !f.employeeCode.trim()) errs.employeeCode = 'Enter the employee ID';
    if (shown('dateOfJoining') && !f.dateOfJoining) errs.dateOfJoining = 'Choose the joining date';
    setErrors(errs);
    setTries((n) => n + 1);
    if (Object.keys(errs).length) return;
    start(async () => {
      setError(null);
      const r = await correctEmploymentAction(e.id, body);
      if (!r.ok) { setError(r.message); return; }
      setOpen(false);
      router.refresh();
    });
  };
  const visibleCount = form.rules.filter((r) => r.visible && !r.deleted && r.key !== 'reason').length;
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => { reasonTyped.current = false; setF(blank()); setExtra(extras); setErrors({}); setError(null); setTries(0); setOpen(true); }} data-testid={testId}><Pencil className="size-3.5" /> Edit</Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Edit employment details"
        description="Change their job and reporting, or fix details entered wrongly at hire or by an import. Job and reporting changes are kept in the job history from today; the reason is kept in the audit trail."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={pending} data-testid="employment-save">Save</Button></>}>
        <FormFieldRules rules={form.managed}>
          <div className="grid gap-4" data-testid="employment-form" ref={formRef}>
            {error && <Alert tone="danger">{error}</Alert>}
            {errors.form && <Alert tone="warning">{errors.form}</Alert>}
            {form.rules.length > 0 && visibleCount === 0 && <Alert tone="info">Every field of Edit employment details is turned off in Form management.</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field fieldKey="designationId" label="Designation" error={errors.designationId}>{(p) => (
                <Select {...p} value={f.designationId} onChange={(ev) => set('designationId')(ev.target.value)} data-testid="employment-designation">
                  <option value="">None</option>
                  {designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              )}</Field>
              <Field fieldKey="departmentId" label="Department" error={errors.departmentId}>{(p) => (
                <Select {...p} value={f.departmentId} onChange={(ev) => set('departmentId')(ev.target.value)} data-testid="employment-department">
                  <option value="">None</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              )}</Field>
              <Field fieldKey="managerEmployeeId" label="Reports to" error={errors.managerEmployeeId} hint="Their manager approves their leave and attendance. Recorded as a manager change from today.">{(p) => (
                <Select {...p} value={f.managerEmployeeId} onChange={(ev) => set('managerEmployeeId')(ev.target.value)} data-testid="employment-manager">
                  <option value="">No manager</option>
                  {managerChoices.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
                </Select>
              )}</Field>
              <Field fieldKey="hrManagerEmployeeId" label="HR manager" error={errors.hrManagerEmployeeId} hint="The HR person who looks after them">{(p) => (
                <Select {...p} value={f.hrManagerEmployeeId} onChange={(ev) => set('hrManagerEmployeeId')(ev.target.value)} data-testid="employment-hr-manager">
                  <option value="">{e.hrManagerName && !e.hrManagerEmployeeId ? `${e.hrManagerName} (as written)` : 'No HR manager'}</option>
                  {hrChoices.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
                </Select>
              )}</Field>
              <Field fieldKey="locationId" label="Office location" error={errors.locationId}>{(p) => (
                <Select {...p} value={f.locationId} onChange={(ev) => set('locationId')(ev.target.value)} data-testid="employment-location">
                  <option value="">None</option>
                  {locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              )}</Field>
              {options.entities.length > 1 && <Field fieldKey="legalEntityId" label="Company (legal entity)" error={errors.legalEntityId}>{(p) => (
                <Select {...p} value={f.legalEntityId} onChange={(ev) => set('legalEntityId')(ev.target.value)} data-testid="employment-entity">
                  {options.entities.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
              )}</Field>}
              <Field fieldKey="employmentType" label="Employment type" error={errors.employmentType}>{(p) => (
                <Select {...p} value={f.employmentType} onChange={(ev) => set('employmentType')(ev.target.value)} data-testid="employment-type">
                  {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}
                </Select>
              )}</Field>
              <Field fieldKey="grade" label="Grade" error={errors.grade}>{(p) => <Input {...p} value={f.grade} onChange={(ev) => set('grade')(ev.target.value)} maxLength={40} data-testid="employment-grade" />}</Field>
              <Field fieldKey="employeeCode" label="Employee ID" required error={errors.employeeCode}>{(p) => <Input {...p} value={f.employeeCode} onChange={(ev) => set('employeeCode')(ev.target.value)} maxLength={40} data-testid="employment-code" />}</Field>
              <Field fieldKey="dateOfJoining" label="Date of joining" required error={errors.dateOfJoining} hint="A salary that started on the old date moves with it">{(p) => <DatePicker {...p} value={f.dateOfJoining} onChange={set('dateOfJoining')} calendarLabel="Choose the joining date" data-testid="employment-joining" />}</Field>
              <Field fieldKey="confirmationDate" label="Confirmed on" error={errors.confirmationDate}
                hint="On probation until this date, then permanent. A future date changes their status on the day.">{(p) => <DatePicker {...p} value={f.confirmationDate} onChange={set('confirmationDate')} min={f.dateOfJoining || undefined} calendarLabel="Choose the confirmation date" data-testid="employment-confirmed" />}</Field>
            </div>
            <FormExtraInputs extras={form.extras} level={form.view?.viewerLevel} values={extra} onChange={setExtras} errors={errors} />
            <Field fieldKey="reason" label="Reason" required error={errors.reason} hint={reasonTyped.current ? 'Your own words are kept. Clear the box to write it from your changes again.' : 'Written from your changes as you make them. Change it or add why, for example: new reporting manager after the team change.'}>{(p) => <Textarea {...p} rows={3} value={f.reason} onChange={(ev) => set("reason")(ev.target.value)} maxLength={500} data-testid="employment-reason" />}</Field>
            <p className="text-xs text-fg-subtle">
              Name, contact details and date of birth: Edit under Personal and contact details. Address, emergency contact and education:{' '}
              <Link className="font-medium text-accent hover:underline" href={`/profile/${e.id}`}>Full profile</Link>. Choose which fields show here in{' '}
              <Link className="font-medium text-accent hover:underline" href="/settings/forms?form=employee_employment">Form management</Link>.
            </p>
          </div>
        </FormFieldRules>
      </Dialog>
    </>
  );
}
