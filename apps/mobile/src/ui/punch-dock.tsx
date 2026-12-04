import { memo, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { type DayView, mins, stopwatch } from '../lib/punch';
import { gradient, glow, useTheme } from './index';
import { Icon } from './kit';
import type { PunchResult } from './punch-card';
import { useNow } from './punch-card';
import { ScaledText } from './scaled';

/**
 * Check in, check out and breaks at the very top of Home, one tap each, without scrolling (Kunal, 4 December 2026:
 * "I want a check-in, check-out button at my home page ... single click ... and it shows that I'm logged in or not").
 *
 * The dock takes the colour of the day's state, says it in words with a live dot (Not checked in, Working, On a break,
 * Day done), runs the timer of the stretch, and has two big buttons: the day (Check in / Check out) and the break
 * (Start break / End break). Every punch has its own sound and a short burst of light. Checking out before the shift
 * is complete asks for a second tap on the same button (within 4 seconds), so a stray tap does not end the day.
 */
const STATE = {
  not_started: { colors: ['#4f46e5', '#7c3aed', '#a21caf'], label: 'Not checked in', dot: '#c4b5fd', icon: 'finger-print' },
  working: { colors: ['#047857', '#0f766e', '#0e7490'], label: 'Working', dot: '#86efac', icon: 'briefcase' },
  on_break: { colors: ['#c2410c', '#b45309', '#a16207'], label: 'On a break', dot: '#fde68a', icon: 'cafe' },
  checked_out: { colors: ['#334155', '#1e293b', '#312e81'], label: 'Day done', dot: '#cbd5e1', icon: 'moon' },
} as const;

const native = Platform.OS !== 'web';

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduced(v)).catch(() => undefined);
    return () => void (alive = false);
  }, []);
  return reduced;
}

const Clock = memo(function Clock({ timeZone }: { timeZone?: string }) {
  const now = useNow(1000);
  let time = '';
  try {
    time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }).format(now);
  } catch {
    time = new Date(now).toLocaleTimeString();
  }
  return <ScaledText testID="dock-clock" style={{ color: '#fff', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], opacity: 0.92 }} numberOfLines={1}>{time}</ScaledText>;
});

const Timer = memo(function Timer({ since, testID }: { since: string; testID?: string }) {
  const now = useNow(1000);
  return <ScaledText testID={testID} style={{ color: '#fff', fontSize: 30, fontWeight: '900', letterSpacing: -0.5, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{stopwatch(now - Date.parse(since))}</ScaledText>;
});

/** The live dot: a soft halo that breathes while the day is running. */
function LiveDot({ color, run }: { color: string; run: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!run) return v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: native }));
    a.start();
    return () => a.stop();
  }, [run, v]);
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: color, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }} />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

/** A burst of light from the middle of the dock after a punch is recorded. */
function Burst({ trigger, color }: { trigger: number; color: string }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!trigger) return;
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [trigger, v]);
  const n = 14;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: '50%', top: '55%', width: 0, height: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ position: 'absolute', left: -60, top: -60, width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: '#fff', opacity: v.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.8, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 2.4] }) }] }} />
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const d = 70 + (i % 3) * 22;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute', left: -4, top: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: i % 2 ? '#fff' : color,
              opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 1, 0] }),
              transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * d] }) }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * d] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1.2, 0.4] }) }],
            }}
          />
        );
      })}
    </View>
  );
}

type Act = { kind: 'work' | 'break'; direction: 'in' | 'out'; label: string; icon: string } | null;

/** The two buttons for a state: the day's punch and the break's (null when a button does nothing now). */
export function dockActions(state: DayView['state'], breaksOn: boolean): { day: Act; brk: Act } {
  switch (state) {
    case 'working':
      return { day: { kind: 'work', direction: 'out', label: 'Check out', icon: 'log-out-outline' }, brk: breaksOn ? { kind: 'break', direction: 'out', label: 'Start break', icon: 'cafe-outline' } : null };
    case 'on_break':
      return { day: { kind: 'work', direction: 'out', label: 'Check out', icon: 'log-out-outline' }, brk: { kind: 'break', direction: 'in', label: 'End break', icon: 'play-circle-outline' } };
    case 'checked_out':
      return { day: { kind: 'work', direction: 'in', label: 'Check in again', icon: 'log-in-outline' }, brk: null };
    default:
      return { day: { kind: 'work', direction: 'in', label: 'Check in', icon: 'finger-print' }, brk: null };
  }
}

export function PunchDock({ view, timeZone, breaksOn, punchOn, busy, pressed, result, done, onPunch, waiting, testID = 'home-punch-card' }: {
  view: DayView;
  timeZone?: string;
  breaksOn: boolean;
  punchOn: boolean;
  busy: boolean;
  pressed: { kind: 'work' | 'break'; direction: 'in' | 'out' } | null;
  result: PunchResult;
  done: { n: number } | null;
  onPunch: (kind: 'work' | 'break', direction: 'in' | 'out') => void;
  waiting: number;
  testID?: string;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const small = width < 360;
  const s = STATE[view.state];
  const { day, brk } = dockActions(view.state, breaksOn);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [view.state]);
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(false), 4000);
    return () => clearTimeout(timer);
  }, [confirm]);

  // The dock slides in when Home opens, and its colour cross-fades when the state changes.
  const enter = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 8, tension: 60, useNativeDriver: native }).start();
  }, [enter]);
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!done?.n) return;
    pop.setValue(0.94);
    Animated.spring(pop, { toValue: 1, friction: 3, tension: 120, useNativeDriver: native }).start();
  }, [done?.n, pop]);

  const press = (a: NonNullable<Act>) => {
    if (a.kind === 'work' && a.direction === 'out' && !view.shiftDone && !confirm) return setConfirm(true);
    setConfirm(false);
    onPunch(a.kind, a.direction);
  };
  const pressing = (a: Act) => Boolean(a && pressed && pressed.kind === a.kind && pressed.direction === a.direction);
  const label = (a: NonNullable<Act>) =>
    pressing(a) ? (a.kind === 'break' ? (a.direction === 'out' ? 'Starting…' : 'Ending…') : a.direction === 'in' ? 'Checking in…' : 'Checking out…') : a.kind === 'work' && a.direction === 'out' && confirm ? 'Tap again to check out' : a.label;

  const headline =
    view.state === 'working' ? 'Working for' : view.state === 'on_break' ? `Break ${view.breaks.length} running` : view.state === 'checked_out' ? `Worked ${mins(view.workedMinutes)} today` : 'Ready to start your day?';

  const big = (a: NonNullable<Act>, primary: boolean, id: string) => (
    <Pressable
      key={id}
      testID={`${testID}-${id}`}
      accessibilityRole="button"
      accessibilityLabel={label(a)}
      accessibilityState={{ disabled: !punchOn || busy, busy: pressing(a) }}
      disabled={!punchOn || busy}
      onPress={() => press(a)}
      style={({ pressed: down }) => [
        { flex: 1, minWidth: 0, minHeight: small ? 54 : 60, borderRadius: 18, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, transform: [{ scale: down ? 0.96 : 1 }], opacity: !punchOn ? 0.55 : busy && !pressing(a) ? 0.7 : 1 },
        primary ? [{ backgroundColor: '#fff' }, glow('#000000', 0.3, 8, 20)] : { backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)' },
        a.kind === 'work' && a.direction === 'out' && confirm ? { backgroundColor: '#fee2e2' } : null,
      ]}
    >
      <Icon name={pressing(a) ? 'hourglass-outline' : a.icon} size={small ? 20 : 22} color={primary ? (confirm && a.kind === 'work' ? '#b91c1c' : s.colors[0]) : '#fff'} />
      <ScaledText style={{ color: primary ? (confirm && a.kind === 'work' ? '#b91c1c' : s.colors[0]) : '#fff', fontSize: small ? 15 : 16, fontWeight: '800', flexShrink: 1, textAlign: 'center' }} numberOfLines={2}>{label(a)}</ScaledText>
    </Pressable>
  );

  // The break button is the main one while on a break (ending it is what the person will do next).
  const dayPrimary = view.state !== 'on_break';
  return (
    <Animated.View
      testID={testID}
      accessibilityLabel={`Attendance: ${s.label}`}
      style={[
        { borderRadius: Math.max(24, t.radius), padding: small ? 14 : 16, gap: 12, overflow: 'hidden' },
        gradient(`linear-gradient(135deg, ${s.colors[0]}, ${s.colors[1]} 60%, ${s.colors[2]})`, s.colors[0]),
        glow(s.colors[0], 0.55, 14, 32),
        { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }, { scale: pop }] } as never,
      ]}
    >
      <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 24, borderColor: 'rgba(255,255,255,0.08)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: -40, bottom: -80, width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(255,255,255,0.06)' }} />
      <Burst trigger={reduced ? 0 : done?.n ?? 0} color={s.dot} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View testID={`${testID}-punch-state`} accessibilityRole="text" accessibilityLabel={s.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, flexShrink: 1 }}>
          <LiveDot color={s.dot} run={!reduced && (view.state === 'working' || view.state === 'on_break')} />
          <ScaledText style={{ color: '#fff', fontSize: 12.5, fontWeight: '800', letterSpacing: 0.3 }} numberOfLines={1}>{s.label.toUpperCase()}</ScaledText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          <Icon name="time-outline" size={14} color="rgba(255,255,255,0.9)" />
          <Clock timeZone={timeZone} />
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: small ? 46 : 52, height: small ? 46 : 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
          <Icon name={s.icon} size={small ? 24 : 26} color="#fff" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ScaledText testID={`${testID}-punch-headline`} style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13.5, fontWeight: '700' }} numberOfLines={1}>{headline}</ScaledText>
          {view.state === 'working' && view.workingSince ? (
            <Timer since={view.workingSince} testID={`${testID}-working-timer`} />
          ) : view.state === 'on_break' && view.breakSince ? (
            <Timer since={view.breakSince} testID={`${testID}-break-timer`} />
          ) : (
            <ScaledText style={{ color: '#fff', fontSize: small ? 20 : 22, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit>
              {view.state === 'checked_out' ? 'See you tomorrow 👋' : 'One tap to check in'}
            </ScaledText>
          )}
        </View>
      </View>

      <View accessible accessibilityLabel={`Shift: ${mins(view.workedMinutes)} of your ${view.shiftLabel}`} style={{ gap: 5 }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(view.progress * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: '#fff' }} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <ScaledText testID={`${testID}-stat-in`} style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12 }} numberOfLines={1}>{view.firstIn ? `In ${fmtTime(view.firstIn, timeZone)}` : 'Not in yet'}</ScaledText>
          <ScaledText style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12 }} numberOfLines={1}>{`${mins(view.workedMinutes)} / ${view.shiftLabel.replace(' shift', '')}`}</ScaledText>
          <ScaledText style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12 }} numberOfLines={1}>{`${view.breaks.length} break${view.breaks.length === 1 ? '' : 's'}`}</ScaledText>
        </View>
      </View>

      {punchOn ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {day && big(day, dayPrimary, 'punch-button')}
          {brk && big(brk, !dayPrimary, 'break-button')}
        </View>
      ) : (
        <ScaledText style={{ color: '#fff', fontSize: 13 }}>Your company records attendance another way (for example a biometric device), so check-in is not available in the app.</ScaledText>
      )}

      {waiting > 0 && <ScaledText testID={`${testID}-punch-waiting`} style={{ color: '#fff', fontSize: 12.5, fontWeight: '600' }}>{`⏳ ${waiting} punch${waiting === 1 ? '' : 'es'} saved on this phone, sent when you are online.`}</ScaledText>}
      {result && (
        <View testID={`${testID}-punch-result`} accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: result.tone === 'ok' ? 'rgba(255,255,255,0.2)' : result.tone === 'warn' ? 'rgba(253,230,138,0.3)' : 'rgba(254,202,202,0.35)', borderRadius: 12, padding: 10 }}>
          <Icon name={result.tone === 'ok' ? 'checkmark-circle' : result.tone === 'warn' ? 'cloud-offline-outline' : 'alert-circle'} size={18} color="#fff" />
          <ScaledText style={{ color: '#fff', fontSize: 13.5, fontWeight: '600', flex: 1 }}>{result.text}</ScaledText>
        </View>
      )}
    </Animated.View>
  );
}

function fmtTime(iso: string, timeZone?: string) {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone });
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}
