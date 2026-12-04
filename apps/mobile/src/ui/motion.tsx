import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type ViewStyle } from 'react-native';

const native = Platform.OS !== 'web';

/** Whether the phone asks for less motion (then everything shows at once, still). */
export function useReducedMotion() {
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

/**
 * Rises and fades in when it first appears, `index` steps after the ones above it, so a screen builds up card by card
 * instead of popping in at once. Layout is never delayed: only opacity and a small slide, so nothing jumps or overlaps.
 */
export function Rise({ children, index = 0, step = 70, style, testID }: { children: ReactNode; index?: number; step?: number; style?: ViewStyle; testID?: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return v.setValue(1);
    Animated.timing(v, { toValue: 1, duration: 460, delay: Math.min(index, 10) * step, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [v, index, step, reduced]);
  return (
    <Animated.View testID={testID} style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** A hand that waves a few times (the greeting). */
export function Wave({ size = 22 }: { size?: number }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const a = Animated.sequence([
      Animated.delay(400),
      Animated.loop(Animated.sequence([Animated.timing(v, { toValue: 1, duration: 160, useNativeDriver: native }), Animated.timing(v, { toValue: -1, duration: 160, useNativeDriver: native })]), { iterations: 3 }),
      Animated.timing(v, { toValue: 0, duration: 160, useNativeDriver: native }),
    ]);
    a.start();
    return () => a.stop();
  }, [v, reduced]);
  return (
    <Animated.Text aria-hidden style={{ fontSize: size, transform: [{ rotate: v.interpolate({ inputRange: [-1, 1], outputRange: ['-18deg', '22deg'] }) }] } as never}>
      👋
    </Animated.Text>
  );
}
