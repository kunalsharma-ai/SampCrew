import { CHECK_IN_REMINDER_SNOOZE_MINUTES, minutesLabel, type CheckInReminder, type CompOffEligibleDay } from '@crew/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, View } from 'react-native';
import { kv } from '../lib/storage';
import { useSession } from '../lib/session';
import { usePunch } from '../lib/use-punch';
import { alpha } from '../lib/theme';
import { Button, Choice, errorText, Field, fmt, Notice, Text, useTheme } from './index';

const SNOOZE_MS = CHECK_IN_REMINDER_SNOOZE_MINUTES * 60_000;
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

/** Browser automation (the end-to-end suites on the web preview) gets no pop-ups unless a test asks for them. */
function automated() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try { return localStorage.getItem('crew-reminders') !== 'on'; } catch { return true; }
}

/**
 * The Home pop-ups on the phone (3 December 2026), the same as the web dashboard's: "You have not checked in yet" in
 * the first 30 minutes of the shift without a check-in (issue #139), then "Apply for comp-off" for a weekly off or holiday the person worked.
 */
export function DashboardReminders({ attendance, leave, timeZone, onChanged }: { attendance: boolean; leave: boolean; timeZone?: string; onChanged: () => unknown }) {
  const { api } = useSession();
  const t = useTheme();
  const [checkIn, setCheckIn] = useState<CheckInReminder | null>(null);
  const [days, setDays] = useState<CompOffEligibleDay[]>([]);
  const [showCompOff, setShowCompOff] = useState(false);

  const load = useCallback(async () => {
    if (!attendance || automated()) return;
    const [c, o] = await Promise.all([
      api.get<{ reminder: CheckInReminder | null }>('/attendance/check-in-reminder').catch(() => null),
      leave ? api.get<{ available: boolean; days: CompOffEligibleDay[] }>('/leave/comp-off/eligible').catch(() => null) : null,
    ]);
    const r = c?.reminder ?? null;
    const snoozed = r ? Number((await kv.get(`crew.checkin-snooze.${r.date}`)) ?? 0) : 0;
    const skipped = new Set(((await kv.get('crew.compoff-skip')) ?? '').split(',').filter(Boolean));
    const offered = (o?.available ? o.days : []).filter((d) => !skipped.has(d.workDate));
    const asked = (await kv.get('crew.compoff-asked')) === offered.map((d) => d.workDate).join(',');
    // Only inside the first 30 minutes of the shift (issue #139).
    const showCheck = r && Date.now() > snoozed && (!r.until || Date.now() < Date.parse(r.until)) ? r : null;
    setCheckIn(showCheck);
    setDays(offered);
    setShowCompOff(!showCheck && offered.length > 0 && !asked);
  }, [api, attendance, leave]);
  useEffect(() => { void load(); }, [load]);

  const closeCheckIn = (snooze: boolean) => {
    if (snooze && checkIn) void kv.set(`crew.checkin-snooze.${checkIn.date}`, String(Date.now() + SNOOZE_MS));
    setCheckIn(null);
    if (days.length) setShowCompOff(true);
  };
  const closeCompOff = () => {
    void kv.set('crew.compoff-asked', days.map((d) => d.workDate).join(','));
    setShowCompOff(false);
  };

  const sheet = { backgroundColor: t.card, borderRadius: t.neon ? 20 : 14, borderWidth: 1, borderColor: t.neon ? alpha(t.accent, 0.25) : t.border, padding: 18, gap: 12 } as const;
  return (
    <>
      <Modal visible={checkIn !== null} transparent animationType="fade" onRequestClose={() => closeCheckIn(true)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          {checkIn && <CheckInSheet reminder={checkIn} style={sheet} timeZone={timeZone} onDone={() => { closeCheckIn(false); void onChanged(); }} onLater={() => closeCheckIn(true)} />}
        </View>
      </Modal>
      <Modal visible={showCompOff && days.length > 0} transparent animationType="fade" onRequestClose={closeCompOff}>
        <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          {days[0] && <CompOffSheet key={days[0].workDate} day={days[0]} more={days.length - 1} style={sheet} timeZone={timeZone}
            onLater={closeCompOff}
            onDone={(skip) => {
              const date = days[0]!.workDate;
              if (skip) void kv.get('crew.compoff-skip').then((v) => kv.set('crew.compoff-skip', [...new Set([...(v ?? '').split(',').filter(Boolean), date])].join(',')));
              const rest = days.slice(1);
              setDays(rest);
              if (!rest.length) setShowCompOff(false);
              if (!skip) void onChanged();
            }} />}
        </View>
      </Modal>
    </>
  );
}

function CheckInSheet({ reminder, style, timeZone, onDone, onLater }: { reminder: CheckInReminder; style: object; timeZone?: string; onDone: () => void; onLater: () => void }) {
  const p = usePunch({ timeZone, reload: () => undefined });
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent || !p.result) return;
    if (p.result.tone !== 'danger') setTimeout(onDone, 1000);
  }, [sent, p.result, onDone]);
  return (
    <View testID="checkin-reminder" role="dialog" aria-modal accessibilityViewIsModal style={style}>
      <Text size={18} weight="700" accessibilityRole="header">You have not checked in yet</Text>
      <Text muted size={14}>{`Your ${reminder.shiftName} shift started at ${reminder.startsAt}, ${minutesLabel(reminder.minutesPast)} ago. ${reminder.late ? 'Checking in now still counts as late.' : 'Check in now so your day counts as present.'}`}</Text>
      {p.result ? <Notice tone={p.result.tone === 'danger' ? 'danger' : 'ok'}>{p.result.text}</Notice> : null}
      <Button testID="checkin-reminder-checkin" title="Check in now" busy={p.busy} onPress={() => { setSent(true); void p.run('work', 'in'); }} />
      <Button testID="checkin-reminder-later" kind="secondary" title={`Remind me in ${CHECK_IN_REMINDER_SNOOZE_MINUTES} minutes`} onPress={onLater} />
    </View>
  );
}

function CompOffSheet({ day, more, style, timeZone, onDone, onLater }: { day: CompOffEligibleDay; more: number; style: object; timeZone?: string; onDone: (skip: boolean) => void; onLater: () => void }) {
  const { api } = useSession();
  const [amount, setAmount] = useState<'1' | '0.5'>(day.suggestedDays);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const what = day.dayKind === 'holiday' ? `a holiday (${day.label})` : `your weekly off (${day.label})`;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/leave/comp-off', { workDate: day.workDate, days: amount, reason: reason.trim() }, `compoff-${day.workDate}-${Date.now()}`);
      onDone(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View testID="compoff-reminder" role="dialog" aria-modal accessibilityViewIsModal style={style}>
      <Text size={18} weight="700" accessibilityRole="header">Apply for comp-off</Text>
      <Text muted size={14}>{`You checked in on ${fmt.date(day.workDate)}, ${what}${day.firstIn ? ` (in ${fmt.time(day.firstIn, timeZone)}, ${hm(day.workedMinutes)} worked)` : ''}. Your manager or HR approves it.`}</Text>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Choice label="Comp-off" value={amount} onChange={setAmount} options={[{ value: '1', label: '1 day' }, { value: '0.5', label: 'Half a day' }]} />
      <Field testID="compoff-reminder-reason" label="What you worked on" required value={reason} onChangeText={setReason} multiline maxLength={500} />
      <Button testID="compoff-reminder-apply" title="Send for approval" busy={busy} disabled={reason.trim().length < 5} onPress={() => void send()} />
      <Button testID="compoff-reminder-later" kind="secondary" title={more ? `Not now (${more} more day${more > 1 ? 's' : ''})` : 'Not now'} onPress={onLater} />
      <Button testID="compoff-reminder-skip" kind="secondary" title="Don't ask for this day" onPress={() => onDone(true)} />
    </View>
  );
}
