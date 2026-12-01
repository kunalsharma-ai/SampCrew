import { forwardRef } from 'react';
import { PixelRatio, Text as RNText, TextInput as RNTextInput, type TextInputProps, type TextProps } from 'react-native';

/**
 * How far the app follows the phone's text size setting (Settings > Display > Font size on Android, Dynamic Type on
 * iPhone). Text grows with it up to 1.3 times, so people who need bigger letters get them, while the largest settings
 * (up to 2 times on some phones) no longer push words over each other, out of buttons or under the tab bar.
 */
export const MAX_FONT_SCALE = 1.3;

/** The phone's text size setting, capped as the app's text is. */
export function fontScale(): number {
  return Math.min(PixelRatio.getFontScale() || 1, MAX_FONT_SCALE);
}

/**
 * React Native's Text with the app's text size cap. Every text in the app is drawn with this (or with the Text of
 * src/ui, which uses it), never with react-native's Text directly: test `layout.spec.ts` checks that.
 */
export const ScaledText = forwardRef<RNText, TextProps>(function ScaledText(props, ref) {
  return <RNText ref={ref} maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} />;
});

/** TextInput with the same cap, so a typed value never grows taller than its box. */
export const ScaledTextInput = forwardRef<RNTextInput, TextInputProps>(function ScaledTextInput(props, ref) {
  return <RNTextInput ref={ref} maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} />;
});
