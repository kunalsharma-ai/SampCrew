import { Tabs } from 'expo-router';
import { cloneElement, type ReactElement, useEffect, useRef } from 'react';
import { Animated, type ColorValue, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobileApp } from '../../src/lib/mobile-app';
import { useSession } from '../../src/lib/session';
import { gradient, glow, screenHelp, useTheme } from '../../src/ui';
import { Icon } from '../../src/ui/kit';
import { useSamConnectActivity, useSamConnectStatus } from '../../src/lib/sam-connect';

/** Short names for the bottom bar (the full module names are used in More and on Home). */
const TAB_LABEL: Record<string, string> = {
  attendance: 'Attendance', leave: 'Leave', sam_connect: 'SampConnect', documents: 'Documents', learning: 'Learning', help: 'Ask HR', profile: 'Me',
};
/** The same on small phones, where five tabs share 320-360 pt (the header still shows the full name). */
const TAB_SHORT: Record<string, string> = { attendance: 'Check in', documents: 'Docs', learning: 'Learn', sam_connect: 'Connect' };
const TAB_ICONS = new Map<string, (p: { color: ColorValue; focused: boolean }) => ReactElement>();

/** The screen in this folder that each tabbable module opens. */
const TAB_SCREEN: Record<string, string> = {
  attendance: 'attendance', leave: 'leave', sam_connect: 'sam-connect', documents: 'documents', learning: 'learning', help: 'helpdesk', profile: 'me',
};

/**
 * The bottom bar: Home, the modules the Super Workspace placed there for this person's level (at most three, in its
 * order) and More. Every other module screen stays reachable from More and links, without a tab of its own. The
 * bar follows the published configuration as soon as the app receives it.
 */
export default function TabsLayout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Five tabs on a 320-400 pt phone: a slightly smaller label, and on the smallest phones a shorter word, never "Attenda...".
  const narrow = width < 360;
  const smallText = width < 400;
  const { can, queue, me, api } = useSession();
  const { app } = useMobileApp();
  const tabs = (app?.tabs ?? []).filter((k) => TAB_SCREEN[k]);
  const handler = can('helpdesk:manage');

  // One icon component per tab for the life of the bar, so a re-render (a badge changing) never remounts the icons.
  const glyph = (name: string) => {
    let c = TAB_ICONS.get(name);
    if (!c) {
      c = function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
        return <BouncyTabIcon name={name} color={String(color)} focused={focused} />;
      };
      TAB_ICONS.set(name, c);
    }
    return c;
  };
  // Feature flow (17 December 2026): a tab the company renamed shows its own name (full name in the header too).
  const named = (module: string, fallback: string) => {
    const route = app?.modules.find((m) => m.key === module)?.route;
    return (route && me?.labels?.byHref[route]) || fallback;
  };
  const shown = (module: string) => (tabs.includes(module) ? undefined : null);
  const badge = (n: number) => (n > 0 ? (n > 99 ? '99+' : n) : undefined);
  // SampConnect's tab counts colleagues' unread messages and ringing calls (workplace only, never personal SampConnect).
  const samStatus = useSamConnectStatus(api, tabs.includes('sam_connect'));
  const samActivity = useSamConnectActivity(api, Boolean(samStatus?.on && samStatus.ready));

  const screens: Record<string, ReactElement> = {
    attendance: <Tabs.Screen name="attendance" options={{ title: named('attendance', TAB_LABEL.attendance!), tabBarLabel: named('attendance', narrow ? TAB_SHORT.attendance! : TAB_LABEL.attendance!), tabBarAccessibilityLabel: named('attendance', TAB_LABEL.attendance!), ...screenHelp('attendance', { theme: true, actions: true }), href: shown('attendance'), tabBarIcon: glyph('time'), tabBarBadge: badge(queue.pending.length) }} />,
    leave: <Tabs.Screen name="leave" options={{ title: named('leave', TAB_LABEL.leave!), ...screenHelp('leave', { theme: true, actions: true }), href: shown('leave'), tabBarIcon: glyph('sunny') }} />,
    sam_connect: <Tabs.Screen name="sam-connect" options={{ title: named('sam_connect', TAB_LABEL.sam_connect!), tabBarLabel: named('sam_connect', narrow ? TAB_SHORT.sam_connect! : TAB_LABEL.sam_connect!), tabBarAccessibilityLabel: named('sam_connect', TAB_LABEL.sam_connect!), ...screenHelp('sam-connect', { theme: true, actions: true }), href: shown('sam_connect'), tabBarIcon: glyph('chatbubbles'), tabBarBadge: badge((samActivity?.unread ?? 0) + (samActivity?.calls.length ?? 0)) }} />,
    documents: <Tabs.Screen name="documents" options={{ title: named('documents', TAB_LABEL.documents!), tabBarLabel: named('documents', narrow ? TAB_SHORT.documents! : TAB_LABEL.documents!), tabBarAccessibilityLabel: named('documents', TAB_LABEL.documents!), ...screenHelp('documents', { theme: true, actions: true }), href: shown('documents'), tabBarIcon: glyph('document-text') }} />,
    learning: <Tabs.Screen name="learning" options={{ title: named('learning', TAB_LABEL.learning!), tabBarLabel: named('learning', narrow ? TAB_SHORT.learning! : TAB_LABEL.learning!), tabBarAccessibilityLabel: named('learning', TAB_LABEL.learning!), ...screenHelp('learning', { theme: true, actions: true }), href: shown('learning'), tabBarIcon: glyph('school') }} />,
    help: <Tabs.Screen name="helpdesk" options={{ title: handler ? 'HR helpdesk' : 'Ask HR', ...screenHelp('helpdesk', { theme: true, actions: true }), href: shown('help'), tabBarIcon: glyph('help-buoy') }} />,
    profile: <Tabs.Screen name="me" options={{ title: named('profile', TAB_LABEL.profile!), ...screenHelp('me', { theme: true, actions: true }), href: shown('profile'), tabBarIcon: glyph('person-circle') }} />,
  };
  // Tabs keep the order of their screens: the configured ones first (in the configured order), then the hidden ones.
  const order = [...tabs, ...Object.keys(screens).filter((k) => !tabs.includes(k))];

  // The bar sits above the phone's home bar (iPhones without a home button, Android gesture navigation): its height
  // grows by the bottom safe area instead of being fixed, so labels are never drawn under the home indicator.
  const bottom = Math.max(insets.bottom, 8);
  const barStyle = { height: 56 + bottom, paddingTop: 6, paddingBottom: bottom };
  const bar = t.neon
    ? { tabBarStyle: { backgroundColor: t.night.bg, borderTopColor: t.night.border, ...barStyle }, tabBarActiveTintColor: t.night.fg, tabBarInactiveTintColor: t.night.muted }
    : { tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border, ...barStyle }, tabBarActiveTintColor: t.accent, tabBarInactiveTintColor: t.muted };

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: t.neon ? t.bg : t.card, ...(t.neon ? { borderBottomWidth: 0, shadowOpacity: 0, elevation: 0 } : {}) },
        headerTitleStyle: { fontWeight: t.neon ? '700' : '600' },
        headerTintColor: t.fg,
        ...bar,
        tabBarLabelStyle: { fontWeight: '600', fontSize: smallText ? 10 : 11 },
        // The phone's text size setting does not grow the tab labels: the bar has room for one short word each.
        tabBarAllowFontScaling: false,
        headerTitleAllowFontScaling: false,
        // Screens that are not open are not kept drawing in the background.
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', ...screenHelp('home', { theme: true, actions: true }), tabBarIcon: glyph('home') }} />
      {order.map((k) => cloneElement(screens[k]!, { key: k }))}
      <Tabs.Screen name="more" options={{ title: 'More', ...screenHelp('more', { theme: true, actions: true }), tabBarIcon: glyph('grid') }} />
    </Tabs>
  );
}

/** A tab icon that pops when its tab is chosen; the chosen one sits on a pill in the brand gradient. */
function BouncyTabIcon({ name, color, focused }: { name: string; color: string; focused: boolean }) {
  const t = useTheme();
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!focused) return;
    pop.setValue(0.7);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [focused, pop]);
  const icon = focused ? name : `${name}-outline`;
  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      {focused ? (
        <View style={[{ width: 46, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, gradient(`linear-gradient(120deg, ${t.gradient[0]}, ${t.gradient[1]})`, t.accent), glow(t.accent, 0.6, 6, 16)]}>
          <Icon name={icon} size={19} color={t.accentFg} />
        </View>
      ) : (
        <Icon name={icon} size={22} color={color} />
      )}
    </Animated.View>
  );
}
