import { type Appearance, designLevelOf, presetChoices, type ThemePresetKey } from '@crew/contracts';
import { useState } from 'react';
import { Pressable, useColorScheme, View } from 'react-native';
import { useAppearance } from '../src/lib/appearance';
import { useSession } from '../src/lib/session';
import { type MobileTheme, mobileTheme } from '../src/lib/theme';
import { Card, CardTitle, errorText, Notice, Screen, Text, ThemeSwitch } from '../src/ui';
import { Icon } from '../src/ui/kit';
import { Rise } from '../src/ui/motion';
import { ScaledText } from '../src/ui/scaled';

/**
 * App colours (Kunal, 4 December 2026: "multi colour option so that anyone can change their application colour", each
 * one readable with no overlapping). Light / Dark / Multicolor at the top, then every colour theme drawn in its own
 * colours, so people see how it looks before they pick. Every theme keeps text at 4.5:1 or more (theme.spec.ts checks
 * text, status messages, buttons and the tab bar for every level). The choice is saved to the account, so the Web
 * Portal follows it too.
 */
export default function Colours() {
  const { appearance, theme: t, update } = useAppearance();
  const { me } = useSession();
  const scheme = useColorScheme();
  const level = designLevelOf(me?.levels);
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const pick = (key: ThemePresetKey, name: string) => {
    if (key === appearance.preset) return;
    void update({ preset: key }).then(
      () => setMessage({ tone: 'ok', text: `${name} is on. Your Web Portal uses it too.` }),
      (e) => setMessage({ tone: 'danger', text: errorText(e) }),
    );
  };
  return (
    <Screen testID="colours-screen">
      <Card>
        <CardTitle>Light, dark or multicolour</CardTitle>
        <Text muted size={13}>One tap changes the whole app. Every choice keeps text easy to read.</Text>
        <View style={{ alignItems: 'flex-start' }}><ThemeSwitch /></View>
      </Card>
      {message && <Notice tone={message.tone} testID="colours-message">{message.text}</Notice>}
      <Text weight="700" size={17} accessibilityRole="header">Colour themes</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Colour themes" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {presetChoices(level).map((p, i) => {
          const on = p.key === appearance.preset;
          const preview = mobileTheme({ ...appearance, preset: p.key } as Appearance, scheme, level);
          return (
            <Rise key={p.key} index={i} step={40} style={{ width: '47%', flexGrow: 1 }}>
              <Pressable
                testID={`colour-${p.key}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                accessibilityLabel={p.name}
                onPress={() => pick(p.key, p.name)}
                style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }], borderRadius: 18, borderWidth: on ? 3 : 1, borderColor: on ? t.accent : t.border, overflow: 'hidden', backgroundColor: preview.bg })}
              >
                <Swatch t={preview} name={p.name} on={on} />
              </Pressable>
            </Rise>
          );
        })}
      </View>
      <Text muted size={12}>Want your company&apos;s own colours instead? Pick Workspace design.</Text>
    </Screen>
  );
}

/** A small picture of the app in a theme: a glow, a card with a title, a line of text and a button. */
function Swatch({ t, name, on }: { t: MobileTheme; name: string; on: boolean }) {
  return (
    <View style={{ padding: 10, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[t.glow[0], t.glow[1], t.glow[2]].map((c, i) => <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c }} />)}
      </View>
      <View style={{ backgroundColor: t.card, borderRadius: 12, padding: 10, gap: 6, borderWidth: 1, borderColor: t.border }}>
        <ScaledText numberOfLines={1} style={{ color: t.fg, fontWeight: '800', fontSize: 14 }}>{name}</ScaledText>
        <ScaledText numberOfLines={1} style={{ color: t.muted, fontSize: 12 }}>Good morning 👋</ScaledText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ flex: 1, borderRadius: 999, paddingVertical: 6, alignItems: 'center', backgroundColor: t.accent }}>
            <ScaledText numberOfLines={1} style={{ color: t.accentFg, fontWeight: '700', fontSize: 12 }}>Check in</ScaledText>
          </View>
          {on && <Icon name="checkmark-circle" size={22} color={t.ok} />}
        </View>
      </View>
    </View>
  );
}
