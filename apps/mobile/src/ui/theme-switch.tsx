import Ionicons from '@expo/vector-icons/Ionicons';
import { type ThemeChoice, themeChoiceOf, themeChoicePatch } from '@crew/contracts';
import { Pressable, useColorScheme, View } from 'react-native';
import { useAppearance } from '../lib/appearance';

const CHOICES: { key: ThemeChoice; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'light', label: 'Light', icon: 'sunny-outline' },
  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
  { key: 'multicolor', label: 'Multicolor', icon: 'color-palette-outline' },
];

/**
 * Light / Dark / Multicolor in the app's header, the same choice as the Web Portal's header switch (1 December 2026):
 * it is saved to the member's appearance, so the web and the phone follow each other.
 */
export function ThemeSwitch() {
  const { appearance, theme: t, update } = useAppearance();
  const current = themeChoiceOf(appearance, useColorScheme() === 'dark');
  return (
    <View testID="theme-switch" accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{ flexDirection: 'row', gap: 2, padding: 2, borderRadius: 999, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
      {CHOICES.map(({ key, label, icon }) => {
        const on = current === key;
        return (
          <Pressable
            key={key}
            testID={`theme-${key}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={`${label} theme`}
            hitSlop={4}
            onPress={() => { if (!on) void update(themeChoicePatch(key, appearance)).catch(() => {}); }}
            style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.accent : 'transparent' }}
          >
            <Ionicons name={icon} size={16} color={on ? t.accentFg : t.muted} />
          </Pressable>
        );
      })}
    </View>
  );
}
