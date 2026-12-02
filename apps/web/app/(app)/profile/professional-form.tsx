'use client';
import { Alert, Button, DatePicker, Field, FormFieldRules, Input, Select } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useFormRules } from '@/lib/form-rules';
import type { FullProfile } from '@/lib/types';
import { editProfessionalAction } from './actions';

export interface ProfessionalOptions {
  designations: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  entities: { id: string; name: string }[];
  people: { id: string; name: string; designation: string | null }[];
}

const TYPES: [string, string][] = [['full_time', 'Full time'], ['part_time', 'Part time'], ['contract', 'Contract'], ['intern', 'Intern'], ['temporary', 'Temporary']];

/**
 * Job and reporting details, changed straight from a person's profile by the Super Workspace and HR (1 December 2026):
 * designation, department, reporting manager, HR manager, office, employment type, grade, work email and office phone.
 * The fields follow the Employee profile form in Form management (renamed, hidden or required there). Job fields are
 * saved as a job change on the date chosen, so the job history stays right.
 */
export function ProfessionalForm({ profile, options, onDone }: { profile: FullProfile; options: ProfessionalOptions; onDone: () => void }) {
  const router = useRouter();
  const p = profile.professional;
  const rules = useFormRules('employee_profile');
  const job = Boolean(profile.can.editJob);
  const contact = Boolean(profile.can.editContact);
  const [error, setError] = useState<{ text: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();
  const [hrMode, setHrMode] = useState<'person' | 'typed'>(p.hrManagerEmployeeId || !p.hrManager ? 'person' : 'typed');
  const today = new Date().toISOString().slice(0, 10);
  const [effectiveFrom, setEffectiveFrom] = useState(p.dateOfJoining > today ? p.dateOfJoining : today);
  const people = options.people.filter((x) => x.id !== profile.employee.id);

  const submit = (form: FormData) => {
    const v = (k: string) => {
      const x = form.get(k);
      return x === null ? undefined : String(x).trim() || null;
    };
    const body: Record<string, unknown> = {};
    if (job) {
      Object.assign(body, {
        designationId: v('designationId'), departmentId: v('departmentId'), managerEmployeeId: v('managerEmployeeId'), locationId: v('locationId'),
        employmentType: v('employmentType') ?? 'full_time', grade: v('grade'), effectiveFrom, note: v('note'),
      });
      const entity = v('legalEntityId');
      if (entity) body.legalEntityId = entity;
    }
    if (contact) {
      Object.assign(body, { workEmail: v('workEmail'), officePhone: v('officePhone') });
      if (hrMode === 'person') Object.assign(body, { hrManagerEmployeeId: v('hrManagerEmployeeId'), ...(p.hrManagerEmployeeId ? {} : { hrManagerName: null }) });
      else Object.assign(body, { hrManagerEmployeeId: null, hrManagerName: v('hrManagerName') });
    }
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
    start(async () => {
      const r = await editProfessionalAction(profile.employee.id, body);
      if (r.ok) { setError(null); onDone(); router.refresh(); } else setError({ text: r.message, fields: r.fieldErrors });
    });
  };

  return (
    <FormFieldRules rules={rules.managed}>
      <form action={submit} className="grid gap-5 px-5 pb-5" data-testid="professional-form">
        {error && (
          <Alert tone="danger">
            {error.text}
            {error.fields && <ul className="mt-1 list-disc pl-5 text-xs">{Object.entries(error.fields).slice(0, 8).map(([k, m]) => <li key={k}>{m}</li>)}</ul>}
          </Alert>
        )}
        {job && (
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Job and reporting</legend>
            <Field label="Designation" fieldKey="designationId">{(f) => <Select {...f} name="designationId" defaultValue={p.designationId ?? ''}><option value="">None</option>{options.designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
            <Field label="Department" fieldKey="departmentId">{(f) => <Select {...f} name="departmentId" defaultValue={p.departmentId ?? ''}><option value="">None</option>{options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
            <Field label="Reporting manager" fieldKey="managerEmployeeId">{(f) => <Select {...f} name="managerEmployeeId" data-testid="pro-manager" defaultValue={p.managerEmployeeId ?? ''}><option value="">No manager</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}{m.designation ? ` (${m.designation})` : ''}</option>)}</Select>}</Field>
            <Field label="Office location" fieldKey="locationId">{(f) => <Select {...f} name="locationId" defaultValue={p.locationId ?? ''}><option value="">None</option>{options.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
            {options.entities.length > 1 && <Field label="Company">{(f) => <Select {...f} name="legalEntityId" defaultValue={p.legalEntityId ?? ''}>{options.entities.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>}
            <Field label="Employment type" fieldKey="employmentType">{(f) => <Select {...f} name="employmentType" defaultValue={p.employmentType}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
            <Field label="Grade" fieldKey="grade">{(f) => <Input {...f} name="grade" maxLength={20} defaultValue={p.grade ?? ''} />}</Field>
            <Field label="Takes effect on" hint="Job changes are kept in the job history from this date.">{(f) => <DatePicker {...f} value={effectiveFrom} min={p.dateOfJoining} onChange={(d: string) => setEffectiveFrom(d)} />}</Field>
            <Field label="Note for the job history" className="sm:col-span-2 lg:col-span-1">{(f) => <Input {...f} name="note" maxLength={500} placeholder="Optional" />}</Field>
          </fieldset>
        )}
        {contact && (
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">HR manager and contact</legend>
            <Field label="HR manager" fieldKey="hrManagerEmployeeId" hint={<button type="button" className="text-accent hover:underline" onClick={() => setHrMode(hrMode === 'person' ? 'typed' : 'person')}>{hrMode === 'person' ? 'Not on SampCrew? Type a name' : 'Pick someone on SampCrew'}</button>}>
              {(f) => hrMode === 'person'
                ? <Select {...f} name="hrManagerEmployeeId" data-testid="pro-hr-manager" defaultValue={p.hrManagerEmployeeId ?? ''}><option value="">None</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}{m.designation ? ` (${m.designation})` : ''}</option>)}</Select>
                : <Input {...f} name="hrManagerName" maxLength={160} defaultValue={p.hrManagerEmployeeId ? '' : (p.hrManager ?? '')} placeholder="Full name" />}
            </Field>
            <Field label="Work email" fieldKey="workEmail">{(f) => <Input {...f} name="workEmail" type="email" defaultValue={p.workEmail ?? ''} />}</Field>
            <Field label="Office phone" fieldKey="officePhone">{(f) => <Input {...f} name="officePhone" type="tel" defaultValue={p.officePhone ?? ''} />}</Field>
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
          <Button type="submit" loading={pending} data-testid="save-professional">Save changes</Button>
        </div>
      </form>
    </FormFieldRules>
  );
}
