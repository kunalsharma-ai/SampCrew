import { useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobileApp } from '../lib/mobile-app';
import { openSamConnect, useSamConnectStatus } from '../lib/sam-connect';
import { useSession } from '../lib/session';
import { errorText, gradient, glow, Text } from './index';
import { Icon } from './kit';

const NATIVE = Platform.OS !== 'web';
const ORB = 58;

/**
 * The SampConnect button at the bottom right of every screen (23 December 2026): a round button in SampConnect's colours
 * with a turning ring and a breathing halo, sitting above the bottom bar so it never covers a tab. It opens Sam
 * Connect already signed in. It shows no counts or alerts: SampCrew shows no SampConnect notifications (Kunal); the
 * person sees them in SampConnect itself. Hidden on the SampConnect screen, while signing in, and when the company
 * has no SampConnect or the Super Workspace took it off the app.
 */
export function SamConnectFab() {
  const { api } = useSession();
  const { has } = useMobileApp();
  const on = has('sam_connect');
  const status = useSamConnectStatus(api, on);
  const segments = useSegments() as string[];
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spin = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const a = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 4000, easing: Easing.linear, useNativeDriver: NATIVE }));
    const b = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: NATIVE }),
      Animated.timing(breathe, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: NATIVE }),
    ]));
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [spin, breathe]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);

  const inTabs = segments[0] === '(tabs)';
  const hidden = !on || !status?.on || segments.includes('sam-connect') || segments[0] === 'login' || segments[0] === 'unlock' || segments[0] === 'sso';
  if (hidden) return null;
  // Above the bottom bar (its height grows with the home indicator), or above the home indicator on other screens.
  const bottom = (inTabs ? 56 + Math.max(insets.bottom, 8) : insets.bottom) + 14;
  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await openSamConnect(api);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const haloScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.3] });
  const haloOpacity = breathe.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0.05] });

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: 14 + insets.right, bottom, alignItems: 'flex-end', gap: 8, zIndex: 40 }}>
      {error && (
        <View testID="sam-connect-error" style={{ maxWidth: Math.min(280, width - 40), backgroundColor: '#7f1d1d', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Text size={12} style={{ color: '#fff' }}>{error}</Text>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open SampConnect: chat, calls and meetings"
        onPress={() => void open()}
        testID="sam-connect-fab"
        style={({ pressed }) => ({ width: ORB + 12, height: ORB + 12, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.94 : 1 }] })}
      >
        <Animated.View pointerEvents="none" style={{ position: 'absolute', width: ORB + 12, height: ORB + 12, borderRadius: ORB, backgroundColor: '#ec4899', opacity: haloOpacity, transform: [{ scale: haloScale }] }} />
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', width: ORB, height: ORB, borderRadius: ORB / 2, transform: [{ rotate }] }, gradient('conic-gradient(from 0deg, #7c3aed, #ec4899, #f97316, #06b6d4, #7c3aed)', '#a855f7')]}
        />
        <View
          pointerEvents="none"
          style={[{ width: ORB - 7, height: ORB - 7, borderRadius: ORB, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' }, gradient('linear-gradient(135deg, #7c3aed, #ec4899 55%, #f97316)', '#c026d3'), glow('#ec4899', 0.6, 10, 24)]}
        >
          <Icon name={busy ? 'hourglass' : 'chatbubbles'} size={26} color="#ffffff" />
        </View>
      </Pressable>
    </View>
  );
}
