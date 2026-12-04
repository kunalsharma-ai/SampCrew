import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { useBadges } from '../lib/badges';
import { useMobileApp } from '../lib/mobile-app';
import { ScaledText } from './scaled';
import { useAppearanceTheme } from '../lib/appearance';

/**
 * Search and the notification bell in the header of every main screen (Kunal, 4 December 2026: "do not give me search
 * and bell icon in screen, I want this in header"). The bell shows the unread count and rings when a new one arrives.
 */
export function HeaderActions({ colours = false, search = true }: { /** The palette button that opens App colours. */ colours?: boolean; /** Search and the bell. */ search?: boolean } = {}) {
  const t = useAppearanceTheme();
  const router = useRouter();
  const { has } = useMobileApp();
  const { notifications } = useBadges();
  const ring = useRef(new Animated.Value(0)).current;
  const before = useRef(notifications);
  useEffect(() => {
    if (notifications > before.current) {
      ring.setValue(0);
      Animated.timing(ring, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }).start();
    }
    before.current = notifications;
  }, [notifications, ring]);
  const swing = ring.interpolate({ inputRange: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1], outputRange: ['0deg', '18deg', '-16deg', '12deg', '-8deg', '4deg', '0deg'] });
  const btn = { width: 38, height: 38, borderRadius: 19, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {search && has('home.search') && (
        <Pressable testID="home-search" accessibilityRole="button" accessibilityLabel="Search" onPress={() => router.push('/search' as never)} hitSlop={4} style={({ pressed }) => [btn, { backgroundColor: pressed ? t.border : 'transparent' }]}>
          <View aria-hidden><Ionicons name="search" size={22} color={t.fg} /></View>
        </Pressable>
      )}
      {colours && (
        <Pressable testID="theme-open" accessibilityRole="button" accessibilityLabel="App colours" onPress={() => router.push('/colours' as never)} hitSlop={4} style={({ pressed }) => [btn, { backgroundColor: pressed ? t.border : 'transparent' }]}>
          <View aria-hidden><Ionicons name="color-palette" size={22} color={t.accent} /></View>
        </Pressable>
      )}
      {search && has('notifications') && (
        <Pressable
          testID="home-bell"
          accessibilityRole="button"
          accessibilityLabel={`Notifications${notifications ? `, ${notifications} unread` : ''}`}
          onPress={() => router.push('/notifications' as never)}
          hitSlop={4}
          style={({ pressed }) => [btn, { backgroundColor: pressed ? t.border : 'transparent' }]}
        >
          {/* The glyph is decoration (the button carries the words), so the count badge may sit on its corner. */}
          <Animated.View aria-hidden style={{ transform: [{ rotate: swing }] }}>
            <Ionicons name={notifications ? 'notifications' : 'notifications-outline'} size={22} color={t.fg} />
          </Animated.View>
          {notifications > 0 && (
            <View testID="home-bell-count" style={{ position: 'absolute', top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: t.danger, borderWidth: 2, borderColor: t.neon ? t.bg : t.card }}>
              <ScaledText style={{ color: '#fff', fontSize: 10, fontWeight: '800' }} maxFontSizeMultiplier={1}>{notifications > 99 ? '99+' : notifications}</ScaledText>
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
}
