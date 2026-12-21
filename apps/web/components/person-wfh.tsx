'use client';
import { WEEKDAY_NAMES, WFH_ATTENDANCE_LABEL, wfhWeekdayNames, type PersonWfhView, type WfhAttendanceRule } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, cn } from '@crew/ui';
import { CalendarPlus, House, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { addWfhRangeAction, endWfhAction, setWfhWeeklyAction } from '@/app/(app)/attendance/actions';

/** Monday first, as the calendars show weeks. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const dateText = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const KEPT_OFF: Record<'holiday' | 'weekly_off' | 'leave', string> = { holiday: 'Holiday', weekly_off: 'Weekly off', leave: 'On leave' };
const WFH = 'bg-[#0d9488] text-white border-transparent';

/**
 * One person's work from home (issue #191), next to their weekly off on the profile: the weekdays they work from home
 * every week, date ranges, and the next two weeks. The Super Workspace and HR Workspaces it allows change it here;
 * everyone else (and the employee themselves) only sees it. Holidays, weekly offs and approved leave stay as they are
 * on a work from home day.
 */
export function PersonWfhCard({ view, self = false }: { view: PersonWfhView; self?: boolean }) {
  const [editing, setEditing] = useState<'weekly' | 'range' | null>(null);
  const live = view.entries.filter((x) => x.state !== 'ended');
  const ended = view.entries.filter((x) => x.state === 'ended');
  return (
    <Card data-testid="person-wfh">
      <CardHeader
        title={self ? 'Your work from home' : 'Work from home'}
        description={view.weekdays.length
          ? `Every ${wfhWeekdayNames(view.weekdays)}${view.weeklySince ? ` since ${dateText(view.weeklySince.from)}${view.weeklySince.setBy ? `, set by ${view.weeklySince.setBy}` : ''}` : ''}.`
          : live.length ? 'Work from home on the dates below.' : 'Works from the office. Holidays, weekly offs and leave always come first.'}
        action={view.canEdit
          ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing('weekly')} data-testid="wfh-edit-weekly"><Pencil className="size-3.5" /> Weekdays</Button>
              <Button size="sm" variant="secondary" onClick={() => setEditing('range')} data-testid="wfh-add-range"><CalendarPlus className="size-3.5" /> Add dates</Button>
            </div>
          )
          : <Badge tone={live.length ? 'success' : 'neutral'}>{live.length ? 'Work from home' : 'Office'}</Badge>}
      />
      <CardBody>
        <div className="grid grid-cols-7 gap-1.5" data-testid="wfh-weekdays">
          {ORDER.map((wd) => {
            const on = view.weekdays.includes(wd);
            return (
              <div key={wd} className={cn('rounded-xl border px-1 py-2 text-center', on ? WFH : 'border-border bg-bg-subtle text-fg-muted')} title={`${WEEKDAY_NAMES[wd]}: ${on ? 'work from home every week' : 'office'}`}>
                <p className="text-xs font-semibold">{WEEKDAY_NAMES[wd]!.slice(0, 3)}</p>
                <p className="mt-0.5 text-[0.65rem]">{on ? 'WFH' : 'Office'}</p>
              </div>
            );
          })}
        </div>

        <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Next two weeks</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="wfh-next">
          {view.next.map((d) => (
            <span key={d.date} data-wfh={d.wfh ? 'yes' : 'no'} title={d.keptOff ? `${KEPT_OFF[d.keptOff]}: stays off although in a work from home entry` : d.wfh ? 'Work from home' : 'Office or day off'}
              className={cn('rounded-lg border px-2 py-1 text-[0.7rem] font-medium', d.wfh ? WFH : d.keptOff ? 'border-dashed border-border text-fg-subtle' : 'border-border text-fg-muted')}>
              {shortDay(d.date)}{d.wfh ? ' · WFH' : d.keptOff ? ` · ${KEPT_OFF[d.keptOff]}` : ''}
            </span>
          ))}
        </div>

        {live.length > 0 && (
          <ul className="mt-4 grid gap-2" data-testid="wfh-entries">
            {live.map((x) => <EntryRow key={x.id} employeeId={view.employeeId} entry={x} canEdit={view.canEdit} />)}
          </ul>
        )}
        {ended.length > 0 && (
          <details className="mt-3 text-[0.8125rem] text-fg-muted">
            <summary className="cursor-pointer">Earlier work from home ({ended.length})</summary>
            <ul className="mt-2 grid gap-1">{ended.map((x) => <li key={x.id}>{x.when}: {x.reason}{x.setBy ? ` (set by ${x.setBy})` : ''}</li>)}</ul>
          </details>
        )}
        {!view.canEdit && <p className="mt-3 text-xs text-fg-subtle" data-testid="wfh-readonly">{view.blockedReason}</p>}
        {editing === 'weekly' && <WeeklyEditor view={view} onClose={() => setEditing(null)} />}
        {editing === 'range' && <RangeEditor view={view} onClose={() => setEditing(null)} />}
      </CardBody>
    </Card>
  );
}

function EntryRow({ employeeId, entry, canEdit }: { employeeId: string; entry: PersonWfhView['entries'][number]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const end = () => start(async () => {
    setError(null);
    const r = await endWfhAction(employeeId, entry.id);
    if (!r.ok) { setError(r.message ?? 'Could not end it.'); return; }
    router.refresh();
  });
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2" data-testid={`wfh-entry-${entry.kind}`}>
      <House className="size-4 text-[#0d9488]" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-fg">{entry.when}</p>
        <p className="text-xs text-fg-muted">{entry.reason}{entry.setBy ? ` · set by ${entry.setBy} on ${dateText(entry.setAt.slice(0, 10))}` : ''}{entry.wfhAttendance === 'auto_present' ? ' · counted present without check-in' : ''}</p>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
      <Badge tone={entry.state === 'upcoming' ? 'info' : 'success'}>{entry.state === 'upcoming' ? 'Upcoming' : 'Now'}</Badge>
      {canEdit && <Button size="sm" variant="ghost" loading={pending} onClick={end} data-testid="wfh-end">{entry.state === 'upcoming' ? 'Remove' : 'End from today'}</Button>}
    </li>
  );
}

function AttendanceRule({ value, onChange }: { value: WfhAttendanceRule; onChange: (v: WfhAttendanceRule) => void }) {
  return (
    <Field label="Attendance on these days">
      {(f) => (
        <Select {...f} value={value} onChange={(e) => onChange(e.target.value as WfhAttendanceRule)} data-testid="wfh-attendance">
          {(Object.keys(WFH_ATTENDANCE_LABEL) as WfhAttendanceRule[]).map((k) => <option key={k} value={k}>{WFH_ATTENDANCE_LABEL[k]}</option>)}
        </Select>
      )}
    </Field>
  );
}

function WeeklyEditor({ view, onClose }: { view: PersonWfhView; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [days, setDays] = useState<number[]>(view.weekdays);
  const [from, setFrom] = useState(view.today < view.joined ? view.joined : view.today);
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState<WfhAttendanceRule>('check_in');
  const [error, setError] = useState<string | null>(null);
  const toggle = (wd: number) => setDays(days.includes(wd) ? days.filter((d) => d !== wd) : [...days, wd].sort());
  const save = () => start(async () => {
    setError(null);
    const r = await setWfhWeeklyAction(view.employeeId, { weekdays: days, effectiveFrom: from, wfhAttendance: rule, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    if (!r.ok) { setError(r.message ?? 'Could not save.'); return; }
    onClose();
    router.refresh();
  });
  const min = view.earliestStart > view.joined ? view.earliestStart : view.joined;
  return (
    <div className="mt-4 grid gap-4 rounded-2xl border border-accent p-4" data-testid="wfh-weekly-editor">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-2" role="group" aria-label="Work from home weekdays">
        <div className="grid grid-cols-7 gap-1.5">
          {ORDER.map((wd) => {
            const on = days.includes(wd);
            return (
              <button key={wd} type="button" aria-pressed={on} onClick={() => toggle(wd)} data-testid={`wfh-day-${wd}`}
                className={cn('rounded-xl border-2 px-1 py-2 text-center text-xs font-semibold transition', on ? 'border-[#0d9488] bg-[#0d9488] text-white' : 'border-border bg-surface text-fg hover:border-accent')}>
                {WEEKDAY_NAMES[wd]!.slice(0, 3)}<span className="block text-[0.65rem] font-normal">{on ? 'WFH' : 'Office'}</span>
              </button>
            );
          })}
        </div>
        <p className="text-sm font-semibold text-fg">{days.length ? `Every ${wfhWeekdayNames(days)}` : 'No weekly work from home (ends it from the start date)'}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts on" hint={`Days before stay as they were. Earliest ${dateText(min)}.`}>{(f) => <Input {...f} type="date" min={min} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="wfh-from" />}</Field>
        <Field label="Reason (optional)">{(f) => <Input {...f} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="For example: hybrid team" />}</Field>
        <AttendanceRule value={rule} onChange={setRule} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} loading={pending} data-testid="wfh-weekly-save">Save weekdays</Button>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

function RangeEditor({ view, onClose }: { view: PersonWfhView; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const first = view.today < view.joined ? view.joined : view.today;
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(first);
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState<WfhAttendanceRule>('check_in');
  const [error, setError] = useState<string | null>(null);
  const save = () => start(async () => {
    setError(null);
    if (to < from) { setError('The last day is before the first.'); return; }
    if (reason.trim().length < 3) { setError('Give a reason of at least 3 characters.'); return; }
    const r = await addWfhRangeAction(view.employeeId, { startDate: from, endDate: to, reason: reason.trim(), wfhAttendance: rule });
    if (!r.ok) { setError(r.message ?? 'Could not save.'); return; }
    onClose();
    router.refresh();
  });
  const min = view.earliestStart > view.joined ? view.earliestStart : view.joined;
  return (
    <div className="mt-4 grid gap-4 rounded-2xl border border-accent p-4" data-testid="wfh-range-editor">
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From">{(f) => <Input {...f} type="date" min={min} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} data-testid="wfh-range-from" />}</Field>
        <Field label="To">{(f) => <Input {...f} type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} data-testid="wfh-range-to" />}</Field>
        <Field label="Reason" required>{(f) => <Input {...f} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="For example: moving house" data-testid="wfh-range-reason" />}</Field>
        <AttendanceRule value={rule} onChange={setRule} />
      </div>
      <p className="text-xs text-fg-muted">Holidays, weekly offs and approved leave in these dates stay as they are.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} loading={pending} data-testid="wfh-range-save">Add dates</Button>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
