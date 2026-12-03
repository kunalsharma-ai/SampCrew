import { SCHEDULE_DAY_TYPE_INFO, type ScheduleCalendarDay } from '@crew/contracts';
import { Card, CardHeader, cn } from '@crew/ui';

/**
 * A person's month as a calendar (issue #93): holidays, weekly offs, work from home and special working days each in
 * their own colour with a label, and, for past days, the attendance status. HR and the employee see the same days,
 * because both come from the same schedule entries and calendars (GET /attendance/schedules/calendar).
 */
const KIND_STYLE: Record<'holiday' | 'weekly_off' | 'wfh' | 'special', { color: string; label: string }> = {
  holiday: { color: SCHEDULE_DAY_TYPE_INFO.holiday.color, label: 'Holiday' },
  weekly_off: { color: SCHEDULE_DAY_TYPE_INFO.weekly_off.color, label: 'Weekly off' },
  wfh: { color: SCHEDULE_DAY_TYPE_INFO.wfh.color, label: 'Work from home' },
  special: { color: SCHEDULE_DAY_TYPE_INFO.working.color, label: 'Special working day' },
};

const STATUS_LABEL: Record<string, string> = {
  present: 'Present', half_day: 'Half day', absent: 'Absent', missing_punch: 'Missing punch', on_leave: 'On leave', half_day_leave: 'Half-day leave',
  in_progress: 'In progress', not_in_yet: 'Not in yet', holiday: '', weekly_off: '', not_joined: '',
};
const STATUS_TONE: Record<string, string> = {
  present: 'text-success', half_day: 'text-warning', absent: 'text-danger', missing_punch: 'text-warning', on_leave: 'text-info', half_day_leave: 'text-info', in_progress: 'text-accent', not_in_yet: 'text-fg-subtle',
};

const styleOf = (d: ScheduleCalendarDay) => (d.kind === 'working' ? (d.special ? KIND_STYLE.special : null) : KIND_STYLE[d.kind]);

export function ScheduleCalendar({ days, statuses, today, title, description, testId = 'schedule-calendar' }: {
  days: ScheduleCalendarDay[];
  /** Attendance status of past days, by date. */
  statuses?: Record<string, string>;
  today: string;
  title: string;
  description?: string;
  testId?: string;
}) {
  if (!days.length) return null;
  const first = new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay();
  // Weeks start on Monday.
  const lead = (first + 6) % 7;
  const cells: (ScheduleCalendarDay | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  while (cells.length % 7) cells.push(null);
  const used = new Set(days.map((d) => (d.kind === 'working' ? (d.special ? 'special' : null) : d.kind)).filter(Boolean) as (keyof typeof KIND_STYLE)[]);
  return (
    <Card data-testid={testId}>
      <CardHeader title={title} description={description} />
      <div className="px-5 pb-5">
        <div className="mb-3 flex flex-wrap gap-3 text-xs text-fg-muted" aria-label="Colour key">
          {(Object.keys(KIND_STYLE) as (keyof typeof KIND_STYLE)[]).map((k) => (
            <span key={k} className={cn('inline-flex items-center gap-1.5', used.has(k) && 'font-medium text-fg')}>
              <span className="size-2.5 rounded-sm" style={{ background: KIND_STYLE[k].color }} aria-hidden />{KIND_STYLE[k].label}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] font-medium uppercase tracking-wide text-fg-subtle">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} aria-hidden />;
            const s = styleOf(d);
            const status = statuses?.[d.date];
            const statusText = status ? STATUS_LABEL[status] ?? '' : '';
            const name = s ? (d.label ? `${s.label}: ${d.label}` : s.label) : 'Working day';
            return (
              <div
                key={d.date}
                data-date={d.date}
                data-kind={d.special ? 'special' : d.kind}
                title={name}
                className={cn('flex min-h-16 flex-col rounded-lg border p-1.5 text-left text-[0.6875rem] leading-tight', d.date === today ? 'border-accent ring-1 ring-accent' : 'border-border')}
                style={s ? { background: `color-mix(in srgb, ${s.color} 14%, transparent)`, borderColor: `color-mix(in srgb, ${s.color} 45%, transparent)` } : undefined}
              >
                <span className="text-xs font-semibold text-fg tabular">{Number(d.date.slice(8))}</span>
                {s && <span className="mt-0.5 inline-flex items-center gap-1 font-medium text-fg"><span className="size-1.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />{s.label}</span>}
                {d.label && s && <span className="line-clamp-2 text-fg-muted">{d.label}</span>}
                {statusText && <span className={cn('mt-auto font-medium', STATUS_TONE[status!] ?? 'text-fg-muted')}>{statusText}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
