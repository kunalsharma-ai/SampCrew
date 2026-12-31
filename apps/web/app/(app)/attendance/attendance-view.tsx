'use client';
import { useDeviceTimeZone } from '@/lib/device-time';
import { ChannelBadge, PunchTime } from '@/components/attendance/channel-badge';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Field, Input, Select, StatusPill, Table, TBody, TD, TH, THead, TR, Textarea } from '@crew/ui';
import { CalendarCheck, ChevronLeft, ChevronRight, LogIn, LogOut, MapPin, Plus, Trash2, Wifi } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { clock, dayLabel, hm, SOURCE_LABEL, RISK_FLAG_LABEL } from '@/lib/time';
import type { AttendanceDay, AttendanceMonth, AttendanceToday } from '@/lib/types';
import { cancelCorrectionAction, correctionAction, overtimeAction } from './actions';
import { punch as punchNow, useAttendanceToday } from '@/lib/attendance-live';
import { WorkModeStatusCard } from '@/components/work-mode/status-card';
import { ModeBadge, hoursLabel } from '@/components/work-mode/parts';

export function TodayCard({ today }: { today: AttendanceToday }) {
  if (today.workMode?.enabled) return <WorkModeToday today={today} />;
  return <ClassicTodayCard today={today} />;
}

/** Office / home attendance on: the big status card, then today's punches with where each one was. */
function WorkModeToday({ today: rendered }: { today: AttendanceToday }) {
  const today = useAttendanceToday(rendered).today ?? rendered;
  const tz = useDeviceTimeZone(today.timeZone);
  return (
    <div className="grid gap-3">
      <WorkModeStatusCard today={today} />
      {today.punches.length > 0 && (
        <ol className="flex flex-wrap gap-2" aria-label="Today's punches">
          {today.punches.map((p) => (
            <li key={p.id}>
              <Badge tone={p.direction === 'in' ? 'success' : p.direction === 'out' ? 'neutral' : 'info'}>
                {p.direction === 'unknown' ? 'Punch' : p.direction === 'in' ? 'In' : 'Out'} {clock(p.at, tz)} · {p.device ?? SOURCE_LABEL[p.source] ?? p.source} <ChannelBadge channel={p.channel} iconOnly />
                {p.workZone === 'office' ? ` · ${p.workPlace ?? 'office'}` : p.workZone === 'remote' ? ' · away' : p.workZone === 'unverified' ? ' · not verified' : ''}
                {p.signal === 'network' && <span className="inline-flex items-center gap-0.5" title="Decided by the office network"> · <Wifi className="size-3" aria-hidden /> office network</span>}
              </Badge>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ClassicTodayCard({ today: rendered }: { today: AttendanceToday }) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  // The shared reading: the punch shows at once, here and in the top bar.
  const { today: live, saving } = useAttendanceToday(rendered);
  const today = live ?? rendered;
  const pending = Boolean(saving);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const tz = useDeviceTimeZone(today.timeZone);
  const next = today.nextDirection;
  const offDay = today.dayType !== 'working';
  const punch = async () => {
    setNotice(null);
    const r = await punchNow(next);
    if (!r.ok) setNotice({ tone: 'danger', text: r.message ?? 'The punch was not saved.' });
    else {
      const p = r.punch!;
      const outside = p.geofence === 'outside';
      setNotice({
        tone: outside ? 'warning' : 'success',
        text: `Punched ${p.direction}.${outside ? ` You appear to be about ${p.distanceM} m from your workplace; this is recorded on the punch.` : ''}`,
      });
      // The month's table comes from the server: it catches up in the background.
      startRefresh(() => router.refresh());
    }
  };
  return (
    <Card>
      <CardHeader
        title={`Today, ${dayLabel(today.date)}`}
        description={(
          today.holidayName ? `Holiday: ${today.holidayName}` :
          today.shift ? `${today.shift.name} (${today.shift.code}) ${today.shift.start} to ${today.shift.end}${offDay ? ', but today is a day off' : ''}` :
          offDay ? 'Day off' : 'No shift assigned'
        ) + (today.workFromHome ? ' · Work from home today' : '')}
        action={today.day && <StatusPill status={today.day.status} />}
      />
      <CardBody className="grid gap-4">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {today.locked && <Alert tone="info">Today is in a period locked for payroll, so punching is paused. Ask HR if this is unexpected.</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          {today.allowed.web ? (
            <Button size="lg" onClick={() => void punch()} loading={pending} disabled={today.locked} data-feature="attendance_basic.web_punch">
              {next === 'in' ? <LogIn className="size-4" /> : <LogOut className="size-4" />} Punch {next}
            </Button>
          ) : (
            <Alert tone="info">Web punching is turned off for your location. Use the mobile app{today.allowed.qr ? ' or scan the QR code on a site kiosk' : ''}.</Alert>
          )}
          {today.geofence.mode !== 'off' && today.geofence.configured && (
            <span className="inline-flex items-center gap-1 text-[0.8125rem] text-fg-muted">
              <MapPin className="size-3.5" /> {today.geofence.mode === 'enforce' ? 'Must be' : 'Checked to be'} within {today.geofence.radiusM} m of your workplace
            </span>
          )}
        </div>
        {today.punches.length > 0 ? (
          <ol className="flex flex-wrap gap-2" aria-label="Today's punches">
            {today.punches.map((p) => (
              <li key={p.id}>
                <Badge tone={p.direction === 'in' ? 'success' : p.direction === 'out' ? 'neutral' : 'info'}>
                  {p.direction === 'unknown' ? 'Punch' : p.direction === 'in' ? 'In' : 'Out'} {clock(p.at, tz)} · {p.device ?? SOURCE_LABEL[p.source] ?? p.source} <ChannelBadge channel={p.channel} iconOnly />
                  {p.geofence === 'outside' ? ' · outside area' : ''}
                  {p.flags?.length ? ` · ${p.flags.map((f) => RISK_FLAG_LABEL[f] ?? f).join(', ')}` : ''}
                </Badge>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-fg-muted">No punches yet today.</p>
        )}
        {today.day && today.day.workedMinutes > 0 && (
          <p className="text-sm text-fg-muted">Worked so far: <span className="font-medium text-fg">{hm(today.day.workedMinutes)}</span>{today.day.lateMinutes > 0 ? `, ${today.day.lateMinutes} min late` : ''}</p>
        )}
      </CardBody>
    </Card>
  );
}

const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

export function MonthView({ data, month, own, canClaimFor }: { data: AttendanceMonth; month: string; own: boolean; canClaimFor: boolean }) {
  const tz = useDeviceTimeZone(data.employee.timeZone);
  const [correcting, setCorrecting] = useState<AttendanceDay | null>(null);
  const [claiming, setClaiming] = useState<AttendanceDay | null>(null);
  const pendingCorrection = new Set(data.corrections.filter((c) => c.status === 'pending').map((c) => c.workDate));
  const claimed = new Map(data.overtimeClaims.filter((c) => c.status !== 'rejected' && c.status !== 'cancelled').map((c) => [c.workDate, c]));
  const q = (m: string) => `?month=${m}${own ? '' : `&employeeId=${data.employee.id}`}`;
  const s = data.summary;
  const canAct = own || canClaimFor;
  const labels = data.workModeLabels;
  const classified = (s.office ?? 0) + (s.remote ?? 0) + (s.hybrid ?? 0) + (s.pendingVerification ?? 0);
  return (
    <>
      {labels && classified > 0 && (
        <Card data-testid="month-work-mode">
          <CardHeader title="Where you worked this month" description="Each working day counts as office, home or hybrid from where you checked in and out." />
          <div className="grid grid-cols-2 gap-3 px-5 pb-5 sm:grid-cols-4">
            {([['office', s.office], ['remote', s.remote], ['hybrid', s.hybrid], ['pending_verification', s.pendingVerification]] as const).map(([k, v], i) => (
              <div key={k} className="wm-rise rounded-xl border border-border px-4 py-3" style={{ animationDelay: `${i * 60}ms` }}>
                <ModeBadge mode={k} labels={labels} />
                <div className="mt-2 text-2xl font-semibold tabular text-fg">{v ?? 0}<span className="ml-1 text-sm font-normal text-fg-muted">days</span></div>
              </div>
            ))}
          </div>
          <p className="border-t border-border px-5 py-3 text-[0.8125rem] text-fg-muted">Office hours {hoursLabel(s.officeMinutes ?? 0)} · {labels.remote} hours {hoursLabel(s.remoteMinutes ?? 0)}</p>
        </Card>
      )}
      <Card>
        <CardHeader
          title={new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))}
          description={`Present ${s.present} · Half days ${s.halfDay} · Absent ${s.absent} · Missing punch ${s.missingPunch} · On leave ${s.onLeave} · Late ${s.late} · Worked ${hm(s.workedMinutes)} · Overtime ${hm(s.overtimeMinutes)} (${hm(s.approvedOvertimeMinutes)} approved)`}
          action={
            <div className="flex gap-1">
              <Link aria-label="Previous month" className="rounded-md p-1.5 hover:bg-bg-subtle" href={q(shiftMonth(month, -1))}><ChevronLeft className="size-4" /></Link>
              <Link aria-label="Next month" className="rounded-md p-1.5 hover:bg-bg-subtle" href={q(shiftMonth(month, 1))}><ChevronRight className="size-4" /></Link>
            </div>
          }
        />
        {data.days.length === 0 ? (
          <EmptyState icon={<CalendarCheck className="size-5" />} title="Nothing to show for this month" description="Days appear here from the joining date up to today." />
        ) : (
          <Table>
            <THead><TR><TH>Date</TH><TH>Shift</TH><TH>Status</TH>{labels && <TH>Where</TH>}<TH>In</TH><TH>Out</TH><TH>Worked</TH><TH>Late</TH><TH>Overtime</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
            <TBody>
              {data.days.map((d) => {
                const fixable = ['missing_punch', 'absent', 'half_day'].includes(d.status) || d.flags.includes('missing_out') || d.flags.includes('missing_in') || (Boolean(labels) && Boolean(d.workMode) && d.status !== 'in_progress' && d.status !== 'not_in_yet');
                const otClaim = claimed.get(d.workDate);
                return (
                  <TR key={d.workDate}>
                    <TD className="whitespace-nowrap">
                      <Link className="font-medium hover:underline" href={`/attendance/day/${data.employee.id}/${d.workDate}`} title={d.explanation.join(' ')}>{dayLabel(d.workDate)}</Link>
                    </TD>
                    <TD className="text-fg-muted">{d.shiftCode ? `${d.shiftCode} ${d.shiftStart}-${d.shiftEnd}` : '—'}</TD>
                    <TD><StatusPill status={d.status} />{d.flags.includes('outside_geofence') && <Badge tone="warning" className="ml-1">Outside area</Badge>}</TD>
                    {labels && <TD><ModeBadge mode={d.workMode} labels={labels} provisional={d.workModeProvisional} corrected={d.workModeCorrected} /></TD>}
                    <TD><PunchTime time={clock(d.firstIn, tz)} channel={d.inChannel} /></TD>
                    <TD><PunchTime time={clock(d.lastOut, tz)} channel={d.outChannel} /></TD>
                    <TD className="tabular">{hm(d.workedMinutes)}</TD>
                    <TD className="tabular">{d.lateMinutes ? `${d.lateMinutes}m` : '—'}</TD>
                    <TD className="tabular">
                      {d.overtimeMinutes ? `${hm(d.overtimeMinutes)}${d.approvedOvertimeMinutes ? ` (${hm(d.approvedOvertimeMinutes)} ok)` : otClaim ? ` (${otClaim.status})` : ''}` : '—'}
                    </TD>
                    <TD className="text-right whitespace-nowrap">
                      {canAct && fixable && !pendingCorrection.has(d.workDate) && d.status !== 'in_progress' && d.status !== 'not_in_yet' && (
                        <Button size="sm" variant="ghost" onClick={() => setCorrecting(d)} data-feature="attendance_basic.corrections">{labels && d.workMode && !(['missing_punch', 'absent', 'half_day'].includes(d.status) || d.flags.includes('missing_out')) ? 'Request correction' : 'Fix punches'}</Button>
                      )}
                      {pendingCorrection.has(d.workDate) && <Badge tone="warning">Correction pending</Badge>}
                      {canAct && d.overtimeMinutes > 0 && d.approvedOvertimeMinutes === 0 && !otClaim && (
                        <Button size="sm" variant="ghost" onClick={() => setClaiming(d)}>Claim overtime</Button>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <Corrections data={data} own={own} />
      {correcting && <CorrectionDialog day={correcting} labels={labels} employeeId={own ? undefined : data.employee.id} onClose={() => setCorrecting(null)} />}
      {claiming && <OvertimeDialog day={claiming} employeeId={own ? undefined : data.employee.id} onClose={() => setClaiming(null)} />}
    </>
  );
}

function Corrections({ data, own }: { data: AttendanceMonth; own: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!data.corrections.length) return null;
  return (
    <Card>
      <CardHeader title="Correction requests this month" description="Approved corrections add punches; the original punches are never changed." />
      <Table>
        <THead><TR><TH>Date</TH><TH>Change asked for</TH><TH>Reason</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></TR></THead>
        <TBody>
          {data.corrections.map((c) => (
            <TR key={c.id}>
              <TD>{dayLabel(c.workDate)}</TD>
              <TD>
                {c.punches.map((p) => `${p.direction} ${p.time}${p.nextDay ? ' (+1 day)' : ''}`).join(', ')}
                {c.workMode && <span className="ml-1"><ModeBadge mode={c.workMode} labels={data.workModeLabels} /></span>}
                {c.category && c.category !== 'other' && <span className="block text-xs text-fg-subtle">{CATEGORY_LABEL[c.category] ?? c.category}</span>}
              </TD>
              <TD className="text-fg-muted">{c.reason}{c.decidedReason && <span className="block text-xs">Decision: {c.decidedReason}</span>}</TD>
              <TD><StatusPill status={c.status} /></TD>
              <TD className="text-right">
                {own && c.status === 'pending' && (
                  <Button size="sm" variant="ghost" loading={pending} onClick={() => start(async () => { await cancelCorrectionAction(c.id); router.refresh(); })}>Withdraw</Button>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

const CATEGORY_LABEL: Record<string, string> = {
  forgot_check_in: 'Forgot to check in', forgot_check_out: 'Forgot to check out', technical_issue: 'Technical issue',
  location_issue: 'Location was wrong or not read', worked_elsewhere: 'Worked from another place', other: 'Other',
};

function CorrectionDialog({ day, employeeId, labels, onClose }: { day: AttendanceDay; employeeId?: string; labels?: import('@/lib/types').WorkModeLabels; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const missingOut = day.flags.includes('missing_out');
  const [punches, setPunches] = useState<{ time: string; direction: 'in' | 'out'; nextDay: boolean }[]>(
    missingOut ? [{ time: day.shiftEnd ?? '18:00', direction: 'out', nextDay: false }] :
    day.punchCount === 0 ? [{ time: day.shiftStart ?? '09:00', direction: 'in', nextDay: false }, { time: day.shiftEnd ?? '18:00', direction: 'out', nextDay: false }] :
    [{ time: day.shiftStart ?? '09:00', direction: 'in', nextDay: false }],
  );
  const [reason, setReason] = useState('');
  const punchFix = missingOut || ['missing_punch', 'absent', 'half_day'].includes(day.status) || day.flags.includes('missing_in');
  const [category, setCategory] = useState(missingOut ? 'forgot_check_out' : day.punchCount === 0 ? 'forgot_check_in' : labels && day.workMode === 'pending_verification' ? 'location_issue' : 'other');
  const [withPunches, setWithPunches] = useState(punchFix);
  const [mode, setMode] = useState<'' | 'office' | 'remote' | 'hybrid'>('');
  const set = (i: number, patch: Partial<(typeof punches)[number]>) => setPunches(punches.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Correct ${dayLabel(day.workDate)}`}
      description="Add missing punches or ask for the day to count as office, home or hybrid. Your approver sees the reason; once approved, the day is recalculated."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="correction-form" loading={pending} disabled={!withPunches && !mode}>Send for approval</Button></>}
    >
      <form
        id="correction-form"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await correctionAction({ employeeId, workDate: day.workDate, punches: withPunches ? punches : [], reason, category, ...(mode ? { workMode: mode } : {}) });
            if (r.ok) { onClose(); router.refresh(); } else setError(r.message);
          });
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        {day.explanation.length > 0 && <Alert tone="info">{day.explanation.join(' ')}</Alert>}
        <Field label="What happened">{(f) => (
          <Select {...f} name="category" value={category} onChange={(e) => setCategory(e.target.value)} data-testid="correction-category">
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        )}</Field>
        {labels && (
          <Field label="Where the day should count" hint={day.workMode ? `Now: ${day.workMode === 'pending_verification' ? 'Pending verification' : labels[day.workMode as 'office'] ?? day.workMode}` : undefined}>{(f) => (
            <Select {...f} name="workMode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} data-testid="correction-work-mode">
              <option value="">No change</option>
              <option value="office">{labels.office}</option>
              <option value="remote">{labels.remote}</option>
              <option value="hybrid">{labels.hybrid}</option>
            </Select>
          )}</Field>
        )}
        {labels && <label className="flex items-center gap-2 text-[0.8125rem]"><input type="checkbox" checked={withPunches} onChange={(e) => setWithPunches(e.target.checked)} /> Add missing punches</label>}
        {withPunches && punches.map((p, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto_auto] items-end gap-2">
            <Field label="Time">{(f) => <Input {...f} type="time" name={`time-${i}`} value={p.time} onChange={(e) => set(i, { time: e.target.value })} required />}</Field>
            <Field label="Type">{(f) => <Select {...f} name={`direction-${i}`} value={p.direction} onChange={(e) => set(i, { direction: e.target.value as 'in' | 'out' })}><option value="in">Punch in</option><option value="out">Punch out</option></Select>}</Field>
            <label className="mb-2 flex items-center gap-1.5 text-[0.8125rem]"><input type="checkbox" checked={p.nextDay} onChange={(e) => set(i, { nextDay: e.target.checked })} /> Next day</label>
            <Button type="button" variant="ghost" size="sm" aria-label="Remove punch" disabled={punches.length === 1} onClick={() => setPunches(punches.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {withPunches && punches.length < 6 && <Button type="button" variant="secondary" size="sm" onClick={() => setPunches([...punches, { time: '13:00', direction: 'in', nextDay: false }])}><Plus className="size-4" /> Add punch</Button>}
        <Field label="Reason" required>{(f) => <Textarea {...f} name="reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required placeholder="For example: forgot to punch out, device was offline" />}</Field>
      </form>
    </Dialog>
  );
}

function OvertimeDialog({ day, employeeId, onClose }: { day: AttendanceDay; employeeId?: string; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(day.overtimeMinutes);
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Claim overtime for ${dayLabel(day.workDate)}`}
      description={`${hm(day.overtimeMinutes)} of overtime was recorded. Overtime counts for payroll once approved.`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="ot-form" loading={pending}>Send for approval</Button></>}
    >
      <form
        id="ot-form"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await overtimeAction({ employeeId, workDate: day.workDate, minutes, reason: reason.trim() || undefined });
            if (r.ok) { onClose(); router.refresh(); } else setError(r.message);
          });
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Minutes" hint={`Up to ${day.overtimeMinutes}`} required>{(f) => <Input {...f} type="number" name="minutes" min={1} max={day.overtimeMinutes} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} required />}</Field>
        <Field label="Reason">{(f) => <Textarea {...f} name="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />}</Field>
      </form>
    </Dialog>
  );
}

