'use client';
import { useDeviceTimeZone } from '@/lib/device-time';
import { CHECK_IN_REMINDER_SNOOZE_MINUTES, COMP_OFF_WINDOW_DAYS, minutesLabel, type CheckInReminder, type CompOffEligibleDay } from '@crew/contracts';
import { Alert, Button, Dialog, Field, Select, Textarea } from '@crew/ui';
import { AlarmClock, CalendarCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { punch, refreshToday } from '@/lib/attendance-live';
import { requestCompOffAction } from '@/app/(app)/leave/actions';

const SNOOZE_MS = CHECK_IN_REMINDER_SNOOZE_MINUTES * 60_000;
/** The reminder only applies until its window closes (issue #139: the first 30 minutes of the shift). */
const stillDue = (r: CheckInReminder | null) => Boolean(r) && (!r!.until || Date.now() < Date.parse(r!.until));
const read = (store: 'local' | 'session', key: string) => {
  try { return (store === 'local' ? localStorage : sessionStorage).getItem(key); } catch { return null; }
};
const write = (store: 'local' | 'session', key: string, value: string) => {
  try { (store === 'local' ? localStorage : sessionStorage).setItem(key, value); } catch {}
};
const dayLabel = (d: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
const clock = (iso: string | null, tz: string) => (iso ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date(iso)) : '');

/**
 * The pop-ups on the dashboard (3 December 2026, Kunal's list items 12 and 16):
 * - "You have not checked in yet" in the first 30 minutes of the shift when there is no check-in (issue #139). Check in
 *   from the pop-up, or be reminded again in 10 minutes; it closes by itself when the 30 minutes are over.
 * - "Apply for comp-off" for each weekly off or holiday the person worked (checked in) and has not asked for yet.
 * The check-in reminder comes first; the comp-off one follows once it is closed. Browser automation (the end-to-end
 * suites) does not get them unless a test asks (localStorage crew-reminders = on), as with the first-login tour.
 */
export function DashboardReminders({ checkIn, compOff, timeZone }: { checkIn: CheckInReminder | null; compOff: CompOffEligibleDay[]; timeZone: string }) {
  const [ready, setReady] = useState(false);
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [showCompOff, setShowCompOff] = useState(false);
  const [pendingDays, setPendingDays] = useState<CompOffEligibleDay[]>([]);
  useEffect(() => {
    const automated = Boolean(navigator.webdriver) && read('local', 'crew-reminders') !== 'on';
    setReady(true);
    if (automated) return;
    const snoozed = Number(read('local', `crew-checkin-snooze:${checkIn?.date ?? ''}`) ?? 0);
    const wantCheckIn = stillDue(checkIn) && Date.now() > snoozed;
    // A day stays offered until it is applied for or the person says not to ask about it again.
    const skipped = new Set((read('local', 'crew-compoff-skip') ?? '').split(',').filter(Boolean));
    const offered = compOff.filter((d) => !skipped.has(d.workDate));
    const askedThisSession = read('session', 'crew-compoff-asked') === offered.map((d) => d.workDate).join(',');
    setPendingDays(offered);
    setShowCheckIn(wantCheckIn);
    setShowCompOff(!wantCheckIn && offered.length > 0 && !askedThisSession);
  }, [checkIn, compOff]);
  // Left open on the screen, the reminder goes away when its window closes, and comes back after a snooze inside it.
  useEffect(() => {
    if (!checkIn?.until) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const left = Date.parse(checkIn.until) - Date.now();
    if (left > 0) timers.push(setTimeout(() => setShowCheckIn(false), left));
    const snoozed = Number(read('local', `crew-checkin-snooze:${checkIn.date}`) ?? 0);
    if (!showCheckIn && snoozed > Date.now() && snoozed < Date.parse(checkIn.until)) timers.push(setTimeout(() => setShowCheckIn(stillDue(checkIn)), snoozed - Date.now()));
    return () => timers.forEach(clearTimeout);
  }, [checkIn, showCheckIn]);
  if (!ready) return null;
  const afterCheckIn = () => {
    setShowCheckIn(false);
    if (pendingDays.length && read('session', 'crew-compoff-asked') !== pendingDays.map((d) => d.workDate).join(',')) setShowCompOff(true);
  };
  return (
    <>
      {checkIn && <CheckInDialog open={showCheckIn} reminder={checkIn} onClose={afterCheckIn} />}
      {pendingDays.length > 0 && (
        <CompOffDialog open={showCompOff} days={pendingDays} timeZone={timeZone}
          onApplied={(date) => setPendingDays((all) => all.filter((d) => d.workDate !== date))}
          onClose={() => { write('session', 'crew-compoff-asked', pendingDays.map((d) => d.workDate).join(',')); setShowCompOff(false); }} />
      )}
    </>
  );
}

function CheckInDialog({ open, reminder, onClose }: { open: boolean; reminder: CheckInReminder; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const snooze = () => {
    write('local', `crew-checkin-snooze:${reminder.date}`, String(Date.now() + SNOOZE_MS));
    onClose();
  };
  const checkInNow = async () => {
    setBusy(true);
    setError(null);
    await refreshToday();
    const r = await punch('in');
    setBusy(false);
    if (!r.ok) return setError(r.message ?? 'The check-in was not saved. Try again.');
    setDone(true);
    router.refresh();
    setTimeout(onClose, 1200);
  };
  return (
    <Dialog open={open} onClose={snooze} size="sm"
      title={<span className="flex items-center gap-2"><AlarmClock className="size-5 text-warning" aria-hidden />You have not checked in yet</span>}
      description={`Your ${reminder.shiftName} shift started at ${reminder.startsAt}, ${minutesLabel(reminder.minutesPast)} ago.`}
      footer={done ? <Button onClick={onClose}>Close</Button> : <>
        <Button variant="secondary" onClick={snooze} data-testid="checkin-reminder-later">Remind me in {CHECK_IN_REMINDER_SNOOZE_MINUTES} minutes</Button>
        <Button loading={busy} onClick={() => void checkInNow()} data-testid="checkin-reminder-checkin">Check in now</Button>
      </>}>
      <div className="grid gap-3 text-sm" data-testid="checkin-reminder">
        {done ? <Alert tone="success">Checked in. Have a good day.</Alert> : (
          <>
            <p className="text-fg-muted">SampCrew has no check-in from you today.{reminder.late ? ' Checking in now still counts as late, so the day is recorded correctly.' : ' Check in now so your day counts as present.'}</p>
            <p className="text-xs text-fg-subtle">Already at work but checked in somewhere else? Open <Link href="/attendance" className="text-accent hover:underline">Attendance</Link> to see your day.</p>
          </>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}

function CompOffDialog({ open, days, timeZone: workspaceZone, onApplied, onClose }: { open: boolean; days: CompOffEligibleDay[]; timeZone: string; onApplied: (date: string) => void; onClose: () => void }) {
  const timeZone = useDeviceTimeZone(workspaceZone);
  const router = useRouter();
  const day = days[0]!;
  const [amount, setAmount] = useState<'1' | '0.5'>(day.suggestedDays);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { setAmount(day.suggestedDays); setReason(''); setError(null); }, [day.workDate, day.suggestedDays]);
  const skip = () => {
    const skipped = new Set((read('local', 'crew-compoff-skip') ?? '').split(',').filter(Boolean));
    skipped.add(day.workDate);
    write('local', 'crew-compoff-skip', [...skipped].join(','));
    onApplied(day.workDate);
    if (days.length === 1) onClose();
  };
  const what = day.dayKind === 'holiday' ? `a holiday (${day.label})` : `your weekly off (${day.label})`;
  return (
    <Dialog open={open} onClose={onClose} size="md"
      title={<span className="flex items-center gap-2"><CalendarCheck className="size-5 text-success" aria-hidden />Apply for comp-off</span>}
      description={`You checked in on ${dayLabel(day.workDate)}, ${what}. Ask for a comp-off day within ${COMP_OFF_WINDOW_DAYS} days of it; your manager or HR approves it.`}
      footer={<>
        <Button variant="ghost" onClick={skip} data-testid="compoff-reminder-skip">Don&apos;t ask for this day</Button>
        <Button variant="secondary" onClick={onClose} data-testid="compoff-reminder-later">Not now</Button>
        <Button loading={pending} disabled={reason.trim().length < 5} data-testid="compoff-reminder-apply" onClick={() => start(async () => {
          setError(null);
          const r = await requestCompOffAction({ workDate: day.workDate, days: amount, reason: reason.trim() });
          if (!r.ok) return setError(r.message);
          setSent(day.workDate);
          router.refresh();
          // The last day: the confirmation stays a moment before the pop-up closes; otherwise the next day shows.
          if (days.length === 1) setTimeout(() => { onApplied(day.workDate); onClose(); }, 1200);
          else onApplied(day.workDate);
        })}>Send for approval</Button>
      </>}>
      <div className="grid gap-3 text-sm" data-testid="compoff-reminder" data-date={day.workDate}>
        {sent && <Alert tone="success">Comp-off for {dayLabel(sent)} sent for approval.</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="rounded-lg border border-border bg-bg-subtle px-3 py-2 text-[0.8125rem]">
          <span className="font-medium">{dayLabel(day.workDate)}</span> · {day.dayKind === 'holiday' ? day.label : `Weekly off (${day.label})`}
          <span className="block text-xs text-fg-muted">{[day.firstIn && `In ${clock(day.firstIn, timeZone)}`, day.lastOut && `out ${clock(day.lastOut, timeZone)}`, `${hm(day.workedMinutes)} worked`].filter(Boolean).join(', ')}</span>
        </div>
        <Field label="Comp-off">{(p) => <Select {...p} value={amount} onChange={(e) => setAmount(e.target.value as '1' | '0.5')} data-testid="compoff-reminder-days"><option value="1">1 day</option><option value="0.5">Half a day</option></Select>}</Field>
        <Field label="What you worked on" required>{(p) => <Textarea {...p} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="compoff-reminder-reason" />}</Field>
        {days.length > 1 && <p className="text-xs text-fg-subtle">{days.length - 1} more day{days.length > 2 ? 's' : ''} to ask about after this one.</p>}
      </div>
    </Dialog>
  );
}
