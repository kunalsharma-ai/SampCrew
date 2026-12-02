import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View, type TextStyle } from 'react-native';
import { ScaledText as Text } from './scaled';
import { LOADER_DELAY_MS, markLayout } from '../lib/loader';
import { alpha } from '../lib/theme';
import { gradient, useTheme } from './index';

const WORD = ['S', 'a', 'm', 'p', 'C', 'r', 'e', 'w'] as const;
const native = Platform.OS !== 'web';

/** Whether the person asked their phone for less motion (then the logo shows still). */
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

/** 0 to 1 over `ms`, again and again, while `run` is true. */
function useLoop(ms: number, run: boolean, easing: (v: number) => number = Easing.linear) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!run) return;
    v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing, useNativeDriver: native }));
    a.start();
    return () => a.stop();
  }, [ms, run, v, easing]);
  return v;
}

/**
 * The SampCrew loader on the phone, the same as the Web Portal's: the logo's three people circle and gather inside
 * a chasing ring, the word rises letter by letter, a bar runs underneath. It shows only once loading has taken
 * longer than a moment, and stays still for people who asked for less motion.
 */
export function BrandLoader({ label = 'Loading', size = 96, full = false, testID = 'brand-loader', children }: { label?: string; size?: number; full?: boolean; testID?: string; children?: React.ReactNode }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), LOADER_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (shown) Animated.timing(fade, { toValue: 1, duration: reduced ? 150 : 420, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [shown, reduced, fade]);

  const run = shown && !reduced;
  const spin = useLoop(9000, run);
  const arc = useLoop(1500, run, Easing.bezier(0.5, 0.1, 0.5, 0.9));
  const pulse = useLoop(2400, run, Easing.inOut(Easing.sin));
  const beat = useLoop(1200, run);
  const bar = useLoop(1400, run, Easing.bezier(0.6, 0, 0.3, 1));
  const wave = useLoop(2400, run);

  const m = markLayout(size);
  const stage = size * 1.5;
  const pad = (stage - size) / 2;
  const turn = (v: Animated.Value) => v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const gathered = pulse.interpolate({ inputRange: [0, 0.45, 0.6, 1], outputRange: [1, 0, 0, 1] });
  const ripple = (shift: number) => {
    const p = pulse.interpolate({ inputRange: [0, 1], outputRange: [shift, shift + 1] });
    const f = Animated.modulo(p, 1);
    return { opacity: f.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: f.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1.5] }) }] };
  };
  const crew: TextStyle = Platform.OS === 'web'
    ? ({ backgroundImage: 'linear-gradient(100deg, #FB7185, #F472B6 45%, #8B5CF6)', backgroundClip: 'text', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' } as never)
    : { color: '#F472B6' };

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-busy
      style={[{ alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 6 }, full ? { flex: 1, backgroundColor: t.bg, padding: 32 } : null]}
    >
      <Animated.View style={{ opacity: fade, alignItems: 'center', gap: 6, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
        <View style={{ width: stage, height: stage, alignItems: 'center', justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={[{ position: 'absolute', width: size * 0.95, height: size * 0.95, borderRadius: size, opacity: 0.28 }, gradient('radial-gradient(circle, #F472B6, rgba(139,92,246,0.4) 55%, transparent 72%)', alpha('#F472B6', 0.18))]} />
          {[0, 0.5].map((s) => (
            <Animated.View key={s} style={[{ position: 'absolute', width: size, height: size, borderRadius: size, borderWidth: 2, borderColor: alpha('#F472B6', 0.55) }, run ? ripple(s) : { opacity: 0 }]} />
          ))}
          <View style={{ position: 'absolute', width: stage - 8, height: stage - 8, borderRadius: stage, borderWidth: 2, borderColor: alpha(t.fg, 0.08) }} />
          <Animated.View style={{ position: 'absolute', width: stage - 8, height: stage - 8, borderRadius: stage, borderWidth: 3, borderColor: 'transparent', borderTopColor: '#F472B6', borderRightColor: alpha('#8B5CF6', 0.85), transform: [{ rotate: turn(arc) }] }} />
          <Animated.View style={{ position: 'absolute', left: pad, top: pad, width: size, height: size, transform: [{ rotate: turn(spin) }] }}>
            {m.people.map((p, i) => (
              <Animated.View
                key={i}
                style={[
                  { position: 'absolute', left: p.left, top: p.top, width: p.size, height: p.size, borderRadius: p.size, opacity: 0.88 },
                  gradient(`linear-gradient(135deg, ${p.from}, ${p.to})`, p.from),
                  { transform: [{ translateX: Animated.multiply(gathered, p.gatherX) }, { translateY: Animated.multiply(gathered, p.gatherY) }] },
                ]}
              />
            ))}
          </Animated.View>
          <Animated.View
            style={{
              position: 'absolute', left: pad + m.core.left, top: pad + m.core.top, width: m.core.size, height: m.core.size, borderRadius: m.core.size, backgroundColor: '#fff',
              transform: [{ scale: beat.interpolate({ inputRange: [0, 0.3, 0.55, 1], outputRange: [1, 1.35, 0.9, 1] }) }],
            }}
          />
        </View>
        <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {WORD.map((ch, i) => {
            const at = (i * 0.03) % 1;
            const lift = wave.interpolate({ inputRange: [0, at, at + 0.1, at + 0.2, 1], outputRange: [0, 0, -5, 0, 0] });
            return (
              <Animated.Text key={i} style={[{ fontSize: 26, fontWeight: '800', letterSpacing: -0.4, color: t.fg, transform: [{ translateY: lift }] }, i >= 4 ? crew : null]}>
                {ch}
              </Animated.Text>
            );
          })}
        </View>
        <Text style={{ fontSize: 11, fontWeight: '600', letterSpacing: 1.6, color: t.muted, textTransform: 'uppercase' }} importantForAccessibility="no">People, simplified.</Text>
        <View style={{ width: 160, height: 4, borderRadius: 4, marginTop: 12, overflow: 'hidden', backgroundColor: alpha(t.fg, 0.09) }}>
          <Animated.View
            style={[
              { width: reduced ? 160 : 64, height: 4, borderRadius: 4, opacity: reduced ? 0.6 : 1 },
              gradient('linear-gradient(90deg, #FB7185, #F472B6, #8B5CF6)', '#F472B6'),
              reduced ? null : { transform: [{ translateX: bar.interpolate({ inputRange: [0, 1], outputRange: [-64, 160] }) }] },
            ]}
          />
        </View>
        <Text style={{ marginTop: 6, fontSize: 14, color: t.muted }}>{label}…</Text>
        {children}
      </Animated.View>
    </View>
  );
}
