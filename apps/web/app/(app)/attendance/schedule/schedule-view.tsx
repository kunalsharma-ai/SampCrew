'use client';
import {
  HOLIDAY_KIND_LABEL, SCHEDULE_DAY_TYPES, SCHEDULE_DAY_TYPE_INFO, WEEKDAY_NAMES, WFH_ATTENDANCE_LABEL,
  type HolidayKind, type ScheduleDayType, type WfhAttendanceRule, type WorkScheduleInput, type WorkScheduleView,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, DatePicker, Dialog, EmptyState, Field, Input, Select, Table, TBody, TD, TH, THead, TR, Textarea, cn } from '@crew/ui';
import { CalendarDays, Plus, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { removeScheduleAction, saveScheduleAction, schedulePeopleAction } from './actions';

type Person = { id: string; name: string; code: string };

const fmt = (d: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

/** "Every Friday from 1 Dec 2026", "25 Dec 2026" or "24 Dec 2026 to 2 Jan 2027". */
export function scheduleWhenText(e: Pick<WorkScheduleView, 'pattern' | 'startDate' | 'endDate' | 'weekdays'>) {
  if (e.pattern === 'weekly') {
    const days = [...e.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((w) => WEEKDAY_NAMES[w]).join(', ');
    return `Every ${days} from ${fmt(e.startDate)}${e.endDate ? ` until ${fmt(e.endDate)}` : ''}`;
  }
  return !e.endDate || e.endDate === e.startDate ? fmt(e.startDate) : `${fmt(e.startDate)} to ${fmt(e.endDate)}`;
}

function TypeBadge({ type }: { type: ScheduleDayType }) {
  const i = SCHEDULE_DAY_TYPE_INFO[type];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={{ color: i.color, background: `color-mix(in srgb, ${i.color} 12%, transparent)` }}>
      <span className="size-2 rounded-full" style={{ background: i.color }} aria-hidden />{type === 'working' ? 'Special working day' : i.label}
    </span>
  );
}

/**
 * The list of schedule entries with a type filter, the add/change dialog and the person picker that opens a
 * person's month below the list (issue #93).
 */
export function ScheduleView({ entries, filter, month, previewEmployeeId, companyWide }: {
  entries: WorkScheduleView[];
  filter: string;
  month: string;
  previewEmployeeId: string | null;
  companyWide: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<WorkScheduleView | 'new' | null>(null);
  const shown = filter === 'all' ? entries : entries.filter((e) => e.dayType === filter);
  const go = (p: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const all = { type: filter === 'all' ? null : filter, employeeId: previewEmployeeId, month, ...p };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
    router.push(`/attendance/schedule?${q.toString()}`);
  };
  return (
    <div className="grid gap-6" data-testid="schedule-view">
      {!companyWide && <Alert tone="info">Your entries cover the people of your HR Workspace. Entries the Super Workspace made for the whole company are shown too, and only it can change them.</Alert>}
      <Card>
        <CardHeader
          title="Schedule entries"
          description="Each entry marks days as a holiday, a weekly off, work from home or a special working day. When entries overlap, one for named people beats one for everyone, dates beat a weekly pattern, and the newer beats the older."
          action={<Button size="sm" onClick={() => setEditing('new')} data-testid="add-schedule"><Plus className="size-4" /> Add entry</Button>}
        />
        <div className="flex flex-wrap gap-2 px-5 pb-4" role="tablist" aria-label="Filter by type">
          {(['all', ...SCHEDULE_DAY_TYPES] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={filter === t}
              onClick={() => go({ type: t === 'all' ? null : t })}
              className={cn('rounded-full border px-3 py-1 text-xs font-medium', filter === t ? 'border-accent bg-accent/10 text-accent' : 'border-border text-fg-muted hover:text-fg')}
              data-testid={`schedule-filter-${t}`}
            >
              {t === 'all' ? `All (${entries.length})` : `${t === 'working' ? 'Special working days' : SCHEDULE_DAY_TYPE_INFO[t].label} (${entries.filter((e) => e.dayType === t).length})`}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <EmptyState icon={<CalendarDays className="size-5" />} title="No entries yet" description="Add a holiday, a weekly off, work from home days or a special working day. Without entries the holiday calendar and weekly offs of each person's location apply." />
        ) : (
          <Table>
            <THead><TR><TH>Type</TH><TH>When</TH><TH>Reason</TH><TH>Who</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
            <TBody>
              {shown.map((e) => (
                <TR key={e.id} data-testid={`schedule-${e.id}`} data-type={e.dayType}>
                  <TD>
                    <TypeBadge type={e.dayType} />
                    {e.holidayKind && <div className="mt-1 text-xs text-fg-subtle">{HOLIDAY_KIND_LABEL[e.holidayKind]}</div>}
                    {e.wfhAttendance && <div className="mt-1 text-xs text-fg-subtle">{WFH_ATTENDANCE_LABEL[e.wfhAttendance]}</div>}
                  </TD>
                  <TD className="text-sm">{scheduleWhenText(e)}</TD>
                  <TD className="max-w-xs text-sm">{e.reason}</TD>
                  <TD className="text-sm">
                    {e.appliesTo === 'all'
                      ? (e.hrWorkspaces ? `Everyone in ${e.hrWorkspaces.map((h) => h.name).join(', ')}` : 'Everyone')
                      : e.employees.length === 1 ? e.employees[0]!.name : `${e.employees.length} people`}
                    {e.appliesTo === 'selected' && e.employees.length > 1 && <div className="text-xs text-fg-subtle">{e.employees.slice(0, 3).map((p) => p.name).join(', ')}{e.employees.length > 3 ? '…' : ''}</div>}
                    {e.createdBy && <div className="text-xs text-fg-subtle">By {e.updatedBy ?? e.createdBy}</div>}
                  </TD>
                  <TD className="whitespace-nowrap text-right">
                    {e.canManage ? <Button size="sm" variant="ghost" onClick={() => setEditing(e)} data-testid="edit-schedule">Change</Button> : <Badge tone="neutral">Super Workspace</Badge>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <PreviewPicker month={month} employeeId={previewEmployeeId} onPick={(id, m) => go({ employeeId: id, month: m })} />
      {editing && <ScheduleDialog entry={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Finds people the viewer looks after, as you type. */
function usePeople(q: string) {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = await schedulePeopleAction(q.trim());
      if (live && r.ok) setPeople(r.data ?? []);
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return people;
}

function PreviewPicker({ month, employeeId, onPick }: { month: string; employeeId: string | null; onPick: (id: string | null, month: string) => void }) {
  const [q, setQ] = useState('');
  const people = usePeople(q);
  const [m, setM] = useState(month);
  return (
    <Card>
      <CardHeader title="See a person's month" description="Pick someone to see their calendar with every entry applied, as they see it on their own Attendance page." />
      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-[1fr_12rem]">
        <Field label="Person">{(f) => (
          <div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input {...f} className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or code" data-testid="preview-search" />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {people.slice(0, 8).map((p) => (
                <button key={p.id} type="button" onClick={() => onPick(p.id, m)} data-testid="preview-person"
                  className={cn('rounded-full border px-2.5 py-1 text-xs', employeeId === p.id ? 'border-accent bg-accent/10 text-accent' : 'border-border text-fg-muted hover:text-fg')}>
                  {p.name} <span className="text-fg-subtle">{p.code}</span>
                </button>
              ))}
            </div>
          </div>
        )}</Field>
        <Field label="Month">{(f) => <Input {...f} type="month" value={m} onChange={(e) => { setM(e.target.value); if (employeeId && e.target.value) onPick(employeeId, e.target.value); }} data-testid="preview-month" />}</Field>
      </div>
    </Card>
  );
}

function ScheduleDialog({ entry, onClose }: { entry: WorkScheduleView | null; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [f, setF] = useState({
    dayType: (entry?.dayType ?? 'holiday') as ScheduleDayType,
    pattern: entry?.pattern ?? 'dates',
    startDate: entry?.startDate ?? '',
    endDate: entry?.endDate ?? '',
    weekdays: entry?.weekdays ?? [],
    reason: entry?.reason ?? '',
    holidayKind: (entry?.holidayKind ?? 'company') as HolidayKind,
    wfhAttendance: (entry?.wfhAttendance ?? 'check_in') as WfhAttendanceRule,
    appliesTo: entry?.appliesTo ?? 'all',
  });
  const [chosen, setChosen] = useState<Person[]>(entry?.employees ?? []);
  const [q, setQ] = useState('');
  const people = usePeople(q);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = () => start(async () => {
    setError(null); setFieldErrors({});
    const body: WorkScheduleInput = {
      dayType: f.dayType,
      pattern: f.pattern,
      startDate: f.startDate,
      endDate: f.endDate || null,
      weekdays: f.pattern === 'weekly' ? f.weekdays : [],
      reason: f.reason,
      holidayKind: f.dayType === 'holiday' ? f.holidayKind : null,
      wfhAttendance: f.dayType === 'wfh' ? f.wfhAttendance : null,
      appliesTo: f.appliesTo,
      employeeIds: f.appliesTo === 'selected' ? chosen.map((p) => p.id) : [],
    };
    if (!body.startDate) { setFieldErrors({ startDate: 'Choose the first date' }); return; }
    const r = await saveScheduleAction(entry?.id ?? null, body);
    if (r.ok) { onClose(); router.refresh(); return; }
    setError(r.message ?? 'Could not save');
    if (r.fieldErrors) setFieldErrors(r.fieldErrors);
  });
  const remove = () => start(async () => {
    const r = await removeScheduleAction(entry!.id);
    if (r.ok) { onClose(); router.refresh(); } else setError(r.message ?? 'Could not remove');
  });

  return (
    <Dialog open onClose={onClose} size="lg" title={entry ? 'Change schedule entry' : 'Add a schedule entry'}
      description={SCHEDULE_DAY_TYPE_INFO[f.dayType].description}
      footer={<>
        {entry && <Button variant="ghost" onClick={remove} loading={pending} className="mr-auto text-danger" data-delete-area="attendance" data-delete={`the ${SCHEDULE_DAY_TYPE_INFO[entry.dayType].label.toLowerCase()} entry "${entry.reason}"`} data-testid="remove-schedule">Remove</Button>}
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={pending} data-testid="save-schedule">Save</Button>
      </>}>
      <div className="grid gap-4" data-testid="schedule-dialog">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Mark the days as">{() => (
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
            {SCHEDULE_DAY_TYPES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={f.dayType === t} onClick={() => set('dayType', t)} data-testid={`type-${t}`}
                className={cn('rounded-lg border px-3 py-2 text-left text-sm', f.dayType === t ? 'border-accent ring-1 ring-accent' : 'border-border hover:bg-bg-subtle')}>
                <TypeBadge type={t} />
              </button>
            ))}
          </div>
        )}</Field>
        {f.dayType === 'holiday' && (
          <Field label="Holiday kind">{(p) => <Select {...p} value={f.holidayKind} onChange={(e) => set('holidayKind', e.target.value as HolidayKind)} data-testid="holiday-kind">{Object.entries(HOLIDAY_KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        )}
        {f.dayType === 'wfh' && (
          <Field label="Attendance on these days">{(p) => <Select {...p} value={f.wfhAttendance} onChange={(e) => set('wfhAttendance', e.target.value as WfhAttendanceRule)} data-testid="wfh-attendance">{Object.entries(WFH_ATTENDANCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        )}
        <Field label="Repeat">{(p) => (
          <Select {...p} value={f.pattern} onChange={(e) => set('pattern', e.target.value as 'dates')} data-testid="schedule-pattern">
            <option value="dates">On dates (one day or a range)</option>
            <option value="weekly">Every week on chosen weekdays</option>
          </Select>
        )}</Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={f.pattern === 'weekly' ? 'From' : 'First date'} required error={fieldErrors.startDate}>{(p) => <DatePicker {...p} value={f.startDate} onChange={(v) => setF((x) => ({ ...x, startDate: v, endDate: x.pattern === 'dates' && (!x.endDate || x.endDate < v) ? v : x.endDate }))} data-testid="schedule-start" />}</Field>
          <Field label={f.pattern === 'weekly' ? 'Until (optional)' : 'Last date'} required={f.pattern === 'dates'} error={fieldErrors.endDate} hint={f.pattern === 'dates' ? 'The same as the first for one day' : 'Leave empty to keep it until you change it'}>{(p) => <DatePicker {...p} value={f.endDate} min={f.startDate || undefined} onChange={(v) => set('endDate', v)} data-testid="schedule-end" />}</Field>
        </div>
        {f.pattern === 'weekly' && (
          <Field label="Weekdays" error={fieldErrors.weekdays}>{() => (
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((w) => {
                const on = f.weekdays.includes(w);
                return (
                  <button key={w} type="button" aria-pressed={on} onClick={() => set('weekdays', on ? f.weekdays.filter((x) => x !== w) : [...f.weekdays, w])} data-testid={`weekday-${w}`}
                    className={cn('rounded-md border px-2.5 py-1 text-xs font-medium', on ? 'border-accent bg-accent/10 text-accent' : 'border-border text-fg-muted')}>
                    {WEEKDAY_NAMES[w]!.slice(0, 3)}
                  </button>
                );
              })}
            </div>
          )}</Field>
        )}
        <Field label="Reason" required error={fieldErrors.reason} hint="Shown on everyone's calendar, such as Diwali or Office shifting">{(p) => <Textarea {...p} rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} maxLength={300} data-testid="schedule-reason" />}</Field>
        <Field label="Applies to" error={fieldErrors.employeeIds}>{() => (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-4">
              <Checkbox type="radio" name="appliesTo" checked={f.appliesTo === 'all'} onChange={() => set('appliesTo', 'all')} label="Everyone I look after" data-testid="applies-all" />
              <Checkbox type="radio" name="appliesTo" checked={f.appliesTo === 'selected'} onChange={() => set('appliesTo', 'selected')} label="Selected employees or one person" data-testid="applies-selected" />
            </div>
            {f.appliesTo === 'selected' && (
              <div className="grid gap-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap gap-1.5" data-testid="chosen-people">
                  {chosen.length === 0 && <span className="text-xs text-fg-subtle">Nobody chosen yet.</span>}
                  {chosen.map((p) => (
                    <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent">
                      {p.name}
                      <button type="button" onClick={() => setChosen(chosen.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name}`}><X className="size-3" /></button>
                    </span>
                  ))}
                </div>
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name or code" aria-label="Search people" data-testid="schedule-people-search" />
                <div className="flex flex-wrap gap-1.5">
                  {people.filter((p) => !chosen.some((c) => c.id === p.id)).slice(0, 10).map((p) => (
                    <button key={p.id} type="button" onClick={() => setChosen([...chosen, p])} data-testid="schedule-person"
                      className="rounded-full border border-border px-2.5 py-1 text-xs text-fg-muted hover:text-fg">
                      + {p.name} <span className="text-fg-subtle">{p.code}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}</Field>
      </div>
    </Dialog>
  );
}
