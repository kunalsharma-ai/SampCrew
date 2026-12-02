import { ATTENDANCE_TONE_INFO, coordText, mapLink, type AttendanceCalendarCell, type AttendanceCalendarMonth, type AttendanceTone } from '@crew/contracts';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useSession } from '../lib/session';
import { alpha } from '../lib/theme';
import { shiftMonth } from './calendar';
import { Card, CardTitle, fmt, Notice, Row, Text, useLoad, useReloadOnFocus, useTheme } from './index';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const hm = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};
const color = (tone: AttendanceTone) => ATTENDANCE_TONE_INFO[tone].color;
const LEGEND: AttendanceTone[] = ['on_time', 'late', 'early_out', 'short_hours', 'excess_break', 'absent', 'leave', 'festival', 'public', 'weekly_off'];

/**
 * The colour-coded attendance month on the phone (1 December 2026), the same as on the web: every day in the colour of
 * how it went (green on time, orange late or early out, yellow short hours, purple too many breaks, red absent), with
 * holidays, festivals and the weekly off set by the Super or HR Workspace. Tapping a day shows check-in, check-out,
 * hours, breaks and the location.
 */
export function AttendanceMonthCard({ testID = 'attendance-calendar', title = 'My calendar', employeeId }: { testID?: string; title?: string; employeeId?: string }) {
  const t = useTheme();
  const { api } = useSession();
  const [month, setMonth] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = [month ? `month=${month}` : null, employeeId ? `employeeId=${employeeId}` : null].filter(Boolean).join('&');
  const { data, error, reload } = useLoad(() => api.get<AttendanceCalendarMonth>(`/attendance/calendar${q ? `?${q}` : ''}`), [api, q]);
  useReloadOnFocus(reload);
  if (!data) return error ? <Notice tone="warn">{error}</Notice> : null;

  const [y, m] = data.month.split('-').map(Number) as [number, number];
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (AttendanceCalendarCell | null)[] = [...Array(lead).fill(null), ...data.days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const s = data.summary;
  const pct = s.targetMinutes ? Math.min(100, Math.round((s.workedMinutes / s.targetMinutes) * 100)) : 0;
  const sel = open ? data.days.find((d) => d.date === open) ?? null : null;
  const tz = data.employee.timeZone;
  const go = (by: number) => { setOpen(null); setMonth(shiftMonth(data.month, by)); };

  return (
    <Card testID={testID}>
      <CardTitle>{title}</CardTitle>
      <Text muted size={13} testID={`${testID}-weekly-off`}>{`🌴 Weekly off: ${data.weeklyOff.description}`}</Text>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => go(-1)} hitSlop={8} style={{ paddingHorizontal: 12, paddingVertical: 6 }}><Text size={18} weight="700" style={{ color: t.accent }}>‹</Text></Pressable>
        <Text weight="700">{fmt.month(data.month)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => go(1)} hitSlop={8} style={{ paddingHorizontal: 12, paddingVertical: 6 }}><Text size={18} weight="700" style={{ color: t.accent }}>›</Text></Pressable>
      </Row>
      <Row style={{ gap: 6, flexWrap: 'wrap' }}>
        <Stat label="Hours" value={`${hm(s.workedMinutes)}`} hint={`${pct}% of ${hm(s.targetMinutes)}`} tone="in_progress" />
        <Stat label="On time" value={String(s.onTimeDays)} tone="on_time" />
        <Stat label="Late" value={String(s.lateDays)} tone="late" />
        <Stat label="Early out" value={String(s.earlyOutDays)} tone="early_out" />
        <Stat label="Breaks" value={String(s.breakCount)} hint={hm(s.breakMinutes)} tone="excess_break" />
        <Stat label="Absent" value={String(s.absentDays)} tone="absent" />
      </Row>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((d, i) => <View key={i} style={{ flex: 1, alignItems: 'center' }}><Text size={12} muted weight="600">{d}</Text></View>)}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={{ flexDirection: 'row', gap: 3 }}>
          {week.map((c, di) => {
            if (!c) return <View key={di} style={{ flex: 1, minHeight: 58 }} />;
            const col = color(c.tone);
            const blank = c.tone === 'upcoming' || c.tone === 'not_joined';
            const isToday = c.date === data.today;
            const emoji = c.off?.emoji ?? c.event?.emoji ?? (blank ? '' : ATTENDANCE_TONE_INFO[c.tone].emoji);
            return (
              <Pressable
                key={c.date}
                testID={`acal-${c.date}`}
                accessibilityRole="button"
                accessibilityLabel={`${fmt.date(c.date)}: ${c.off ? c.off.name : ATTENDANCE_TONE_INFO[c.tone].label}${c.workedMinutes ? `, worked ${hm(c.workedMinutes)}` : ''}`}
                accessibilityState={{ selected: open === c.date }}
                onPress={() => setOpen(open === c.date ? null : c.date)}
                style={{
                  flex: 1, minHeight: 58, borderRadius: 10, padding: 3, gap: 1,
                  backgroundColor: blank ? 'transparent' : alpha(col, 0.16),
                  borderWidth: isToday || open === c.date ? 2 : 1, borderColor: isToday || open === c.date ? t.accent : blank ? t.border : alpha(col, 0.45),
                  borderLeftWidth: blank ? 1 : 4, borderLeftColor: blank ? t.border : col,
                }}
              >
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text size={12} weight={isToday ? '800' : '600'}>{String(Number(c.date.slice(8)))}</Text>
                  {emoji ? <Text size={10}>{emoji}</Text> : null}
                </Row>
                {c.workedMinutes > 0 ? <Text size={10} weight="700" style={{ color: col }}>{hm(c.workedMinutes)}</Text>
                  : c.off ? <Text size={9} muted numberOfLines={2}>{c.off.name}</Text>
                    : c.tone === 'leave' ? <Text size={9} muted numberOfLines={1}>{c.leaveName ?? 'Leave'}</Text> : null}
                {c.breakCount > 0 && <Text size={9} muted>{`☕${c.breakCount}`}</Text>}
              </Pressable>
            );
          })}
        </View>
      ))}
      {sel && <DayDetail c={sel} tz={tz} testID={`${testID}-day`} />}
      <Row style={{ flexWrap: 'wrap', gap: 8 }}>
        {LEGEND.map((k) => (
          <Row key={k} style={{ gap: 4, alignItems: 'center' }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color(k) }} />
            <Text size={11} muted>{ATTENDANCE_TONE_INFO[k].label}</Text>
          </Row>
        ))}
      </Row>
    </Card>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: AttendanceTone }) {
  const t = useTheme();
  const c = color(tone);
  return (
    <View style={{ flexGrow: 1, flexBasis: '30%', borderRadius: 12, padding: 8, backgroundColor: alpha(c, 0.1), borderWidth: 1, borderColor: alpha(c, 0.3) }}>
      <Row style={{ gap: 4, alignItems: 'center' }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c }} /><Text size={11} muted weight="600">{label}</Text></Row>
      <Text size={17} weight="800" style={{ color: t.fg }}>{value}</Text>
      {hint ? <Text size={10} muted>{hint}</Text> : null}
    </View>
  );
}

function DayDetail({ c, tz, testID }: { c: AttendanceCalendarCell; tz: string; testID: string }) {
  const t = useTheme();
  const info = ATTENDANCE_TONE_INFO[c.tone];
  const line = (k: string, v: string) => (
    <Row style={{ justifyContent: 'space-between' }}><Text muted size={13}>{k}</Text><Text size={13} weight="600">{v}</Text></Row>
  );
  return (
    <View testID={testID} style={{ gap: 4, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: alpha(info.color, 0.5), backgroundColor: alpha(info.color, 0.08) }}>
      <Text weight="700">{`${c.off?.emoji ?? info.emoji} ${new Date(`${c.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`}</Text>
      <Text size={13} style={{ color: info.color }} weight="600">{c.off ? c.off.name : c.tone === 'leave' ? (c.leaveName ?? 'Leave') : info.label}</Text>
      {c.shift && line('Shift', `${c.shift.code} ${c.shift.start}–${c.shift.end}`)}
      {c.firstIn && line('Check-in', `${fmt.time(c.firstIn, tz)}${c.lateMinutes ? ` · ${hm(c.lateMinutes)} late` : ''}`)}
      {c.firstIn && line('Check-out', c.lastOut ? `${fmt.time(c.lastOut, tz)}${c.earlyLeaveMinutes ? ` · ${hm(c.earlyLeaveMinutes)} early` : ''}` : 'Still working')}
      {(c.workedMinutes > 0 || c.targetMinutes > 0) && line('Hours', `${hm(c.workedMinutes)} of ${hm(c.targetMinutes)}`)}
      {c.firstIn && line('Breaks', c.breakCount ? `${c.breakCount} · ${hm(c.breakMinutes)} (allowed ${hm(c.maxBreakMinutes)})` : 'None')}
      {c.location && (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(mapLink(c.location!.latitude, c.location!.longitude))}>
          <Text size={13} style={{ color: t.accent }}>{`📍 ${coordText(c.location.latitude, c.location.longitude)} · open map`}</Text>
        </Pressable>
      )}
      {c.event && <Text size={13}>{`${c.event.emoji} ${c.event.name}`}</Text>}
    </View>
  );
}
