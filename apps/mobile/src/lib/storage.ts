import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { KeyValue } from './outbox';
import type { Tokens, TokenStore } from './api';

/**
 * Secrets (tokens, the installation id) live in the phone's keychain or keystore. The web build is a preview
 * for testing in a browser: there is no keychain, so it falls back to the browser's local storage and says so
 * on the sign-in screen.
 */
export const secureStorageAvailable = Platform.OS !== 'web';

const web = {
  get: async (k: string) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k)),
  set: async (k: string, v: string) => localStorage.setItem(k, v),
  del: async (k: string) => localStorage.removeItem(k),
};

export const secret = {
  get: (k: string) => (secureStorageAvailable ? SecureStore.getItemAsync(k) : web.get(k)),
  set: (k: string, v: string) => (secureStorageAvailable ? SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }) : web.set(k, v)),
  del: (k: string) => (secureStorageAvailable ? SecureStore.deleteItemAsync(k) : web.del(k)),
};

const TOKENS = 'crew.tokens';
/** "Remember me" on the sign-in screen (on unless the person turned it off): whether the sign-in is kept on the phone. */
export const REMEMBER_KEY = 'crew.remember';
/** The email of the last person who signed in with "Remember me", filled in on the sign-in screen. */
export const REMEMBERED_EMAIL_KEY = 'crew.rememberedEmail';

/**
 * Tokens. With "Remember me" (the default) they are kept in the keychain / keystore, so the app opens signed in until
 * the person signs out (the phone app's sign-in lasts 30 days from the last use). Without it they live only in memory:
 * closing the app signs the person out.
 */
let memoryTokens: Tokens | null = null;
let persist = true;

export function setRememberTokens(on: boolean) {
  persist = on;
}

export const tokenStore: TokenStore = {
  async get() {
    if (!persist) return memoryTokens;
    const raw = await secret.get(TOKENS);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Tokens;
    } catch {
      return null;
    }
  },
  async set(t) {
    const v = { accessToken: t.accessToken, refreshToken: t.refreshToken };
    if (!persist) {
      memoryTokens = v;
      await secret.del(TOKENS).catch(() => undefined);
      return;
    }
    memoryTokens = null;
    await secret.set(TOKENS, JSON.stringify(v));
  },
  async clear() {
    memoryTokens = null;
    await secret.del(TOKENS);
  },
};

/** Ordinary app data (the punch queue, preferences). Not secret, but kept across restarts. */
export const kv: KeyValue = {
  get: (k) => AsyncStorage.getItem(k),
  set: (k, v) => AsyncStorage.setItem(k, v),
};
