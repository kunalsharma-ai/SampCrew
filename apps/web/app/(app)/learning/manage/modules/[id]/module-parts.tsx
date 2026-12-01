'use client';
import { EMPTY_LEARNING_AUDIENCE, audienceIsEmpty, type LearningAudience } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, DatePicker, Dialog, Field, Input, Select, Table, TBody, TD, TH, THead, TR, Textarea, buttonClass, cn } from '@crew/ui';
import { Archive, Download, RotateCcw, Send, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useState } from 'react';
import { useRunner } from '../../../../recruitment/use-runner';
import { archiveModuleAction, assignModuleAction, cancelEnrolmentAction, publishModuleAction, stopAudienceAction, unscheduleModuleAction } from '../../../actions';
import { dateLabel, DueLabel, LearnerStatusBadge, ProgressBar, scoreLabel } from '../../../labels';
import type { AssignOptionsView, EnrolmentRow, LearningAccessView, LearningOptions, ModuleDetail, Tally } from '../../../types';
import { PersonTags } from '@/components/person-tags';

export function ModuleActions({ module: m }: { module: ModuleDetail }) {
  const { pending, notice, run } = useRunner();
  const [publishOpen, setPublishOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [note, setNote] = useState('');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  if (!m.can.publish) return notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null;
  const canPublish = m.status === 'draft' || m.status === 'scheduled' || (m.status === 'published' && m.unpublishedChanges);
  return (
    <div className="grid justify-items-end gap-2">
      <div className="flex flex-wrap gap-2">
        {canPublish && <Button size="sm" onClick={() => setPublishOpen(true)} data-testid="publish-module"><Send className="size-4" aria-hidden />{m.status === 'published' ? 'Publish changes' : 'Publish'}</Button>}
        {m.status === 'scheduled' && <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => unscheduleModuleAction(m.id))}>Back to draft</Button>}
        {m.status !== 'archived' ? <Button data-delete-area="learning" size="sm" variant="ghost" onClick={() => setArchiveOpen(true)}><Archive className="size-4" aria-hidden />Archive</Button>
          : <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => archiveModuleAction(m.id, true))}><RotateCcw className="size-4" aria-hidden />Restore</Button>}
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <Dialog open={publishOpen} onClose={() => setPublishOpen(false)} title={m.status === 'published' ? 'Publish the changes' : 'Publish the module'}
        description={m.status === 'published' ? 'This becomes the next version. People who finished an earlier version keep their record; people still learning keep the version they started.' : 'Published modules can be assigned, and appear in the library if they are open for enrolling.'}
        footer={<>
          <Button variant="secondary" onClick={() => setPublishOpen(false)}>Cancel</Button>
          <Button loading={pending} disabled={when === 'later' && !at} data-testid="confirm-publish" onClick={() => run(() => publishModuleAction(m.id, when === 'later' && at ? new Date(at).toISOString() : null, note), () => setPublishOpen(false))}>
            {when === 'later' ? 'Schedule' : 'Publish now'}
          </Button>
        </>}>
        <div className="grid gap-4">
          {m.status !== 'published' && (
            <div className="flex gap-4 text-[0.8125rem]" role="radiogroup" aria-label="When">
              <label className="flex items-center gap-2"><input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} />Now</label>
              <label className="flex items-center gap-2"><input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} />At a later time</label>
            </div>
          )}
          {when === 'later' && <Field label="Publish at">{(p) => <Input {...p} type="datetime-local" value={at} min={new Date().toISOString().slice(0, 16)} onChange={(e) => setAt(e.target.value)} />}</Field>}
          <Field label="What changed" hint="Kept with the version">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={m.version ? 'For example, updated the fire exit video' : 'First version'} />}</Field>
        </div>
      </Dialog>
      <Dialog open={archiveOpen} onClose={() => setArchiveOpen(false)} title="Archive this module?" description="Nobody new can be enrolled. People keep their records and can finish what they started. You can restore it later."
        footer={<><Button variant="secondary" onClick={() => setArchiveOpen(false)}>Cancel</Button><Button data-delete-area="learning" data-delete="learning module" variant="danger" loading={pending} onClick={() => run(() => archiveModuleAction(m.id, false), () => setArchiveOpen(false))}>Archive</Button></>}>
        <p className="text-[0.8125rem] text-fg-muted">{m.assigned} enrolment{m.assigned === 1 ? '' : 's'} stay on record.</p>
      </Dialog>
    </div>
  );
}

function Chips({ label, all, chosen, onToggle, testId }: { label: string; all: { id: string; name: string }[]; chosen: string[]; onToggle: (id: string) => void; testId: string }) {
  const [q, setQ] = useState('');
  if (!all.length) return null;
  const shown = all.filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  return (
    <fieldset className="grid gap-1.5" data-testid={testId}>
      <legend className="mb-1 flex w-full items-center justify-between text-xs font-medium">{label}{all.length > 10 && <Input aria-label={`Find ${label.toLowerCase()}`} placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} className="h-7 max-w-32 text-xs" />}</legend>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((x) => (
          <button key={x.id} type="button" aria-pressed={chosen.includes(x.id)} onClick={() => onToggle(x.id)}
            className={cn('rounded-full border px-2.5 py-1 text-xs', chosen.includes(x.id) ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:text-fg')}>
            {x.name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const EMPLOYMENT = [{ id: 'full_time', name: 'Full time' }, { id: 'part_time', name: 'Part time' }, { id: 'contract', name: 'Contract' }, { id: 'intern', name: 'Intern' }, { id: 'temporary', name: 'Temporary' }];

const NO_OPTIONS: Required<AssignOptionsView> = { startsOn: null, mandatory: true, priority: null, reminders: true, remindDaysBefore: null, maxAttempts: null, instructions: '' };

function optionSummary(o: AssignOptionsView) {
  return [o.mandatory === false ? 'Optional' : 'Mandatory', o.startsOn && `starts ${dateLabel(o.startsOn)}`, o.priority && `${o.priority} priority`, o.maxAttempts != null && (o.maxAttempts ? `${o.maxAttempts} attempts` : 'unlimited attempts'), o.reminders === false && 'no reminders'].filter(Boolean).join(' · ');
}

export function AssignPanel({ module: m, options, access }: { module: ModuleDetail; options: LearningOptions; access: LearningAccessView }) {
  const { pending, notice, run } = useRunner();
  const [a, setA] = useState<LearningAudience>(EMPTY_LEARNING_AUDIENCE);
  const [due, setDue] = useState('');
  const [keep, setKeep] = useState(false);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ dept: '', role: '', manager: '', ws: '' });
  const [opt, setOpt] = useState<Required<AssignOptionsView>>(NO_OPTIONS);
  const toggle = (key: 'hrWorkspaceIds' | 'departmentIds' | 'designationIds' | 'locationIds' | 'employeeIds' | 'managerIds', id: string) => setA({ ...a, [key]: a[key].includes(id) ? a[key].filter((x) => x !== id) : [...a[key], id] });
  const filtering = !!(f.dept || f.role || f.manager || f.ws);
  const people = q.trim().length >= 2 || filtering ? options.people.filter((p) =>
    (!q.trim() || `${p.name} ${p.code}`.toLowerCase().includes(q.trim().toLowerCase()))
    && (!f.dept || p.departmentId === f.dept) && (!f.role || p.designationId === f.role) && (!f.manager || p.managerId === f.manager)
    && (!f.ws || (f.ws === 'central' ? !p.hrWorkspaceId : p.hrWorkspaceId === f.ws))).slice(0, 50) : [];
  const names = new Map(options.people.map((p) => [p.id, p.name]));
  const managers = options.managers ?? [];
  const empty = audienceIsEmpty(a);
  const reach = a.all ? options.people.length : new Set([
    ...options.people.filter((p) => a.employeeIds.includes(p.id) || (p.hrWorkspaceId && a.hrWorkspaceIds.includes(p.hrWorkspaceId)) || (a.central && !p.hrWorkspaceId) || (p.managerId && a.managerIds.includes(p.managerId))).map((p) => p.id),
  ]).size;
  const nameOf = (list: { id: string; name: string }[], id: string | null | undefined) => (id ? list.find((x) => x.id === id)?.name : null) ?? null;
  if (m.status !== 'published') return <Alert tone="info">Publish the module before assigning it.</Alert>;
  if (!access.caps.assign) return <Alert tone="warning">Your Super Workspace has not let your HR Workspace assign learning.</Alert>;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader title="Assign this module" description="Choose who should take it. Anyone in any of the chosen groups is enrolled and told. People who already have it open, or finished this version, are skipped." />
        <CardBody className="grid gap-4">
          {options.canAssignCentral && <Checkbox label={access.level === 'super' ? 'All employees' : 'Everyone you look after'} checked={a.all} onChange={(e) => setA({ ...a, all: e.target.checked })} data-testid="audience-all" />}
          {!a.all && (
            <>
              <Chips label="HR Workspaces" all={options.hrWorkspaces} chosen={a.hrWorkspaceIds} onToggle={(id) => toggle('hrWorkspaceIds', id)} testId="audience-hr-workspaces" />
              {options.canAssignCentral && <Checkbox label="Central group" description="People not in any HR Workspace" checked={a.central} onChange={(e) => setA({ ...a, central: e.target.checked })} />}
              <Chips label="Departments" all={options.departments} chosen={a.departmentIds} onToggle={(id) => toggle('departmentIds', id)} testId="audience-departments" />
              <Chips label="Job roles" all={options.designations} chosen={a.designationIds} onToggle={(id) => toggle('designationIds', id)} testId="audience-designations" />
              <Chips label="Locations" all={options.locations} chosen={a.locationIds} onToggle={(id) => toggle('locationIds', id)} testId="audience-locations" />
              <Chips label="Employment types" all={EMPLOYMENT} chosen={a.employmentTypes} onToggle={(id) => setA({ ...a, employmentTypes: a.employmentTypes.includes(id as never) ? a.employmentTypes.filter((x) => x !== id) : [...a.employmentTypes, id as LearningAudience['employmentTypes'][number]] })} testId="audience-employment" />
              {managers.length > 0 && <Chips label="Reporting managers' teams" all={managers.map((x) => ({ id: x.id, name: `${x.name} (${x.team})` }))} chosen={a.managerIds} onToggle={(id) => toggle('managerIds', id)} testId="audience-managers" />}
              <div className="grid gap-1.5">
                <span className="text-xs font-medium">Specific people</span>
                <div className="flex flex-wrap gap-1.5">{a.employeeIds.map((id) => <Badge key={id}>{names.get(id) ?? 'Employee'}<button type="button" aria-label={`Remove ${names.get(id) ?? 'person'}`} onClick={() => toggle('employeeIds', id)}><X className="size-3" /></button></Badge>)}</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <Input aria-label="Find people" placeholder="Name or employee ID" value={q} onChange={(e) => setQ(e.target.value)} className="lg:col-span-1" data-testid="audience-people" />
                  <Select aria-label="Department" value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })} data-testid="people-filter-department"><option value="">Any department</option>{options.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                  <Select aria-label="Designation" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="">Any designation</option>{options.designations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                  <Select aria-label="Reporting manager" value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })} data-testid="people-filter-manager"><option value="">Any reporting manager</option>{managers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                  <Select aria-label="Workspace" value={f.ws} onChange={(e) => setF({ ...f, ws: e.target.value })}><option value="">Any workspace</option>{options.canAssignCentral && <option value="central">Central group</option>}{options.hrWorkspaces.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
                </div>
                {people.length > 0 && (
                  <div className="grid gap-1 rounded-lg border border-border p-1" data-testid="people-results">
                    <div className="flex items-center justify-between px-2 pt-1 text-xs text-fg-muted">
                      <span>{people.length === 50 ? 'First 50 matches' : `${people.length} match${people.length === 1 ? '' : 'es'}`}</span>
                      <button type="button" className="font-medium text-accent hover:underline" onClick={() => setA({ ...a, employeeIds: [...new Set([...a.employeeIds, ...people.map((p) => p.id)])] })} data-testid="people-add-all">Add all</button>
                    </div>
                    <ul className="grid max-h-64 gap-0.5 overflow-y-auto">
                      {people.map((p) => {
                        const picked = a.employeeIds.includes(p.id);
                        const meta = [p.code, nameOf(options.departments, p.departmentId), nameOf(options.designations, p.designationId), nameOf(managers, p.managerId) && `reports to ${nameOf(managers, p.managerId)}`].filter(Boolean).join(' · ');
                        return <li key={p.id}><button type="button" className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[0.8125rem] hover:bg-bg-subtle', picked && 'bg-accent/10')} onClick={() => toggle('employeeIds', p.id)}><span>{p.name} <span className="text-xs text-fg-subtle">{meta}</span></span>{picked && <Badge tone="info">Added</Badge>}</button></li>;
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Start date" hint="Optional. It shows as upcoming until then">{(p) => <DatePicker id={p.id} value={opt.startsOn ?? ''} min={new Date().toISOString().slice(0, 10)} onChange={(v) => setOpt({ ...opt, startsOn: v || null })} calendarLabel="Choose the start date" />}</Field>
            <Field label="Due date" hint={m.defaultDueDays ? `Empty: due ${m.defaultDueDays} days after enrolling` : 'Optional'}>{(p) => <DatePicker id={p.id} value={due} min={opt.startsOn || new Date().toISOString().slice(0, 10)} onChange={setDue} calendarLabel="Choose the due date" />}</Field>
            <Field label="Priority">{(p) => <Select {...p} value={opt.priority ?? ''} onChange={(e) => setOpt({ ...opt, priority: e.target.value || null })} data-testid="assign-priority"><option value="">The module’s own ({m.priority ?? 'normal'})</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select>}</Field>
            <Field label="Attempts allowed on each assessment" hint="Empty uses the assessment’s setting. 0 means no limit">{(p) => <Input {...p} type="number" min={0} max={20} value={opt.maxAttempts ?? ''} onChange={(e) => setOpt({ ...opt, maxAttempts: e.target.value === '' ? null : Number(e.target.value) })} data-testid="assign-max-attempts" />}</Field>
            <Field label="Remind before the due date (days)" hint="Empty uses Learning settings">{(p) => <Input {...p} type="number" min={1} max={30} disabled={!opt.reminders} value={opt.remindDaysBefore ?? ''} onChange={(e) => setOpt({ ...opt, remindDaysBefore: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
            <div className="grid content-start gap-2 pt-6">
              <Checkbox label="Mandatory" description="Untick to offer it as optional learning" checked={opt.mandatory} onChange={(e) => setOpt({ ...opt, mandatory: e.target.checked })} data-testid="assign-mandatory" />
              <Checkbox label="Send reminders" checked={opt.reminders} onChange={(e) => setOpt({ ...opt, reminders: e.target.checked })} />
              <Checkbox label="Keep enrolling new people" description="New joiners and transfers who match are enrolled automatically" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            </div>
          </div>
          <Field label="Instructions for the learners" hint="Optional. Shown on the course and in the notice">{(p) => <Textarea {...p} rows={2} maxLength={2000} value={opt.instructions} onChange={(e) => setOpt({ ...opt, instructions: e.target.value })} data-testid="assign-instructions" />}</Field>
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <div className="flex flex-wrap items-center gap-3">
            <Button loading={pending} disabled={empty} data-testid="assign-module" onClick={() => run(() => assignModuleAction(m.id, a, due || null, keep, opt), () => { setA(EMPTY_LEARNING_AUDIENCE); setDue(''); setKeep(false); setOpt(NO_OPTIONS); })}>Assign</Button>
            {!empty && (a.all || !a.departmentIds.length && !a.designationIds.length && !a.locationIds.length && !a.employmentTypes.length) && <span className="text-xs text-fg-muted">Reaches about {reach} {reach === 1 ? 'person' : 'people'}</span>}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Assigned to" />
        {m.audiences.length ? (
          <Table aria-label="Assignments">
            <THead><TR><TH>Audience</TH><TH>Due</TH><TH className="text-right">Enrolled</TH><TH>New people</TH><TH>Assigned</TH><TH /></TR></THead>
            <TBody>
              {m.audiences.map((x) => (
                <TR key={x.id}>
                  <TD className="font-medium">{x.description}{x.options && Object.keys(x.options).length > 0 && <span className="block text-xs font-normal text-fg-muted">{optionSummary(x.options)}</span>}</TD>
                  <TD className="text-fg-muted">{x.dueOn ? dateLabel(x.dueOn) : '—'}</TD>
                  <TD className="text-right tabular-nums">{x.enrolled}</TD>
                  <TD>{x.keepEnrolling && x.active ? <Badge tone="info">Enrolled automatically</Badge> : <span className="text-xs text-fg-subtle">Not added</span>}</TD>
                  <TD className="text-fg-muted">{dateLabel(x.createdAt)}</TD>
                  <TD className="text-right">{x.keepEnrolling && x.active && <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => stopAudienceAction(m.id, x.id))}>Stop adding</Button>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : <p className="px-5 pb-5 text-[0.8125rem] text-fg-muted">Not assigned yet.</p>}
      </Card>
    </div>
  );
}

export function LearnersTable({ module: m, data, canAssign }: { module: ModuleDetail; data: { rows: EnrolmentRow[]; total: number; summary: Tally; canExport: boolean }; canAssign: boolean }) {
  const { pending, notice, run } = useRunner();
  const [remove, setRemove] = useState<EnrolmentRow | null>(null);
  const [reason, setReason] = useState('');
  const [filter, setFilter] = useState('');
  const rows = data.rows.filter((r) => !filter || r.status === filter);
  const s = data.summary;
  return (
    <Card>
      <CardHeader title={`${data.total} learner${data.total === 1 ? '' : 's'}`} description={`${s.completed} completed · ${s.inProgress} in progress · ${s.notStarted} not started · ${s.overdue} overdue${s.averageScore !== null ? ` · average score ${s.averageScore}%` : ''}`}
        action={data.canExport ? <a className={buttonClass('secondary', 'sm')} href={`/learning-export?moduleId=${m.id}`}><Download className="size-4" aria-hidden />Export to Excel</a> : undefined} />
      <div className="flex flex-wrap gap-1.5 px-5 pb-3">
        {[['', 'All'], ['not_started', 'Not started'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['overdue', 'Overdue']].map(([v, l]) => (
          <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v!)} className={cn('rounded-full border px-2.5 py-1 text-xs', filter === v ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted')}>{l}</button>
        ))}
      </div>
      {notice && <div className="px-5 pb-3"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {rows.length ? (
        <Table aria-label="Learners">
          <THead><TR><TH>Employee</TH><TH>HR Workspace</TH><TH>Status</TH><TH className="w-40">Progress</TH><TH className="text-right">Score</TH><TH>Deadline</TH><TH /></TR></THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} data-testid="learner-row">
                <TD><Link href={`/learning/manage/learners/${r.employeeId}`} className="font-medium hover:underline">{r.employeeName}<PersonTags employeeId={r.employeeId} name={r.employeeName} className="ml-1.5" /></Link><span className="block text-xs text-fg-muted">{r.employeeCode}{r.department ? ` · ${r.department}` : ''}</span></TD>
                <TD className="text-fg-muted">{r.hrWorkspace ?? 'Central group'}</TD>
                <TD><LearnerStatusBadge status={r.status} />{r.version !== m.version && <span className="block text-xs text-fg-subtle">Version {r.version}</span>}</TD>
                <TD><ProgressBar value={r.progressPercent} label={`${r.employeeName} progress`} /></TD>
                <TD className="text-right tabular-nums">{scoreLabel(r.scorePercent) || '—'}</TD>
                <TD className="text-xs">{r.status === 'completed' ? <span className="text-fg-muted">Completed {dateLabel(r.completedOn)}</span> : <DueLabel dueOn={r.dueOn} due={r.due} />}</TD>
                <TD className="whitespace-nowrap text-right">
                  <Link href={`/learning/manage/enrolments/${r.id}`} className={buttonClass('ghost', 'sm')}>Details</Link>
                  {canAssign && r.status !== 'completed' && <Button size="sm" variant="ghost" onClick={() => { setRemove(r); setReason(''); }}>Remove</Button>}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      ) : <p className="px-5 pb-5 text-[0.8125rem] text-fg-muted">Nobody here.</p>}
      <Dialog open={!!remove} onClose={() => setRemove(null)} title={`Remove ${remove?.employeeName ?? ''} from this module?`} description="Their progress stays on record. They no longer see it as something to do."
        footer={<><Button variant="secondary" onClick={() => setRemove(null)}>Cancel</Button><Button variant="danger" loading={pending} disabled={reason.trim().length < 3} onClick={() => remove && run(() => cancelEnrolmentAction(remove.id, reason.trim(), m.id), () => setRemove(null))}>Remove</Button></>}>
        <Field label="Reason">{(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </Dialog>
    </Card>
  );
}
