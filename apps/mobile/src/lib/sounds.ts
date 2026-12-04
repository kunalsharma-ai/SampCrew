import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { kv } from './storage';

/**
 * The app's sound effects (Kunal, 4 December 2026: "a proper sound effect" for check in, check out, break in, break out
 * and every notification). Each sound is SampCrew's own (scripts/make-sounds.mjs). A gentle haptic goes with it on
 * phones. Sounds follow the phone's silent switch, and the person can turn them off in Me > Sounds.
 */
export type SoundKey = 'check_in' | 'check_out' | 'break_start' | 'break_end' | 'notify' | 'error';

const SOURCES: Record<SoundKey, number> = {
  check_in: require('../../assets/sounds/check_in.wav'),
  check_out: require('../../assets/sounds/check_out.wav'),
  break_start: require('../../assets/sounds/break_start.wav'),
  break_end: require('../../assets/sounds/break_end.wav'),
  notify: require('../../assets/sounds/notify.wav'),
  error: require('../../assets/sounds/error.wav'),
};

export const SOUNDS_KEY = 'crew.sounds';

/** The sound of a punch: which way and whether it is a break. */
export function punchSound(kind: 'work' | 'break', direction: 'in' | 'out'): SoundKey {
  if (kind === 'break') return direction === 'out' ? 'break_start' : 'break_end';
  return direction === 'in' ? 'check_in' : 'check_out';
}

let enabled = true;
let loaded = false;
const players = new Map<SoundKey, { seekTo(s: number): unknown; play(): void; volume: number }>();
/** Set by tests and the web preview's e2e: the last sound asked for (the browser may block audio without a tap). */
export const lastSound: { key: SoundKey | null; at: number } = { key: null, at: 0 };

/** Reads the saved on/off choice once (on by default). */
export async function loadSoundSetting(): Promise<boolean> {
  if (!loaded) {
    loaded = true;
    const v = await kv.get(SOUNDS_KEY).catch(() => null);
    enabled = v !== 'off';
  }
  return enabled;
}

export async function setSoundsEnabled(on: boolean) {
  enabled = on;
  loaded = true;
  await kv.set(SOUNDS_KEY, on ? 'on' : 'off').catch(() => undefined);
}

export const soundsEnabled = () => enabled;

let audio: typeof import('expo-audio') | null | undefined;
function audioModule() {
  if (audio !== undefined) return audio;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    audio = require('expo-audio') as typeof import('expo-audio');
    // Follow the silent switch, mix with music the person is playing, never keep audio running in the background.
    void audio.setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }).catch(() => undefined);
  } catch {
    audio = null; // an older app build without the audio module: no sound, everything else works
  }
  return audio;
}

function player(key: SoundKey) {
  let p = players.get(key);
  if (!p) {
    const a = audioModule();
    if (!a) return null;
    p = a.createAudioPlayer(SOURCES[key]) as unknown as { seekTo(s: number): unknown; play(): void; volume: number };
    p.volume = key === 'notify' ? 0.8 : 0.9;
    players.set(key, p);
  }
  return p;
}

/** Loads the punch sounds ahead of time so the first tap plays at once. */
export function preloadSounds() {
  for (const k of ['check_in', 'check_out', 'break_start', 'break_end', 'notify'] as SoundKey[]) {
    try {
      player(k);
    } catch {
      /* ignore: played lazily later */
    }
  }
}

function haptic(key: SoundKey) {
  if (Platform.OS === 'web') return;
  const run =
    key === 'error'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      : key === 'notify'
        ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        : key === 'check_in' || key === 'check_out'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  void run.catch(() => undefined);
}

/** Plays a sound (and its haptic) unless sounds are off. Never throws. */
export function playSound(key: SoundKey) {
  lastSound.key = key;
  lastSound.at = Date.now();
  if (!enabled) return;
  haptic(key);
  try {
    const p = player(key);
    if (!p) return;
    void Promise.resolve(p.seekTo(0)).catch(() => undefined);
    p.play();
  } catch {
    /* a sound that cannot play is skipped */
  }
}

/**
 * The notification sound, once per notice: the same notice can reach the open app twice (the live stream and a push),
 * and both ask for the sound.
 */
const heard = new Set<string>();
export function notifySound(id: string) {
  if (heard.has(id)) return;
  heard.add(id);
  if (heard.size > 200) heard.delete(heard.values().next().value!);
  playSound('notify');
}
