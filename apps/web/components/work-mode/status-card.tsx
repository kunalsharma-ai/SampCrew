'use client';
import { useDeviceTimeZone } from '@/lib/device-time';
import { readingSentence, unverifiedReason } from '@crew/contracts';
import { Alert, Button, cn } from '@crew/ui';
import { Building2, Home, LocateFixed, LogIn, LogOut, MapPin, Repeat, ShieldCheck, ShieldQuestion, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { isNetworkGuess, roughDistance } from '@crew/contracts';
import { checkpointAction } from '@/app/(app)/attendance/work-mode-actions';
import { punch as punchNow, useAttendanceToday } from '@/lib/attendance-live';
import { locateOnce } from '@/lib/locate';
import { clock } from '@/lib/time';
import type { AttendanceToday, WorkModeStateKey } from '@/lib/types';
import { DEFAULT_LABELS, HoursSplit, SignalBadge } from './parts';

const THEME: Record<WorkModeStateKey | 'none', { ring: string; glow: string; icon: typeof Building2; chip: string }> = {
  office: { ring: 'from-accent/25 via-accent/5 to-transparent', glow: 'bg-accent', icon: Building2, chip: 'bg-accent text-accent-fg' },
  remote: { ring: 'from-success/25 via-success/5 to-transparent', glow: 'bg-success', icon: Home, chip: 'bg-success text-on-success' },
  hybrid: { ring: 'from-ember/25 via-ember/5 to-transparent', glow: 'bg-ember', icon: Repeat, chip: 'bg-ember text-white' },
  pending_verification: { ring: 'from-warning/25 via-warning/5 to-transparent', glow: 'bg-warning', icon: ShieldQuestion, chip: 'bg-warning text-on-warning' },
  none: { ring: 'from-bg-subtle via-transparent to-transparent', glow: 'bg-fg-subtle', icon: Sparkles, chip: 'bg-bg-subtle text-fg' },
};

const ZONE_TEXT: Record<string, string> = { office: 'at the office', remote: 'away from the office', unverified: 'location not verified', neutral: 'added by a correction' };

/**
 * The employee's attendance today, front and centre: where today counts (office, home, hybrid or waiting for
 * verification) as a big animated card, the check-in / check-out button, office and away hours, and a location update.
 * The location is read only when the person presses a button here; it is never tracked in the background.
 */
export function WorkModeStatusCard({ today: rendered }: { today: AttendanceToday }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [, startRefresh] = useTransition();
  // The shared reading: the check-in shows here the moment it is pressed (here or in the top bar).
  const { today: live, saving } = useAttendanceToday(rendered);
  const today = live ?? rendered;
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'danger' | 'info'; text: string } | null>(null);
  const wm = today.workMode!;
  const labels = wm.labels ?? DEFAULT_LABELS;
  const tz = useDeviceTimeZone(today.timeZone);
  const next = today.nextDirection;
  const checkedIn = next === 'out';
  const state = (wm.state ?? (checkedIn ? null : null)) as WorkModeStateKey | null;
  const theme = THEME[state ?? 'none'];
  const Icon = theme.icon;
  const firstIn = today.punches.find((p) => p.direction === 'in');
  const lastOut = [...today.punches].reverse().find((p) => p.direction === 'out');
  const headline = (() => {
    if (state === 'pending_verification') return 'Your location needs one tap: press Update my location';
    if (state === 'office' || state === 'remote' || state === 'hybrid') {
      const verb = checkedIn || wm.provisional ? "You're" : 'You were';
      return `${verb} ${labels[state].replace(/^Work From/i, 'Working From')} today`;
    }
    if (today.dayType !== 'working') return today.holidayName ? `Holiday: ${today.holidayName}` : 'Today is a day off';
    return checkedIn ? 'You are checked in' : today.punches.length ? 'You have checked out' : "You haven't checked in yet";
  })();
  const sub = (() => {
    const parts: string[] = [];
    if (firstIn) parts.push(`Checked in at ${clock(firstIn.at, tz)}${wm.places[0] ? ` · ${wm.places[0]}` : ''}`);
    if (lastOut && !checkedIn) parts.push(`checked out at ${clock(lastOut.at, tz)}`);
    if (wm.current && checkedIn) parts.push(`last reading ${ZONE_TEXT[wm.current.zone] ?? wm.current.zone}${wm.current.place ? ` (${wm.current.place})` : ''}${wm.current.signal === 'network' ? ', from the office network' : ''}`);
    if (!parts.length) return wm.offices.length ? `Check in at ${wm.offices.map((o) => o.name).join(', ')} to count as ${labels.office}; anywhere else counts as ${labels.remote}.` : `Check in to start your day.`;
    return parts.join(', ');
  })();

  const punch = async () => {
    setNotice(null);
    const r = await punchNow(next);
    if (!r.ok) { setNotice({ tone: 'danger', text: r.message ?? 'The punch was not saved.' }); return; }
    const p = r.punch!;
    const where = r.where ?? {};
    const unverified = p.workZone === 'unverified';
    // Office network check (29 December 2026): the location could not be read, but the office network settled it.
    const byNetwork = p.verification === 'network';
    setNotice({
      tone: unverified ? 'warning' : 'success',
      text: `${p.direction === 'in' ? 'Checked in' : 'Checked out'}${p.workZone === 'office' ? ` at ${p.place ?? 'the office'}` : p.workZone === 'remote' ? ', away from the office' : ''}.${byNetwork ? ' Your location could not be read, so the office network was used to confirm where you are.' : ''}${unverified ? ` ${unverifiedReason(where.locationStatus === 'ok' ? 'poor_accuracy' : where.locationStatus === 'denied' ? 'denied' : where.locationStatus ? 'unavailable' : 'no_location', { accuracyM: where.accuracyM ?? null, maxAccuracyM: wm.maxAccuracyM ?? null })} Until then today waits for HR; it is never assumed to be home.` : ''}`,
    });
    // The month's table below comes from the server: it catches up in the background.
    startRefresh(() => router.refresh());
  };

  // Update my location (1 December 2026): reads the position now, stores the coordinates and applies them at once,
  // so a day waiting for verification is settled on the spot.
  const update = () => start(async () => {
    setNotice(null);
    const where = await locateOnce(15_000, 50);
    const located = where.latitude !== undefined && where.longitude !== undefined;
    // Without a location the update is still sent: from an office network it settles the day (29 December 2026).
    const r = await checkpointAction(where);
    if (!r.ok) { setNotice({ tone: 'danger', text: located ? r.message : unverifiedReason(where.locationStatus === 'denied' ? 'denied' : 'unavailable') }); return; }
    const { zone: z, settled, location } = r.data!;
    if (!location) {
      setNotice({ tone: 'success', text: `Your device could not read its location, but you are on ${z.place?.name ? `the ${z.place.name} network` : 'an office network'}, so you count as ${z.zone === 'office' ? labels.office : labels.remote}.${settled ? ` ${settled === 1 ? 'Your earlier reading' : `${settled} earlier readings`} now count${settled === 1 ? 's' : ''} here, so today no longer waits for verification.` : ''}` });
      router.refresh();
      return;
    }
    // Issue #183: the coordinates, the distance from the nearest office and the reading's accuracy are three separate
    // facts ("within about 1323 m" used to read like a distance from the office).
    const at = `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`;
    const detail = readingSentence(z, location.accuracyM);
    const where2 = z.zone === 'office' ? `You are at ${z.place?.name ?? 'the office'}.` : z.zone === 'remote' ? `You are away from the office (${labels.remote}).` : '';
    setNotice({
      tone: z.zone === 'unverified' ? 'warning' : 'success',
      text: z.zone === 'unverified'
        ? `${z.verification === 'poor_accuracy' ? 'Your location was saved, but it is too vague to tell whether you are at the office or away, so nothing was changed. ' : ''}${detail ? `${detail} ` : ''}${unverifiedReason(z.verification, { accuracyM: where.accuracyM ?? null, maxAccuracyM: wm.maxAccuracyM ?? null })}`
        : `Location updated and applied: ${at}. ${where2}${detail ? ` ${detail}` : ''}${settled ? ` ${settled === 1 ? 'Your earlier reading' : `${settled} earlier readings`} now count${settled === 1 ? 's' : ''} here, so today no longer waits for verification.` : ''}`,
    });
    router.refresh();
  });

  return (
    <section className="wm-rise relative overflow-hidden rounded-2xl border border-border bg-surface" data-testid="work-mode-status" data-state={state ?? 'none'} aria-labelledby="wm-headline">
      <div aria-hidden className={cn('pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-gradient-to-br blur-2xl', theme.ring)} />
      <div className="relative grid gap-5 p-5 sm:p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div className="flex items-start gap-4">
          <div className="relative grid size-14 shrink-0 place-items-center">
            {checkedIn && <span aria-hidden className={cn('wm-ping absolute inset-0 rounded-2xl opacity-40', theme.glow)} />}
            <span className={cn('relative grid size-14 place-items-center rounded-2xl shadow-sm', theme.chip)}><Icon className="size-7" aria-hidden /></span>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-fg-subtle">Today{wm.provisional ? ' · so far' : ''}{wm.override ? ' · corrected by HR' : ''}</p>
            <h2 id="wm-headline" className="mt-0.5 text-xl font-semibold tracking-tight text-fg sm:text-2xl">{headline}</h2>
            <p className="mt-1 text-[0.8125rem] text-fg-muted">{sub}</p>
            {wm.current?.signal && <SignalBadge signal={wm.current.signal} place={wm.current.place} className="mt-1.5 inline-block" />}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          {today.allowed.web && today.dayType !== undefined && (
            <Button size="lg" onClick={() => void punch()} loading={pending} disabled={today.locked || Boolean(saving)} data-testid="wm-punch" className="min-w-40">
              {next === 'in' ? <LogIn className="size-4" /> : <LogOut className="size-4" />} {next === 'in' ? 'Check in' : 'Check out'}
            </Button>
          )}
          {today.punches.length > 0 && (
            <Button size="lg" variant={state === 'pending_verification' ? 'primary' : 'secondary'} onClick={update} loading={pending} data-testid="wm-update-location" title="Capture where you are now (latitude and longitude) and apply it to today"
              className={cn(state === 'pending_verification' && 'wm-attention')}>
              <LocateFixed className="size-4" /> Update my location
            </Button>
          )}
        </div>
      </div>
      <div className="relative grid gap-4 border-t border-border px-5 py-4 sm:px-6">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {state === 'pending_verification' && !notice && (
          <Alert tone="warning" title="Fix it now">Press <b>Update my location</b>. Your current latitude and longitude are captured and applied straight away, and today stops waiting for HR.</Alert>
        )}
        {wm.lastLocation && <LocationStrip loc={wm.lastLocation} tz={tz} />}
        {today.locked && <Alert tone="info">Today is in a period locked for payroll, so checking in is paused. Ask HR if this is unexpected.</Alert>}
        <HoursSplit office={wm.officeMinutes} remote={wm.remoteMinutes} unverified={wm.unverifiedMinutes} labels={labels} />
        {wm.explanation.length > 0 && (
          <details className="text-[0.8125rem] text-fg-muted">
            <summary className="cursor-pointer font-medium text-fg">How today is worked out</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">{wm.explanation.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </details>
        )}
        <p className="flex items-start gap-1.5 text-xs text-fg-subtle">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Your location is read only when you press Check in, Check out or Update my location, never in the background.
          {wm.offices.length > 0 && <span className="inline-flex items-center gap-1"><MapPin className="size-3" aria-hidden /> Your offices: {wm.offices.map((o) => o.name).join(', ')}.</span>}
          {wm.requirement !== 'none' && ` You must ${wm.requirement === 'check_in' ? 'check in' : 'check in and out'} at an office.`}
        </p>
      </div>
    </section>
  );
}

/** The coordinates captured last today, so the person sees exactly what HR and the Super Workspace see. */
function LocationStrip({ loc, tz }: { loc: NonNullable<AttendanceToday['workMode']>['lastLocation'] & object; tz: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-bg-subtle px-3 py-2 text-[0.8125rem]" data-testid="wm-last-location">
      <span className="inline-flex items-center gap-1.5 font-medium text-fg"><MapPin className="size-4 text-accent" aria-hidden />{loc.kind === 'update' ? 'Location updated' : 'Location at punch'} {clock(loc.at, tz)}</span>
      <span className="tabular text-fg">Lat {loc.latitude.toFixed(6)} · Long {loc.longitude.toFixed(6)}</span>
      {loc.accuracyM !== null && (isNetworkGuess(loc.accuracyM)
        ? <span className="font-medium text-warning" data-testid="wm-network-guess">only a rough internet-area guess ({roughDistance(loc.accuracyM)} wide), not used</span>
        : <span className="text-fg-muted">within {roughDistance(loc.accuracyM)}</span>)}
      {loc.place && <span className="text-fg-muted">{loc.place}</span>}
      <a className="font-medium text-accent hover:underline" href={`https://www.google.com/maps?q=${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`} target="_blank" rel="noreferrer">Open map</a>
    </div>
  );
}
