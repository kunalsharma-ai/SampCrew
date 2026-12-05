import { CALENDAR_KIND_INFO, type CalendarDay, type HolidayCalendarView } from '@crew/contracts';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '../src/lib/session';
import { Card, Notice, Screen, Text, useLoad, useTheme } from '../src/ui';
import { Icon, Section, SkeletonCard } from '../src/ui/kit';

const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Consecutive days of the same occasion as one line. */
function runs(days: CalendarDay[]) {
  const out: { start: string; end: string; day: CalendarDay }[] = [];
  for (const d of days) {
    const last = out.at(-1);
    if (last && last.day.name === d.name && last.day.kind === d.kind && between(last.end, d.date) === 1) last.end = d.date;
    else out.push({ start: d.date, end: d.date, day: d });
  }
  return out;
}

/**
 * The holiday calendar on the phone (1 December 2026): the year's festivals, holidays, company events and extra
 * weekend days by month, what comes next and the weekly offs. Everyone sees the same calendar; days are marked in the
 * Web Portal.
 */
export default function Holidays() {
  const { api } = useSession();
  const t = useTheme();
  const [year, setYear] = useState<number | null>(null);
  const { data, error, loading, reload } = useLoad(() => api.get<HolidayCalendarView>(`/holiday-calendar${year ? `?year=${year}` : ''}`), [api, year]);
  const y = data?.year ?? year ?? new Date().getFullYear();
  const special = (data?.days ?? []).filter((d) => d.kind !== 'weekly_off');
  const next = special.find((d) => data && d.date >= data.today) ?? null;
  const months = new Map<string, ReturnType<typeof runs>>();
  for (const r of runs(special)) months.set(r.start.slice(0, 7), [...(months.get(r.start.slice(0, 7)) ?? []), r]);
  return (
    <Screen onRefresh={reload} refreshing={loading && !!data}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <Pressable testID="holidays-prev" accessibilityRole="button" accessibilityLabel="Previous year" onPress={() => setYear(y - 1)} hitSlop={10}><Icon name="chevron-back" size={22} color={t.fg} /></Pressable>
        <Text size={18} weight="800" testID="holidays-year">{String(y)}</Text>
        <Pressable testID="holidays-next" accessibilityRole="button" accessibilityLabel="Next year" onPress={() => setYear(y + 1)} hitSlop={10}><Icon name="chevron-forward" size={22} color={t.fg} /></Pressable>
      </View>
      {error && <Notice tone="danger">{error}</Notice>}
      {!data && loading && <SkeletonCard lines={4} />}
      {data && next && (
        <Card testID="holidays-next-up">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text size={40}>{next.emoji}</Text>
            <View style={{ flex: 1 }}>
              <Text muted size={12} weight="700">NEXT UP</Text>
              <Text size={18} weight="800">{next.name}</Text>
              <Text muted size={13}>{`${fmt(next.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${between(data.today, next.date) === 0 ? 'Today' : between(data.today, next.date) === 1 ? 'Tomorrow' : `in ${between(data.today, next.date)} days`}`}</Text>
            </View>
          </View>
        </Card>
      )}
      {data && (
        <Card>
          <Text weight="700">Weekends</Text>
          <Text muted size={14} testID="holidays-weekly-off">{data.weeklyOffDescription ? `${data.weeklyOffDescription}${data.weeklyOffSource === 'own' ? ' (your own weekly off)' : ''}` : data.weeklyOffs.length ? [...data.weeklyOffs].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]).join(', ') : 'No weekly off'}</Text>
        </Card>
      )}
      {data && special.length === 0 && <Notice tone="info">{`Nothing is marked for ${y} yet.`}</Notice>}
      {[...months.entries()].map(([m, list]) => (
        <View key={m}>
          <Section title={fmt(`${m}-01`, { month: 'long', year: 'numeric' })} />
          <Card testID="holidays-month">
            {list.map((r) => (
              <View key={r.start} testID="holidays-day" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, opacity: data && r.end < data.today ? 0.55 : 1 }}>
                <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${CALENDAR_KIND_INFO[r.day.kind].color}22` }}><Text size={22}>{r.day.emoji}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text weight="700">{r.day.name}</Text>
                  <Text muted size={13}>{`${r.start === r.end ? fmt(r.start, { weekday: 'short', day: 'numeric', month: 'short' }) : `${fmt(r.start, { day: 'numeric', month: 'short' })} to ${fmt(r.end, { day: 'numeric', month: 'short' })}`} · ${CALENDAR_KIND_INFO[r.day.kind].label}`}</Text>
                </View>
              </View>
            ))}
          </Card>
        </View>
      ))}
    </Screen>
  );
}
