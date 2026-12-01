import { ATTENDANCE_TONE_INFO, type CalendarDayKind } from '@crew/contracts';
import { cn } from '@crew/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from '@/components/app-link';
import { hm } from '@/lib/time';

/** GET /attendance/calendar/team. */
export interface TeamCalendarMonth {
  month: string;
  today: string;
  people: number;
  weeklyOff: string;
  days: {
    date: string;
    off: { kind: CalendarDayKind; name: string; emoji: string } | null;
    event: { name: string; emoji: string } | null;
    people: number;
    present: number;
    onTime: number;
    late: number;
    earlyOut: number;
    absent: number;
    leave: number;
    missing: number;
    workedMinutes: number;
  }[];
}

const monthTitle = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
const C = { onTime: ATTENDANCE_TONE_INFO.on_time.color, late: ATTENDANCE_TONE_INFO.late.color, absent: ATTENDANCE_TONE_INFO.absent.color, leave: ATTENDANCE_TONE_INFO.leave.color, missing: ATTENDANCE_TONE_INFO.missing_punch.color };

/**
 * The month for everyone a Super or HR Workspace looks after (1 December 2026): each day in the colour of how it went
 * (green when nearly everyone was on time, orange with many late, red with many absent), the company's holidays,
 * festivals and weekly offs with their emoji, and a bar of on time, late, absent and leave. A day opens its team list.
 */
export function TeamAttendanceCalendar({ data, monthLink, title = 'Team attendance calendar', testId = 'team-attendance-calendar' }: { data: TeamCalendarMonth; monthLink?: string; title?: string; testId?: string }) {
  const first = new Date(`${data.month}-01T00:00:00Z`).getUTCDay();
  const lead = (first + 6) % 7;
  const cells = [...Array.from({ length: lead }, () => null), ...data.days] as (TeamCalendarMonth['days'][number] | null)[];
  while (cells.length % 7) cells.push(null);
  const past = data.days.filter((d) => d.date <= data.today && !d.off);
  const sum = (k: 'present' | 'late' | 'absent' | 'leave' | 'onTime') => past.reduce((t, d) => t + d[k], 0);
  const expected = past.reduce((t, d) => t + Math.max(0, d.people - d.leave), 0);
  const rate = expected ? Math.round((sum('present') / expected) * 100) : null;
  return (
    <section className="ac-card wm-rise" data-testid={testId} aria-labelledby={`${testId}-title`}>
      <header className="ac-head">
        <div className="min-w-0">
          <p className="ac-eyebrow">{data.people} {data.people === 1 ? 'person' : 'people'} · Weekly off: {data.weeklyOff}</p>
          <h2 id={`${testId}-title`} className="ac-title">{title}</h2>
          <p className="ac-desc">Each day coloured by how it went for your people. Holidays, festivals and weekly offs show with their emoji. Open a day to see everyone.</p>
        </div>
        {monthLink && (
          <nav className="ac-nav" aria-label="Month">
            <Link aria-label="Previous month" href={monthLink.replace('{month}', shiftMonth(data.month, -1))}><ChevronLeft className="size-4" /></Link>
            <span className="ac-nav-month">{monthTitle(data.month)}</span>
            <Link aria-label="Next month" href={monthLink.replace('{month}', shiftMonth(data.month, 1))}><ChevronRight className="size-4" /></Link>
          </nav>
        )}
      </header>
      <div className="ac-stats">
        <div className="ac-stat ac-stat-hero">
          <div className="ac-ring" style={{ ['--p' as string]: rate ?? 0 }} aria-hidden><span>{rate === null ? '–' : `${rate}%`}</span></div>
          <div><p className="ac-stat-label">Attendance</p><p className="ac-stat-value">{rate === null ? '–' : `${rate}%`}</p><p className="ac-stat-hint">present of expected, this month</p></div>
        </div>
        {([['On time', 'onTime', 'on_time'], ['Late arrivals', 'late', 'late'], ['Absences', 'absent', 'absent'], ['Leave days', 'leave', 'leave']] as const).map(([label, k, tone]) => (
          <div key={k} className="ac-stat" style={{ ['--ac' as string]: ATTENDANCE_TONE_INFO[tone].color }}>
            <p className="ac-stat-label"><span className="ac-dot" aria-hidden />{label}</p>
            <p className="ac-stat-value">{sum(k)}</p>
          </div>
        ))}
        <div className="ac-stat" style={{ ['--ac' as string]: ATTENDANCE_TONE_INFO.weekly_off.color }}>
          <p className="ac-stat-label"><span className="ac-dot" aria-hidden />Days off</p>
          <p className="ac-stat-value">{data.days.filter((d) => d.off).length}</p>
        </div>
      </div>
      <div className="ac-grid-wrap">
        <div className="ac-week" aria-hidden>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="ac-grid">
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} className="ac-empty" aria-hidden />;
            const future = d.date > data.today;
            const exp = Math.max(0, d.people - d.leave);
            const pct = exp ? d.present / exp : 0;
            const tone = d.off ? (d.off.kind as keyof typeof ATTENDANCE_TONE_INFO) : future ? 'upcoming' : !d.present && !d.absent ? 'upcoming' : d.absent / Math.max(1, exp) > 0.2 ? 'absent' : d.late / Math.max(1, d.present) > 0.25 ? 'late' : pct >= 0.9 ? 'on_time' : 'short_hours';
            const total = Math.max(1, d.onTime + d.late + d.absent + d.leave + d.missing);
            return (
              <Link key={d.date} href={`/attendance/team?date=${d.date}`} className={cn('ac-day', `ac-t-${tone}`, d.date === data.today && 'ac-today', future && 'ac-future')} style={{ ['--ac' as string]: ATTENDANCE_TONE_INFO[tone].color }} data-date={d.date} data-tone={tone}
>
                <span className="sr-only">{`${d.date}: ${d.off ? d.off.name : `${d.present} present, ${d.late} late, ${d.absent} absent, ${d.leave} on leave`}`}</span>
                <span className="ac-day-top"><span className="ac-num" aria-hidden>{Number(d.date.slice(8))}</span><span className="ac-day-emoji" aria-hidden>{d.off?.emoji ?? d.event?.emoji ?? ''}</span></span>
                {d.off ? <span className="ac-off-name">{d.off.name}</span> : future ? <span className="ac-off-name ac-muted">{d.event?.name ?? ''}</span> : (
                  <>
                    <span className="ac-hours"><b>{d.present}/{exp}</b><span>in</span></span>
                    <span className="ac-bar flex" aria-hidden>
                      {([['onTime', C.onTime], ['late', C.late], ['missing', C.missing], ['absent', C.absent], ['leave', C.leave]] as const).map(([k, c]) => d[k] ? <span key={k} style={{ width: `${(d[k] / total) * 100}%`, background: c, borderRadius: 0 }} /> : null)}
                    </span>
                    <span className="ac-chips">
                      {d.late > 0 && <span className="ac-chip ac-chip-warn" style={{ ['--ac' as string]: C.late }}>⏰ {d.late}</span>}
                      {d.absent > 0 && <span className="ac-chip ac-chip-warn" style={{ ['--ac' as string]: C.absent }}>❌ {d.absent}</span>}
                      {d.leave > 0 && <span className="ac-chip" style={{ ['--ac' as string]: C.leave }}>🧳 {d.leave}</span>}
                    </span>
                    {d.workedMinutes > 0 && <span className="ac-times">{hm(d.workedMinutes)} worked</span>}
                  </>
                )}
              </Link>
            );
          })}
        </div>
      </div>
      <footer className="ac-legend" aria-label="Colour key">
        {(['on_time', 'late', 'short_hours', 'absent', 'leave', 'festival', 'public', 'company', 'weekend', 'weekly_off'] as const).map((t) => (
          <span key={t} className="ac-legend-item" style={{ ['--ac' as string]: ATTENDANCE_TONE_INFO[t].color }}>
            <span className="ac-swatch" aria-hidden />{ATTENDANCE_TONE_INFO[t].emoji} {t === 'on_time' ? 'Most on time' : t === 'late' ? 'Many late' : t === 'short_hours' ? 'Some missing' : t === 'absent' ? 'Many absent' : ATTENDANCE_TONE_INFO[t].label}
          </span>
        ))}
      </footer>
    </section>
  );
}
