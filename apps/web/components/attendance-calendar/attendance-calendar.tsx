'use client';
import { useDeviceTimeZone } from '@/lib/device-time';
import {
  ATTENDANCE_TONE_INFO,
  coordText,
  mapLink,
  type AttendanceCalendarCell,
  type AttendanceCalendarMonth,
  type AttendanceTone,
  type DayIssue,
} from '@crew/contracts';
import { cn } from '@crew/ui';
import { ChevronLeft, ChevronRight, Clock3, Coffee, ExternalLink, LogIn, LogOut, MapPin, Target, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useState } from 'react';
import { clock, hm } from '@/lib/time';

/**
 * The attendance calendar (1 December 2026, contracts attendance-calendar.ts), shared by the Employee, HR and Super
 * Workspace attendance pages and every dashboard. Each day shows its check-in and check-out, hours against the day's
 * target, breaks, and a colour: on time green, late in or early out orange, short hours, too much break, absent,
 * leave, and holidays, festivals, events and weekly offs each in their own colour with their emoji. A day opens a
 * panel with everything about it (and where the person was, for the people allowed to see it).
 */

const ISSUE_LABEL: Record<DayIssue, string> = { late: 'Late in', early_out: 'Early out', short_hours: 'Short hours', excess_break: 'Too much break' };
const ISSUE_TONE: Record<DayIssue, AttendanceTone> = { late: 'late', early_out: 'early_out', short_hours: 'short_hours', excess_break: 'excess_break' };
const LEGEND: AttendanceTone[] = ['on_time', 'late', 'early_out', 'late_early', 'short_hours', 'excess_break', 'half_day', 'in_progress', 'absent', 'missing_punch', 'leave', 'wfh', 'festival', 'public', 'company', 'event', 'weekend', 'weekly_off'];

const monthTitle = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
const hhmm = (minutes: number | null) => (minutes === null ? '—' : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
const longDate = (d: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

function toneStyle(tone: AttendanceTone): React.CSSProperties {
  return { ['--ac' as string]: ATTENDANCE_TONE_INFO[tone].color };
}

export function AttendanceCalendar({ data, monthLink, title, description, testId = 'attendance-calendar', compact = false, dayLink }: {
  data: AttendanceCalendarMonth;
  /** Link to another month, with {month} in place of YYYY-MM; without it the arrows are hidden. */
  monthLink?: string;
  title?: string;
  description?: string;
  testId?: string;
  /** Dashboards: a smaller calendar (the day panel still opens). */
  compact?: boolean;
  /** Link to the full day view, with {date} in place of YYYY-MM-DD. */
  dayLink?: string;
}) {
  const monthHref = monthLink ? (m: string) => monthLink.replace('{month}', m) : undefined;
  const dayHref = dayLink ? (d: string) => dayLink.replace('{date}', d) : undefined;
  const [open, setOpen] = useState<string | null>(null);
  const tz = useDeviceTimeZone(data.employee.timeZone);
  const first = new Date(`${data.month}-01T00:00:00Z`).getUTCDay();
  const lead = (first + 6) % 7; // weeks start on Monday
  const cells: (AttendanceCalendarCell | null)[] = [...Array.from({ length: lead }, () => null), ...data.days];
  while (cells.length % 7) cells.push(null);
  const s = data.summary;
  const pctOf = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const selected = open ? data.days.find((d) => d.date === open) ?? null : null;
  const used = LEGEND.filter((t) => data.counts[t]);

  return (
    <section className={cn('ac-card wm-rise', compact && 'ac-compact')} data-testid={testId} aria-labelledby={`${testId}-title`}>
      <header className="ac-head">
        <div className="min-w-0">
          <p className="ac-eyebrow">{data.employee.name}{data.weeklyOff ? ` · Weekly off: ${data.weeklyOff.description}` : ''}</p>
          <h2 id={`${testId}-title`} className="ac-title">{title ?? monthTitle(data.month)}</h2>
          {description && <p className="ac-desc">{description}</p>}
        </div>
        {monthHref && (
          <nav className="ac-nav" aria-label="Month">
            <Link aria-label="Previous month" href={monthHref(shiftMonth(data.month, -1))}><ChevronLeft className="size-4" /></Link>
            <span className="ac-nav-month">{monthTitle(data.month)}</span>
            <Link aria-label="Next month" href={monthHref(shiftMonth(data.month, 1))}><ChevronRight className="size-4" /></Link>
          </nav>
        )}
      </header>

      {/* The month at a glance. */}
      <div className="ac-stats" data-testid={`${testId}-stats`}>
        <div className="ac-stat ac-stat-hero">
          <div className="ac-ring" style={{ ['--p' as string]: pctOf(s.workedMinutes, s.targetMinutes) }} aria-hidden><span>{pctOf(s.workedMinutes, s.targetMinutes)}%</span></div>
          <div><p className="ac-stat-label">Hours worked</p><p className="ac-stat-value">{hm(s.workedMinutes)}</p><p className="ac-stat-hint">of {hm(s.targetMinutes)} target</p></div>
        </div>
        <Stat tone="on_time" label="On time" value={s.onTimeDays} hint={`of ${s.presentDays} days worked`} />
        <Stat tone="late" label="Late in" value={s.lateDays} hint={`Avg in ${hhmm(s.averageInMinutes)}`} />
        <Stat tone="early_out" label="Early out" value={s.earlyOutDays} hint={`Avg out ${hhmm(s.averageOutMinutes)}`} />
        <Stat tone="short_hours" label="Short hours" value={s.shortDays} />
        <Stat tone="excess_break" label="Breaks" value={s.breakCount} hint={`${hm(s.breakMinutes)} · ${s.excessBreakDays} too long`} />
        <Stat tone="absent" label="Absent" value={s.absentDays} />
        <Stat tone="leave" label="Leave" value={s.leaveDays} />
        <Stat tone="weekly_off" label="Days off" value={s.offDays} hint="Holidays and weekly offs" />
      </div>

      <div className="ac-grid-wrap">
        <div className="ac-week" aria-hidden>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="ac-grid" role="group" aria-label={`Attendance for ${monthTitle(data.month)}`}>
          {cells.map((c, i) => (c ? <DayCell key={c.date} c={c} tz={tz} today={data.today} active={open === c.date} onOpen={() => setOpen(open === c.date ? null : c.date)} compact={compact} /> : <div key={`x${i}`} className="ac-empty" aria-hidden />))}
        </div>
      </div>

      {selected && <DayPanel c={selected} tz={tz} onClose={() => setOpen(null)} dayHref={dayHref} />}

      <footer className="ac-legend" aria-label="Colour key">
        {used.map((t) => (
          <span key={t} className="ac-legend-item" style={toneStyle(t)} title={ATTENDANCE_TONE_INFO[t].description}>
            <span className="ac-swatch" aria-hidden />{ATTENDANCE_TONE_INFO[t].emoji} {ATTENDANCE_TONE_INFO[t].label}<b>{data.counts[t]}</b>
          </span>
        ))}
      </footer>
    </section>
  );
}

function Stat({ tone, label, value, hint }: { tone: AttendanceTone; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="ac-stat" style={toneStyle(tone)}>
      <p className="ac-stat-label"><span className="ac-dot" aria-hidden />{label}</p>
      <p className="ac-stat-value">{value}</p>
      {hint && <p className="ac-stat-hint">{hint}</p>}
    </div>
  );
}

function DayCell({ c, tz, today, active, onOpen, compact }: { c: AttendanceCalendarCell; tz: string; today: string; active: boolean; onOpen: () => void; compact: boolean }) {
  const info = ATTENDANCE_TONE_INFO[c.tone];
  const worked = c.workedMinutes > 0;
  const progress = c.targetMinutes > 0 ? Math.min(100, Math.round((c.workedMinutes / c.targetMinutes) * 100)) : worked ? 100 : 0;
  const isToday = c.date === today;
  const label = `${c.date}: ${c.off ? c.off.name : info.label}${worked ? `, worked ${hm(c.workedMinutes)}` : ''}`;
  return (
    <button
      type="button"
      className={cn('ac-day', `ac-t-${c.tone}`, isToday && 'ac-today', active && 'ac-active', c.date > today && 'ac-future')}
      style={toneStyle(c.tone)}
      data-date={c.date}
      data-tone={c.tone}
      aria-pressed={active}
      onClick={onOpen}
    >
      <span className="sr-only">{label}</span>
      <span className="ac-day-top">
        <span className="ac-num" aria-hidden>{Number(c.date.slice(8))}</span>
        <span className="ac-day-emoji" aria-hidden>{c.off?.emoji ?? c.event?.emoji ?? (c.tone === 'upcoming' || c.tone === 'not_joined' ? '' : info.emoji)}</span>
      </span>
      {c.off && !worked ? (
        <span className="ac-off-name">{c.off.name}</span>
      ) : c.tone === 'leave' ? (
        <span className="ac-off-name">{c.leaveName ?? 'Leave'}</span>
      ) : worked || c.firstIn ? (
        <>
          {!compact && (
            <span className="ac-times"><LogIn className="size-3" aria-hidden />{clock(c.firstIn, tz)}<LogOut className="size-3" aria-hidden />{c.lastOut ? clock(c.lastOut, tz) : '…'}</span>
          )}
          <span className="ac-hours"><b>{!worked && isToday && !c.lastOut ? 'Working' : hm(c.workedMinutes)}</b>{!compact && c.targetMinutes > 0 && <span>/ {hm(c.targetMinutes)}</span>}</span>
          <span className="ac-bar" aria-hidden><span style={{ width: `${progress}%` }} /></span>
          {!compact && (c.breakCount > 0 || c.issues.length > 0) && (
            <span className="ac-chips">
              {c.breakCount > 0 && <span className={cn('ac-chip', c.issues.includes('excess_break') && 'ac-chip-warn')} style={toneStyle('excess_break')}><Coffee className="size-3" aria-hidden />{c.breakCount} · {hm(c.breakMinutes)}</span>}
              {c.issues.filter((x) => x !== 'excess_break').map((x) => <span key={x} className="ac-chip ac-chip-warn" style={toneStyle(ISSUE_TONE[x])}>{x === 'late' ? `Late ${hm(c.lateMinutes)}` : x === 'early_out' ? `Early ${hm(c.earlyLeaveMinutes)}` : 'Short'}</span>)}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="ac-off-name ac-muted">{c.tone === 'upcoming' ? (c.event ? c.event.name : isToday ? 'Today' : '') : info.label}</span>
          {c.tone === 'upcoming' && c.shift && !compact && <span className="ac-times ac-muted" title={`Shift ${c.shift.code}`}><Clock3 className="size-3" aria-hidden />{c.shift.start}–{c.shift.end}</span>}
        </>
      )}
      {c.event && (c.off || worked) && !compact && <span className="ac-event">{c.event.emoji} {c.event.name}</span>}
    </button>
  );
}

function DayPanel({ c, tz, onClose, dayHref }: { c: AttendanceCalendarCell; tz: string; onClose: () => void; dayHref?: (date: string) => string }) {
  const info = ATTENDANCE_TONE_INFO[c.tone];
  return (
    <div className="ac-panel wm-rise" style={toneStyle(c.tone)} data-testid="attendance-day-panel" role="region" aria-label={`Details for ${longDate(c.date)}`}>
      <div className="ac-panel-head">
        <span className="ac-panel-emoji" aria-hidden>{c.off?.emoji ?? info.emoji}</span>
        <div className="min-w-0 flex-1">
          <p className="ac-panel-date">{longDate(c.date)}</p>
          <p className="ac-panel-tone">{c.off ? c.off.name : info.label}{c.leaveName ? ` · ${c.leaveName}` : ''}{c.shift ? ` · Shift ${c.shift.code} ${c.shift.start}–${c.shift.end}` : ''}</p>
        </div>
        <button type="button" className="ac-panel-close" onClick={onClose} aria-label="Close day details"><X className="size-4" /></button>
      </div>
      <div className="ac-panel-grid">
        <Fact icon={<LogIn className="size-4" />} label="Check-in" value={clock(c.firstIn, tz)} note={c.lateMinutes ? `${c.lateMinutes} min late` : c.firstIn ? 'On time' : undefined} warn={c.lateMinutes > 0} />
        <Fact icon={<LogOut className="size-4" />} label="Check-out" value={c.lastOut ? clock(c.lastOut, tz) : c.firstIn ? 'Still working' : '—'} note={c.earlyLeaveMinutes ? `${c.earlyLeaveMinutes} min early` : undefined} warn={c.earlyLeaveMinutes > 0} />
        <Fact icon={<Clock3 className="size-4" />} label="Hours worked" value={hm(c.workedMinutes)} note={c.targetMinutes ? `Target ${hm(c.targetMinutes)}${c.workedMinutes < c.targetMinutes && c.workedMinutes > 0 ? ` · ${hm(c.targetMinutes - c.workedMinutes)} short` : ''}` : undefined} warn={c.issues.includes('short_hours')} />
        <Fact icon={<Coffee className="size-4" />} label="Breaks" value={c.breakCount ? `${c.breakCount} · ${hm(c.breakMinutes)}` : 'None'} note={`Allowed ${hm(c.maxBreakMinutes)}`} warn={c.issues.includes('excess_break')} />
        {c.overtimeMinutes > 0 && <Fact icon={<Target className="size-4" />} label="Overtime" value={hm(c.overtimeMinutes)} />}
        {c.location && (
          <Fact icon={<MapPin className="size-4" />} label={c.location.kind === 'update' ? 'Location update' : c.location.kind === 'check_out' ? 'Check-out location' : 'Check-in location'}
            value={coordText(c.location.latitude, c.location.longitude)}
            note={<a className="ac-map" href={mapLink(c.location.latitude, c.location.longitude)} target="_blank" rel="noreferrer">Open map <ExternalLink className="inline size-3" /></a>} />
        )}
      </div>
      {c.issues.length > 0 && (
        <p className="ac-panel-issues">{c.issues.map((x) => <span key={x} className="ac-chip ac-chip-warn" style={toneStyle(ISSUE_TONE[x])}>{ATTENDANCE_TONE_INFO[ISSUE_TONE[x]].emoji} {ISSUE_LABEL[x]}</span>)}</p>
      )}
      {c.event && <p className="ac-panel-event">{c.event.emoji} {c.event.name}</p>}
      {dayHref && <Link className="ac-panel-link" href={dayHref(c.date)}>Open the full day: punches, places and changes</Link>}
    </div>
  );
}

function Fact({ icon, label, value, note, warn }: { icon: React.ReactNode; label: string; value: React.ReactNode; note?: React.ReactNode; warn?: boolean }) {
  return (
    <div className={cn('ac-fact', warn && 'ac-fact-warn')}>
      <span className="ac-fact-icon" aria-hidden>{icon}</span>
      <div className="min-w-0"><p className="ac-fact-label">{label}</p><p className="ac-fact-value">{value}</p>{note && <p className="ac-fact-note">{note}</p>}</div>
    </div>
  );
}
