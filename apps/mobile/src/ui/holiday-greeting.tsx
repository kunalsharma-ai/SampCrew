import type { HolidayGreetings } from '@crew/contracts';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, View, type ViewStyle } from 'react-native';
import { ScaledText as Text } from './scaled';
import { gradient } from './index';

/** Fixed spots for the floating emojis (left %, top %, size, ms per float, delay). */
const FLOATERS = [
  { l: 4, t: 10, s: 22, d: 3200, w: 0 }, { l: 22, t: 70, s: 18, d: 3800, w: 400 }, { l: 46, t: 6, s: 20, d: 3400, w: 900 },
  { l: 66, t: 72, s: 22, d: 4000, w: 200 }, { l: 82, t: 14, s: 18, d: 3600, w: 700 }, { l: 90, t: 58, s: 20, d: 3000, w: 1200 },
];

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduced(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/** 0 to 1 and back for as long as the card shows (native driver, so it stays smooth on low-end phones). */
function useSwing(ms: number, run: boolean, delay = 0) {
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (!run) {
      v.setValue(0.5);
      return;
    }
    v.setValue(0);
    const a = Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: ms, easing: Easing.inOut(Easing.sin), useNativeDriver: true })]));
    a.start();
    return () => a.stop();
  }, [v, ms, run, delay]);
  return v;
}

function Floater({ emoji, f, run }: { emoji: string; f: (typeof FLOATERS)[number]; run: boolean }) {
  const v = useSwing(f.d, run, f.w);
  return (
    // Decorative: screen readers skip it, and so does the layout check for text running over text.
    <Animated.Text
      aria-hidden
      style={{
        position: 'absolute', left: `${f.l}%`, top: `${f.t}%`, fontSize: f.s, opacity: 0.85,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) }, { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '8deg'] }) }],
      } as never}
    >
      {emoji}
    </Animated.Text>
  );
}

/**
 * The festive greeting on the phone's Home (holiday calendar, 1 December 2026): the occasion's colours, a big bobbing
 * emoji in a glossy orb, floating emojis, and the words that no check-in or check-out is needed. Built from the
 * app's own Animated values only (no images or extra libraries) and still when the phone asks for less motion.
 */
export function HolidayGreetingCard({ greetings, onOpenCalendar }: { greetings: HolidayGreetings | null | undefined; onOpenCalendar: () => void }) {
  const reduced = useReducedMotion();
  const g = greetings?.today ?? greetings?.tomorrow ?? null;
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const bob = useSwing(1600, !!g && !reduced);
  useEffect(() => {
    if (!g) return;
    if (reduced) {
      pop.setValue(1);
      return;
    }
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }).start();
  }, [g?.date, g?.when, reduced, pop]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g) return null;
  const [c1, c2, c3] = g.theme.colors;
  const emojis = g.emojis.length ? g.emojis : ['🎉'];
  return (
    <Animated.View
      testID="holiday-greeting"
      accessible
      accessibilityLabel={`${g.headline} ${g.message}`}
      style={[
        { borderRadius: 24, overflow: 'hidden', padding: 18, minHeight: 150 } as ViewStyle,
        gradient(`linear-gradient(130deg, ${c1}, ${c2} 55%, ${c3})`, c1),
        { boxShadow: `0 16px 30px -14px ${c1}` } as ViewStyle,
        { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }, { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] } as never,
      ]}
    >
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0 } as ViewStyle}>
        <View style={{ position: 'absolute', width: 180, height: 180, borderRadius: 90, left: -60, top: -80, backgroundColor: 'rgba(255,255,255,0.18)' }} />
        <View style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, right: -50, bottom: -90, backgroundColor: 'rgba(253,224,71,0.25)' }} />
        {FLOATERS.map((f, i) => <Floater key={i} f={f} emoji={emojis[(i + 1) % emojis.length]!} run={!reduced} />)}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.45)' }}>
          <Animated.Text aria-hidden style={{ fontSize: 42, transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [2, -6] }) }, { scale: bob.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] } as never}>{emojis[0]}</Animated.Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>{g.when === 'today' ? 'Today' : 'Tomorrow'}</Text>
          <Text testID="holiday-greeting-headline" style={{ color: '#fff', fontSize: 21, fontWeight: '900', lineHeight: 25 }}>{g.headline}</Text>
        </View>
      </View>
      <Text style={{ color: 'rgba(255,255,255,0.95)', fontSize: 14, lineHeight: 20, marginTop: 10 }}>{g.message}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: g.checkInNeeded ? 'rgba(255,255,255,0.2)' : '#fff' }}>
          <Ionicons name={g.checkInNeeded ? 'time-outline' : 'checkmark-circle'} size={14} color={g.checkInNeeded ? '#fff' : c1} />
          <Text testID="holiday-greeting-checkin" style={{ color: g.checkInNeeded ? '#fff' : c1, fontSize: 12, fontWeight: '800' }}>{g.checkInNeeded ? 'Check in as usual' : `No check-in or check-out ${g.when === 'today' ? 'today' : 'tomorrow'}`}</Text>
        </View>
        {g.spanDays > 1 && <View style={{ borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: 'rgba(255,255,255,0.2)' }}><Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{`${g.spanDays}-day break`}</Text></View>}
        <Pressable testID="holiday-greeting-calendar" accessibilityRole="button" onPress={onOpenCalendar} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: 'rgba(0,0,0,0.18)' }}>
          <Ionicons name="calendar" size={13} color="#fff" />
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Holiday calendar</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}

/** Greetings already shown since the app opened (one flash per greeting per app open). */
const flashed = new Set<string>();
/** How long the greeting stays before it fades away, and the fade: together well under 5 seconds (Kunal, 4 December 2026). */
export const FLASH_SHOW_MS = 3000;
export const FLASH_FADE_MS = 450;

/**
 * The holiday, festival or weekend greeting as a quick picture when the app opens (Kunal, 4 December 2026: "should
 * vanish within 5 seconds ... a quick type of image"): it pops up over Home, stays 3 seconds and fades away; a tap
 * closes it at once. It never stays on Home, so check in and the rest are in sight right away. Shown once per app open.
 */
export function HolidayFlash({ greetings, onOpenCalendar }: { greetings: HolidayGreetings | null | undefined; onOpenCalendar: () => void }) {
  const g = greetings?.today ?? greetings?.tomorrow ?? null;
  const key = g ? `${g.date}|${g.when}` : null;
  const [open, setOpen] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(fade, { toValue: 0, duration: FLASH_FADE_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setOpen(false));
  };
  useEffect(() => {
    if (!key || flashed.has(key)) return;
    flashed.add(key);
    closing.current = false;
    setOpen(true);
    fade.setValue(0);
    Animated.spring(fade, { toValue: 1, friction: 7, tension: 70, useNativeDriver: true }).start();
    const timer = setTimeout(close, FLASH_SHOW_MS);
    return () => clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !g) return null;
  return (
    <Animated.View testID="holiday-flash" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(8,10,25,0.45)', opacity: fade } as never}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close the greeting" onPress={close} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <Animated.View style={{ transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] } as never}>
        <HolidayGreetingCard greetings={greetings} onOpenCalendar={() => { close(); onOpenCalendar(); }} />
      </Animated.View>
    </Animated.View>
  );
}
