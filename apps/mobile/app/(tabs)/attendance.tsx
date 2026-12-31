import { useRouter } from 'expo-router';
import { useState } from 'react';
import { dayPunches, dayView } from '../../src/lib/punch';
import { currentLocation, usePunch } from '../../src/lib/use-punch';
import { PunchCard, useDayView } from '../../src/ui/punch-card';
import { useMobileApp } from '../../src/lib/mobile-app';
import { useSession } from '../../src/lib/session';
import { dayStatus, riskFlag, syncReason } from '../../src/lib/labels';
import type { Today } from '../../src/lib/types';
import { dashboardName, PUNCH_SIGNAL_LABEL, readingSentence, type PunchSignal, type ZoneResult } from '@crew/contracts';
import { Badge, Button, Card, CardTitle, Empty, fmt, ListItem, Notice, Screen, Text, Tile, TileGrid, Title, useLoad, useReloadOnFocus } from '../../src/ui';
import { Icon, IconRow, ModuleGate } from '../../src/ui/kit';
import { View } from 'react-native';
import { ModuleNotices } from '../../src/ui/module-notices';
import { AttendanceMonthCard } from '../../src/ui/attendance-calendar';

const MODE_TONE = { office: 'violet', remote: 'teal', hybrid: 'amber', pending_verification: 'rose' } as const;
/** Marks for the sign a punch was decided by (29 December 2026). */
const signalIcon: Record<PunchSignal, string> = { location: '📍', location_network: '📍📶', network: '📶', device: '🖐', none: '❔' };
const hours = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

export default function AttendanceScreen() {
  return (
    <ModuleGate module="attendance">
      <Attendance />
    </ModuleGate>
  );
}

function Attendance() {
  const { api, me, queue, sync, dismissRefused } = useSession();
  const { has } = useMobileApp();
  const router = useRouter();
  const punchOn = has('attendance.punch');
  const breaksOn = has('attendance.breaks');
  const historyOn = has('attendance.history') || has('attendance.calendar') || has('attendance.summary');
  const teamOn = has('attendance.team');
  const { data: today, error, loading, reload } = useLoad(() => api.get<Today>('/attendance/today'), [api], api.peek<Today>('/attendance/today'));
  useReloadOnFocus(reload);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(null);
  const p = usePunch({ timeZone: today?.timeZone, reload });

  // The day from the sent punches and the ones still on the phone: the card is right offline too.
  const view = useDayView((now) => dayView(dayPunches(today?.punches ?? [], queue.pending), today?.shift ?? null, now, today?.state), [today, queue.pending]);
  const next = view.next;

  const updateLocation = async () => {
    setBusy(true);
    setResult(null);
    try {
      const { fix, status } = await currentLocation();
      if (!fix) {
        // Without a location the update is still sent: on an office network it settles the day (29 December 2026).
        const net = await api.post<{ zone: { zone: string; place: { name: string } | null }; settled: number }>('/attendance/work-mode/checkpoint', { source: 'mobile', locationStatus: status }).catch(() => null);
        if (net) {
          setResult({ tone: 'ok', text: `Your phone did not give a location, but it is on ${net.zone.place?.name ? `the ${net.zone.place.name} network` : 'an office network'}, so you count ${net.zone.zone === 'office' ? 'at the office' : 'away from the office'}.${net.settled ? ` ${net.settled} earlier reading${net.settled === 1 ? '' : 's'} now count${net.settled === 1 ? 's' : ''} here.` : ''}` });
          await reload();
          return;
        }
        setResult({ tone: 'warn', text: 'Your phone did not give a location. Turn on location for SampCrew and press Update my location again.' });
        return;
      }
      const r = await api.post<{ zone: Pick<ZoneResult, 'zone' | 'verification' | 'nearest'> & { place: { name: string } | null }; settled: number }>('/attendance/work-mode/checkpoint', { source: 'mobile', locationStatus: status, latitude: fix.latitude, longitude: fix.longitude, accuracyM: fix.accuracyM, mockLocation: fix.mockLocation });
      const z = r.zone;
      // Issue #183: distance from the nearest office and the reading's accuracy are told apart; a reading too vague to
      // decide says so instead of "away from the office".
      const where = z.zone === 'office' ? `at ${z.place?.name ?? 'the office'}` : z.zone === 'remote' ? 'away from the office' : z.verification === 'poor_accuracy' ? 'too vague to tell office from away' : 'location not verified';
      const detail = readingSentence(z, fix.accuracyM ?? null);
      setResult({ tone: z.zone === 'unverified' ? 'warn' : 'ok', text: `Location updated: ${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)} (${where}).${detail ? ` ${detail}` : ''}${r.settled ? ` ${r.settled} earlier reading${r.settled === 1 ? '' : 's'} now count${r.settled === 1 ? 's' : ''} here.` : ''}${z.verification === 'poor_accuracy' ? ' Move near a window or turn on Wi-Fi and press Update my location again.' : ''}` });
      await reload();
    } catch (e) {
      setResult({ tone: 'danger', text: e instanceof Error ? e.message : 'Could not update your location.' });
    } finally {
      setBusy(false);
    }
  };
  const wm = today?.workMode?.enabled ? today.workMode : null;
  const wmHeadline = wm ? (wm.state === 'pending_verification' ? 'Your location needs one tap: press Update my location'
    : wm.state ? `${next === 'out' || wm.provisional ? "You're" : 'You were'} ${wm.labels[wm.state].replace(/^Work From/i, 'Working From')} today`
      : next === 'out' ? 'You are checked in' : 'Not checked in yet') : '';

  return (
    <Screen onRefresh={async () => { await sync(); await reload(); }} refreshing={loading && !!today}>
      <ModuleNotices category="attendance" label="Attendance" />
      <Title>Attendance</Title>
      {error && <Notice tone="warn">{today ? `Showing what was loaded earlier. ${error}` : error}</Notice>}
      {today || error ? (
        <PunchCard
          view={view}
          timeZone={today?.timeZone}
          shiftName={today?.shift ? `${today.shift.name}, ${today.shift.start} to ${today.shift.end}` : null}
          firstName={me ? dashboardName(me) : undefined}
          breaksOn={breaksOn}
          punchOn={punchOn && (!!today || !!error)}
          busy={p.busy}
          pressed={p.pressed}
          result={p.result ?? result}
          onPunch={(kind, direction) => void p.run(kind, direction)}
          waiting={queue.pending.length}
        />
      ) : null}
      {today && (today.holidayName || (today.day && today.day.status !== 'in_progress' && today.day.status !== 'not_in_yet')) ? (
        <Card testID="today-card">
          <CardTitle right={today.day && <Badge>{dayStatus[today.day.status] ?? today.day.status}</Badge>} help="attendance.today">{fmt.date(today.date)}</CardTitle>
          {today.holidayName ? <Text muted size={14}>{today.holidayName}</Text> : null}
          {today.day?.explanation.map((line) => <Text key={line} size={14} muted>{line}</Text>)}
        </Card>
      ) : null}
      {wm && (
        <Card testID="work-mode-card">
          <CardTitle right={wm.state ? <Badge tone={wm.state === 'pending_verification' ? 'warn' : undefined}>{wm.state === 'pending_verification' ? 'Pending verification' : wm.labels[wm.state]}</Badge> : undefined} help="attendance.work-mode">{wmHeadline}</CardTitle>
          <TileGrid>
            <Tile testID="tile-office" tone={MODE_TONE.office} icon="business" value={hours(wm.officeMinutes)} label="Office hours" hint={wm.places[0] ?? (wm.offices[0]?.name ? `Office: ${wm.offices[0].name}` : undefined)} />
            <Tile testID="tile-remote" tone={MODE_TONE.remote} icon="home" value={hours(wm.remoteMinutes)} label={`${wm.labels.remote} hours`} hint={wm.unverifiedMinutes ? `${hours(wm.unverifiedMinutes)} not verified` : undefined} />
          </TileGrid>
          {(today?.punches.length ?? 0) > 0 && <Button title="Update my location" kind={wm.state === 'pending_verification' ? 'primary' : 'secondary'} onPress={() => void updateLocation()} busy={busy} testID="update-location" />}
          {wm.current?.signal && wm.current.signal in PUNCH_SIGNAL_LABEL && (
            <Text size={13} muted testID="work-mode-signal">{`${signalIcon[wm.current.signal as PunchSignal]} Last reading decided by: ${PUNCH_SIGNAL_LABEL[wm.current.signal as PunchSignal]}${wm.current.place ? ` · ${wm.current.place}` : ''}`}</Text>
          )}
          {wm.lastLocation && (
            <Text size={13} testID="last-location">{`📍 ${wm.lastLocation.kind === 'update' ? 'Location updated' : 'Last reading'} ${fmt.time(wm.lastLocation.at, today?.timeZone)} · ${wm.lastLocation.latitude.toFixed(6)}, ${wm.lastLocation.longitude.toFixed(6)}${wm.lastLocation.place ? ` · ${wm.lastLocation.place}` : ''}`}</Text>
          )}
          <Text muted size={13}>Your location is read only when you punch or press Update my location, never in the background.</Text>
        </Card>
      )}
      {historyOn && <AttendanceMonthCard testID="attendance-calendar" />}
      {(historyOn || teamOn) && (
        <Card>
          {historyOn && <IconRow icon="calendar" tone="violet" title="My attendance" subtitle="Month calendar, history and summary" onPress={() => router.push('/attendance/history')} testID="attendance-history-link" />}
          {teamOn && <IconRow icon="people" tone="teal" title="Team attendance" subtitle="Who is in today" onPress={() => router.push('/attendance/team')} testID="attendance-team-link" />}
        </Card>
      )}
      {queue.pending.length > 0 && (
        <Card testID="queue-card">
          <CardTitle help="attendance.queue">{`Waiting to send (${queue.pending.length})`}</CardTitle>
          <Text muted size={14}>Saved on this phone with the time you punched. SampCrew sends them as soon as you are online.</Text>
          {queue.pending.map((p) => (
            <ListItem key={p.sequence} title={p.purpose === 'break' ? (p.direction === 'out' ? 'Start break' : 'End break') : `Punch ${p.direction ?? ''}`.trim()} subtitle={fmt.dateTime(p.capturedAt)} right={<Badge tone="warn">Not sent yet</Badge>} />
          ))}
          {queue.last?.error && <Text size={13} muted>{queue.last.error.message}</Text>}
          <Button title="Send now" kind="secondary" busy={queue.syncing} onPress={() => void sync().then(() => reload())} testID="sync-button" />
        </Card>
      )}

      {queue.refused.length > 0 && (
        <Card testID="refused-card">
          <CardTitle help="attendance.missing">Not recorded</CardTitle>
          <Text muted size={14}>SampCrew refused these punches. Ask for an attendance correction if you need them on your record.</Text>
          {queue.refused.map((r) => (
            <ListItem
              key={r.sequence}
              title={`${syncReason[r.reason] ?? 'Refused'}: punch ${r.direction ?? ''}`.trim()}
              subtitle={`${fmt.dateTime(r.capturedAt)} · ${r.message}`}
              right={<Button title="Dismiss" kind="secondary" onPress={() => dismissRefused(r.sequence)} />}
            />
          ))}
        </Card>
      )}

      <Card testID="punches-card">
        <CardTitle help="attendance.punches">Today&apos;s timeline</CardTitle>
        {today && today.punches.length === 0 && <Empty>No punches yet today.</Empty>}
        {today?.punches.map((pn) => {
          const isBreak = pn.purpose === 'break';
          const label = isBreak ? (pn.direction === 'out' ? 'Break started' : 'Break ended') : pn.direction === 'in' ? 'In' : 'Out';
          return (
            <View key={pn.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 6 }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: isBreak ? '#fff7ed' : pn.direction === 'in' ? '#ecfdf5' : '#f1f5f9' }}>
                <Icon name={isBreak ? 'cafe' : pn.direction === 'in' ? 'log-in' : 'log-out'} size={16} color={isBreak ? '#c2410c' : pn.direction === 'in' ? '#047857' : '#334155'} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text weight="600">{`${label} at ${fmt.time(pn.at, today.timeZone)}`}</Text>
                <Text size={13} muted>
                  {[pn.source === 'mobile' ? 'Mobile app' : pn.source === 'web' ? 'Web' : pn.source, pn.geofence === 'outside' ? 'outside workplace' : pn.geofence === 'inside' ? 'at workplace' : null,
                    pn.workZone === 'office' ? (pn.workPlace ?? 'office') : pn.workZone === 'remote' ? 'away from office' : pn.workZone === 'unverified' ? 'not verified' : null,
                    pn.signal === 'network' || pn.signal === 'location_network' ? `${signalIcon[pn.signal]} ${PUNCH_SIGNAL_LABEL[pn.signal]}` : null,
                    ...(pn.flags ?? []).map((f) => riskFlag[f] ?? f)]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}

