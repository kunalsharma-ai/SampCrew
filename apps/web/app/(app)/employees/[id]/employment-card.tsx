'use client';
import { EMPLOYMENT_TYPES, type CorrectEmploymentInput } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, DatePicker, Dialog, Field, Input, Select } from '@crew/ui';
import { Pencil } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { EmployeeProfile } from '@/lib/types';
import { correctEmploymentAction } from '../actions';

const TYPE_LABEL: Record<string, string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern', temporary: 'Temporary' };
const show = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

/**
 * Employment details on the profile, and correcting them when they were entered wrongly at hire or by an import
 * (3 December 2026, Kunal: "after upload, HR can edit or change employee details later"). HR with update access sees
 * Edit; the values are changed in place with a reason, which the audit trail keeps. Department, job title, location
 * and manager are corrected from the Job tab (Transfer, promote or change manager > Correction).
 */
export function EmploymentCard({ e }: { e: EmployeeProfile }) {
  const router = useRouter();
  const canEdit = e.can.update && !e.isSelf && e.status !== 'exited';
  const [open, setOpen] = useState(false);
  const blank = () => ({ employeeCode: e.employeeCode, dateOfJoining: e.dateOfJoining, employmentType: e.employmentType, grade: e.grade ?? '', probationEndDate: e.probationEndDate ?? '', confirmationDate: e.confirmationDate ?? '', reason: '' });
  const [f, setF] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = (k: keyof ReturnType<typeof blank>) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = () => {
    const body: CorrectEmploymentInput = { reason: f.reason.trim() };
    if (f.employeeCode.trim() !== e.employeeCode) body.employeeCode = f.employeeCode.trim();
    if (f.dateOfJoining !== e.dateOfJoining) body.dateOfJoining = f.dateOfJoining;
    if (f.employmentType !== e.employmentType) body.employmentType = f.employmentType as CorrectEmploymentInput['employmentType'];
    if (f.grade.trim() !== (e.grade ?? '')) body.grade = f.grade.trim() || null;
    if (f.probationEndDate !== (e.probationEndDate ?? '')) body.probationEndDate = f.probationEndDate || null;
    if (f.confirmationDate !== (e.confirmationDate ?? '')) body.confirmationDate = f.confirmationDate || null;
    const errs: Record<string, string> = {};
    if (Object.keys(body).length === 1) errs.form = 'Change at least one value';
    if (body.reason.length < 3) errs.reason = 'Say what was wrong';
    if (!f.employeeCode.trim()) errs.employeeCode = 'Enter the employee ID';
    if (!f.dateOfJoining) errs.dateOfJoining = 'Choose the joining date';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    start(async () => {
      setError(null);
      const r = await correctEmploymentAction(e.id, body);
      if (!r.ok) { setError(r.message); return; }
      setOpen(false);
      router.refresh();
    });
  };
  const rows: [string, string][] = [
    ['Employee ID', e.employeeCode], ['Date of joining', show(e.dateOfJoining)], ['Employment type', TYPE_LABEL[e.employmentType] ?? e.employmentType],
    ['Grade', e.grade ?? '—'], ['Probation ends', show(e.probationEndDate)], ['Confirmed on', show(e.confirmationDate)],
  ];
  return (
    <Card data-testid="employment-card">
      <CardHeader title="Employment details" description="As recorded at hire or by an import."
        action={canEdit ? <Button size="sm" variant="secondary" onClick={() => { setF(blank()); setErrors({}); setError(null); setOpen(true); }} data-testid="employment-edit"><Pencil className="size-3.5" /> Edit</Button> : undefined} />
      <CardBody>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[0.8125rem] sm:grid-cols-3">
          {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-fg-subtle">{k}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
      </CardBody>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Correct employment details"
        description="Fix details entered wrongly, at hire or by an import. They are changed in place, not as a job change from a date; the reason is kept in the audit trail."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={pending} data-testid="employment-save">Save correction</Button></>}>
        <div className="grid gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {errors.form && <Alert tone="warning">{errors.form}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Employee ID" required error={errors.employeeCode}>{(p) => <Input {...p} value={f.employeeCode} onChange={(ev) => set('employeeCode')(ev.target.value)} maxLength={40} data-testid="employment-code" />}</Field>
            <Field label="Date of joining" required error={errors.dateOfJoining} hint="A salary that started on the old date moves with it">{(p) => <DatePicker {...p} value={f.dateOfJoining} onChange={set('dateOfJoining')} calendarLabel="Choose the joining date" data-testid="employment-joining" />}</Field>
            <Field label="Employment type">{(p) => (
              <Select {...p} value={f.employmentType} onChange={(ev) => set('employmentType')(ev.target.value)}>
                {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}
              </Select>
            )}</Field>
            <Field label="Grade">{(p) => <Input {...p} value={f.grade} onChange={(ev) => set('grade')(ev.target.value)} maxLength={40} />}</Field>
            <Field label="Probation ends" hint="Leave empty for no probation">{(p) => <DatePicker {...p} value={f.probationEndDate} onChange={set('probationEndDate')} min={f.dateOfJoining || undefined} calendarLabel="Choose the probation end date" />}</Field>
            <Field label="Confirmed on">{(p) => <DatePicker {...p} value={f.confirmationDate} onChange={set('confirmationDate')} min={f.dateOfJoining || undefined} calendarLabel="Choose the confirmation date" />}</Field>
          </div>
          <Field label="What was wrong" required error={errors.reason} hint="For example: joining date imported as 04/05 instead of 05/04">{(p) => <Input {...p} value={f.reason} onChange={(ev) => set('reason')(ev.target.value)} maxLength={500} data-testid="employment-reason" />}</Field>
          <p className="text-xs text-fg-subtle">
            Name, contact details and date of birth: Edit under Personal and contact details. Department, job title, location or manager:{' '}
            <Link className="font-medium text-accent hover:underline" href={`/employees/${e.id}?tab=job`}>Job tab</Link>, then Transfer, promote or change manager with the reason Correction. Address, emergency contact and education:{' '}
            <Link className="font-medium text-accent hover:underline" href={`/profile/${e.id}`}>Full profile</Link>.
          </p>
        </div>
      </Dialog>
    </Card>
  );
}
