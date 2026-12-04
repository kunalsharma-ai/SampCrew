'use client';
import { describeOffDays, WEEKDAY_NAMES, type PersonWeeklyOffView } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, Input, cn } from '@crew/ui';
import { CalendarOff, Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { savePersonWeeklyOffAction } from '@/app/(app)/attendance/actions';

/** Monday first, as the calendars show weeks. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const SOURCE: Record<PersonWeeklyOffView['defaultSource'], string> = { company: 'the company weekly off', hr_workspace: 'their HR Workspace\'s weekly off', holiday_calendar: 'the holiday calendar' };
const dateText = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * One person's weekly off (issue #145): the default they follow (company or HR Workspace, set on the Holiday calendar)
 * and their own exception. The Super Workspace and their HR Workspace change it here; employees only see theirs.
 */
export function PersonWeeklyOffCard({ view, self = false }: { view: PersonWeeklyOffView; self?: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <Card data-testid="person-weekly-off">
      <CardHeader
        title={self ? 'Your weekly off' : 'Weekly off'}
        description={view.own ? `Own weekly off since ${dateText(view.own.effectiveFrom)}${view.own.setBy ? `, set by ${view.own.setBy}` : ''}. Without it: ${view.defaultDescription}.` : `Follows ${SOURCE[view.defaultSource]}.`}
        action={view.canEdit ? <Button size="sm" variant="secondary" onClick={() => setEditing(true)} data-testid="edit-person-weekly-off"><Pencil className="size-3.5" /> Change weekly off</Button> : <Badge tone={view.own ? 'info' : 'neutral'}>{view.own ? 'Own weekly off' : 'Default'}</Badge>}
      />
      <CardBody>
        <p className="text-lg font-bold text-fg" data-testid="person-weekly-off-days">{view.description}</p>
        <div className="mt-3 grid grid-cols-7 gap-1.5">
          {ORDER.map((wd) => {
            const off = view.offDays.includes(wd);
            return (
              <div key={wd} className={cn('rounded-xl border px-1 py-2 text-center', off ? 'border-transparent bg-[#64748b] text-white' : 'border-border bg-bg-subtle text-fg-muted')} title={`${WEEKDAY_NAMES[wd]}: ${off ? 'weekly off' : 'working day'}`}>
                <p className="text-xs font-semibold">{WEEKDAY_NAMES[wd]!.slice(0, 3)}</p>
                <p className="mt-0.5 text-[0.65rem]">{off ? 'Off' : 'Work'}</p>
              </div>
            );
          })}
        </div>
        {view.upcoming.map((u) => <p key={u.effectiveFrom} className="mt-2 text-[0.8125rem] font-medium text-accent">From {dateText(u.effectiveFrom)}: {u.description}</p>)}
        {!view.canEdit && self && <p className="mt-3 text-xs text-fg-subtle" data-testid="person-weekly-off-readonly">{view.blockedReason}</p>}
        {editing && <PersonEditor view={view} onClose={() => setEditing(false)} />}
      </CardBody>
    </Card>
  );
}

function PersonEditor({ view, onClose }: { view: PersonWeeklyOffView; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [off, setOff] = useState<number[]>(view.offDays);
  const [follow, setFollow] = useState(!view.own);
  const [from, setFrom] = useState(view.today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toggle = (wd: number) => setOff(off.includes(wd) ? off.filter((d) => d !== wd) : [...off, wd].sort((a, b) => a - b));
  const save = () => start(async () => {
    setError(null);
    if (!follow && off.length === 7) { setError('At least one day of the week must be a working day.'); return; }
    const r = await savePersonWeeklyOffAction(view.employeeId, { offDays: follow ? null : off, effectiveFrom: from, ...(note.trim() ? { note: note.trim() } : {}) });
    if (!r.ok) { setError(r.message); return; }
    onClose();
    router.refresh();
  });
  return (
    <div className="mt-4 grid gap-4 rounded-2xl border border-accent p-4" data-testid="person-weekly-off-editor">
      {error && <Alert tone="danger">{error}</Alert>}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={follow} onChange={(e) => { setFollow(e.target.checked); if (e.target.checked) setOff(view.defaultOffDays); }} data-testid="person-weekly-off-follow" />
        Follow the default weekly off ({view.defaultDescription})
      </label>
      {!follow && (
        <div className="grid gap-2" role="group" aria-label="Off days">
          <div className="grid grid-cols-7 gap-1.5">
            {ORDER.map((wd) => {
              const on = off.includes(wd);
              return (
                <button key={wd} type="button" aria-pressed={on} onClick={() => toggle(wd)} data-testid={`person-weekly-off-day-${wd}`}
                  className={cn('rounded-xl border-2 px-1 py-2 text-center text-xs font-semibold transition', on ? 'border-[#64748b] bg-[#64748b] text-white' : 'border-border bg-surface text-fg hover:border-accent')}>
                  {WEEKDAY_NAMES[wd]!.slice(0, 3)}<span className="block text-[0.65rem] font-normal">{on ? 'Off' : 'Working'}</span>
                </button>
              );
            })}
          </div>
          <p className="flex items-center gap-2 text-sm font-semibold text-fg" data-testid="person-weekly-off-preview"><CalendarOff className="size-4 text-fg-muted" /> {describeOffDays(off)}</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts on" hint={`Days before keep their weekly off. Earliest ${dateText(view.earliestStart)}.`}>{(f) => <Input {...f} type="date" min={view.earliestStart} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="person-weekly-off-from" />}</Field>
        <Field label="Note (optional)">{(f) => <Input {...f} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="For example: works weekends at the store" />}</Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} loading={pending} data-testid="person-weekly-off-save">Save weekly off</Button>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
