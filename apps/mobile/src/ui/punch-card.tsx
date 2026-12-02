import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { breaksSentence, type DayView, mins, punchActions, stateHeadline, stopwatch } from '../lib/punch';
import { alpha } from '../lib/theme';
import { gradient, glow, HelpTip, Notice, Text, useTheme } from './index';
import { Icon } from './kit';
import { ScaledText } from './scaled';

/** The colours of each state of the day: a fresh start, at work, on a break, done. */
const STATE_COLORS = {
  not_started: ['#4f46e5', '#7c3aed'],
  working: ['#047857', '#0f766e'],
  on_break: ['#c2410c', '#b45309'],
  checked_out: ['#334155', '#1e293b'],
} as const;
const STATE_ICON = { not_started: 'finger-print', working: 'log-out-outline', on_break: 'cafe', checked_out: 'refresh' } as const;
const STATE_LABEL = { not_started: 'Not checked in', working: 'Working', on_break: 'On a break', checked_out: 'Checked out' } as const;

/** The time now, updated every `ms` (only the small parts that show it re-draw, not the whole screen). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** The clock in the company's time zone, ticking each second. */
const LiveClock = memo(function LiveClock({ timeZone, small }: { timeZone?: string; small?: boolean }) {
  const now = useNow(1000);
  let time = '';
  let date = '';
  try {
    time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }).format(now);
    date = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(now);
  } catch {
    time = new Date(now).toLocaleTimeString();
  }
  return (
    <View style={{ minWidth: 0, flex: 1 }}>
      <ScaledText testID="punch-clock" style={{ color: '#ffffff', fontSize: small ? 21 : 26, fontWeight: '800', letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}>{time}</ScaledText>
      <ScaledText style={{ color: 'rgba(255,255,255,0.88)', fontSize: 13 }} numberOfLines={1}>{date}</ScaledText>
    </View>
  );
});

/** A running stopwatch from a start time (the working stretch or the break). */
const Since = memo(function Since({ since, testID }: { since: string; testID?: string }) {
  const now = useNow(1000);
  return <ScaledText testID={testID} style={{ color: '#ffffff', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{stopwatch(now - Date.parse(since))}</ScaledText>;
});

/** A ring of dots around the button that fills as the shift is worked (plain views: draws the same on every phone). */
const ProgressRing = memo(function ProgressRing({ size, progress, color }: { size: number; progress: number; color: string }) {
  const n = 48;
  const r = size / 2 - 5;
  const lit = Math.round(progress * n);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const on = i < lit;
        const d = on ? 6 : 4;
        return <View key={i} style={{ position: 'absolute', left: size / 2 + r * Math.cos(a) - d / 2, top: size / 2 + r * Math.sin(a) - d / 2, width: d, height: d, borderRadius: d, backgroundColor: on ? color : 'rgba(255,255,255,0.28)' }} />;
      })}
    </View>
  );
});

export type PunchResult = { tone: 'ok' | 'warn' | 'danger'; text: string } | null;

/**
 * Check in, breaks and check out on one card (1 December 2026, Kunal: "designed very attractively, which can access by
 * each and everyone"). The card takes the colour of the day's state, shows the live clock, a big round button
 * ringed by the shift's progress, the running timer, a smaller button for the break, and what the day holds so far:
 * checked in at, worked, breaks. Checking out asks once more, so a stray tap does not end the day.
 */
export function PunchCard({ view, timeZone, shiftName, firstName, breaksOn, punchOn, busy, pressed, result, onPunch, waiting, testID = 'punch-card' }: {
  view: DayView;
  timeZone?: string;
  shiftName?: string | null;
  firstName?: string;
  breaksOn: boolean;
  punchOn: boolean;
  busy: boolean;
  /** The punch being recorded right now (shown at once, before the location and the server answer). */
  pressed: { kind: 'work' | 'break'; direction: 'in' | 'out' } | null;
  result: PunchResult;
  onPunch: (kind: 'work' | 'break', direction: 'in' | 'out') => void;
  /** Punches still on the phone. */
  waiting: number;
  testID?: string;
}) {
  const t = useTheme();
  // Test ids of the parts: plain on the Attendance card, prefixed on another (Home keeps its card mounted too).
  const id = (part: string) => (testID === 'punch-card' ? part : `${testID}-${part}`);
  const { width } = useWindowDimensions();
  const [confirmOut, setConfirmOut] = useState(false);
  const state = view.state;
  const [c1, c2] = STATE_COLORS[state];
  const actions = punchActions(state, breaksOn);
  const button = width < 360 ? 132 : width < 400 ? 150 : 164;
  const ring = button + 34;

  // A soft pulse around the button while it waits for the first check-in of the day.
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let stop = false;
    let a: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (stop || reduced || state !== 'not_started') return;
      a = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: Platform.OS !== 'web' }),
      ]));
      a.start();
    });
    return () => {
      stop = true;
      a?.stop();
    };
  }, [state, pulse]);

  useEffect(() => setConfirmOut(false), [state]);

  const press = (kind: 'work' | 'break', direction: 'in' | 'out') => {
    if (kind === 'work' && direction === 'out' && !confirmOut) return setConfirmOut(true);
    setConfirmOut(false);
    onPunch(kind, direction);
  };
  const mainLabel = pressed ? (pressed.kind === 'break' ? (pressed.direction === 'out' ? 'Starting break…' : 'Ending break…') : pressed.direction === 'in' ? 'Checking in…' : 'Checking out…') : actions.main.label;

  return (
    <View testID={testID} style={[{ borderRadius: Math.max(20, t.radius), padding: 16, gap: 14, overflow: 'hidden' }, gradient(`linear-gradient(145deg, ${c1}, ${c2})`, c1), glow(c1, 0.5, 14, 30)]}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -60, top: -60, width: 200, height: 200, borderRadius: 100, borderWidth: 26, borderColor: 'rgba(255,255,255,0.07)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: -40, bottom: -70, width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(255,255,255,0.05)' }} />

      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <LiveClock timeZone={timeZone} small={width < 400} />
        <View style={{ alignItems: 'flex-end', gap: 8, flexShrink: 0, maxWidth: '48%' }}>
          <View testID={id('punch-state')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: state === 'working' ? '#86efac' : state === 'on_break' ? '#fde68a' : state === 'checked_out' ? '#cbd5e1' : '#c4b5fd' }} />
            <ScaledText style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{STATE_LABEL[state]}</ScaledText>
          </View>
          <View style={{ backgroundColor: '#ffffff', borderRadius: 13, padding: 2 }}>
            <HelpTip help="punch.card" />
          </View>
        </View>
      </View>

      <ScaledText accessibilityRole="header" style={{ color: '#ffffff', fontSize: width < 360 ? 18 : 20, fontWeight: '800' }} numberOfLines={2} testID={id('punch-headline')}>{stateHeadline(state, firstName)}</ScaledText>

      <View style={{ alignItems: 'center', justifyContent: 'center', height: ring, marginVertical: 2 }}>
        <ProgressRing size={ring} progress={view.progress} color="#ffffff" />
        {state === 'not_started' && (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', width: button, height: button, borderRadius: button / 2, borderWidth: 3, borderColor: 'rgba(255,255,255,0.6)', opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] }) }] }} />
        )}
        <Pressable
          testID={id('punch-button')}
          accessibilityRole="button"
          accessibilityLabel={mainLabel}
          accessibilityState={{ disabled: !punchOn || busy, busy }}
          disabled={!punchOn || busy}
          onPress={() => press(actions.main.kind, actions.main.direction)}
          style={({ pressed: down }) => [{ width: button, height: button, borderRadius: button / 2, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: '#ffffff', transform: [{ scale: down ? 0.95 : 1 }], opacity: !punchOn ? 0.55 : 1, paddingHorizontal: 10 }, glow('#000000', 0.35, 10, 26)]}
        >
          <Icon name={pressed ? 'hourglass-outline' : STATE_ICON[state]} size={Math.round(button * 0.24)} color={c1} />
          <ScaledText style={{ color: c1, fontSize: button < 140 ? 15 : 17, fontWeight: '800', textAlign: 'center' }} numberOfLines={2}>{mainLabel}</ScaledText>
          {view.workingSince && state === 'working' ? <ScaledText style={{ color: alpha(c1, 0.8), fontSize: 12, fontWeight: '600' }}>{`${Math.round(view.progress * 100)}% of shift`}</ScaledText> : null}
        </Pressable>
      </View>

      {state === 'working' && view.workingSince ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <ScaledText style={{ color: 'rgba(255,255,255,0.9)', fontSize: 14 }}>Working for</ScaledText>
          <Since since={view.workingSince} testID={id('working-timer')} />
        </View>
      ) : null}
      {state === 'on_break' && view.breakSince ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <ScaledText style={{ color: 'rgba(255,255,255,0.9)', fontSize: 14 }}>{`Break ${view.breaks.length} running`}</ScaledText>
          <Since since={view.breakSince} testID={id('break-timer')} />
        </View>
      ) : null}

      {confirmOut && (
        <View testID={id('punch-confirm-box')} accessibilityRole="alert" style={{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 14, padding: 12, gap: 10 }}>
          <ScaledText style={{ color: '#ffffff', fontSize: 15, fontWeight: '700' }}>{view.shiftDone ? 'Check out for today?' : `Check out now? ${mins(view.shiftMinutes - view.workedMinutes)} of your shift is left.`}</ScaledText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <PillButton grow label="Yes, check out" icon="log-out-outline" solid color={c1} onPress={() => press('work', 'out')} testID={id('punch-confirm')} />
            <PillButton grow label="Not yet" icon="close" onPress={() => setConfirmOut(false)} testID={id('punch-cancel')} />
          </View>
        </View>
      )}

      {actions.side && !confirmOut && punchOn && (
        <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
          <PillButton
            label={actions.side.label}
            icon={actions.side.kind === 'break' ? 'cafe-outline' : 'log-out-outline'}
            onPress={() => press(actions.side!.kind, actions.side!.direction)}
            disabled={busy}
            testID={id(actions.side.kind === 'break' ? 'break-button' : 'punch-out-from-break')}
          />
        </View>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Stat icon="log-in-outline" label="In at" value={view.firstIn ? fmtTime(view.firstIn, timeZone) : '--:--'} testID={id('stat-in')} />
        <Stat icon="time-outline" label="Worked" value={mins(view.workedMinutes)} testID={id('stat-worked')} />
        <Stat icon="cafe-outline" label={view.breaks.length === 1 ? 'Break' : 'Breaks'} value={`${view.breaks.length} · ${mins(view.breakMinutes)}`} testID={id('stat-breaks')} />
      </View>

      <View style={{ gap: 6 }} accessible accessibilityLabel={`Shift: ${view.shiftDone ? `${view.shiftLabel} completed` : `${mins(view.workedMinutes)} of your ${view.shiftLabel}`}`}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
          <ScaledText style={{ color: '#ffffff', fontSize: 14, fontWeight: '700', flexShrink: 1 }} testID={id('shift-line')}>
            {view.shiftDone ? `${view.shiftLabel.replace(' shift', '')} shift completed` : `${mins(view.workedMinutes)} of your ${view.shiftLabel}`}
          </ScaledText>
          <ScaledText style={{ color: 'rgba(255,255,255,0.88)', fontSize: 13 }}>{shiftName ?? 'No shift planned'}</ScaledText>
        </View>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(view.progress * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: '#ffffff' }} />
        </View>
        <ScaledText style={{ color: '#ffffff', fontSize: 14, fontWeight: '700' }} testID={id('breaks-sentence')}>{breaksSentence(view.breaks)}</ScaledText>
      </View>

      {waiting > 0 && <Notice tone="warn" testID={id('punch-waiting')}>{`${waiting} punch${waiting === 1 ? '' : 'es'} saved on this phone, sent when you are online.`}</Notice>}
      {result && <Notice tone={result.tone} testID={id('punch-result')}>{result.text}</Notice>}
      {!punchOn && <Text size={13} style={{ color: '#ffffff' }}>Your company records attendance another way (for example a biometric device), so check-in is not available in the app.</Text>}
    </View>
  );
}

function fmtTime(iso: string, timeZone?: string) {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone });
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

function Stat({ icon, label, value, testID }: { icon: string; label: string; value: string; testID?: string }) {
  return (
    <View testID={testID} style={{ flexGrow: 1, flexBasis: 88, minWidth: 0, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 10, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Icon name={icon} size={13} color="rgba(255,255,255,0.9)" />
        <ScaledText style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12 }} numberOfLines={1}>{label}</ScaledText>
      </View>
      <ScaledText style={{ color: '#ffffff', fontSize: 16, fontWeight: '800' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</ScaledText>
    </View>
  );
}

function PillButton({ label, icon, onPress, solid, color, disabled, grow, testID }: { label: string; icon: string; onPress: () => void; solid?: boolean; color?: string; disabled?: boolean; grow?: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: solid ? '#ffffff' : 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', opacity: disabled ? 0.5 : pressed ? 0.8 : 1, ...(grow ? { flexGrow: 1, flexBasis: 120 } : { flexShrink: 1 }) })}
    >
      <Icon name={icon} size={18} color={solid ? color : '#ffffff'} />
      <ScaledText style={{ color: solid ? color : '#ffffff', fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' }}>{label}</ScaledText>
    </Pressable>
  );
}

/** The day for the card, recomputed each half minute so the worked time and the shift ring move on their own. */
export function useDayView(compute: (now: number) => DayView, deps: unknown[]): DayView {
  const now = useNow(30_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => compute(now), [now, ...deps]);
}
