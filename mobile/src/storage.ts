// Small persistence helpers. Secrets (token) and the device identity live in the OS keychain /
// keystore via expo-secure-store; non-secret state lives in AsyncStorage.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import type { Me } from './api';

// SecureStore keys may only contain letters, digits, ".", "-" and "_".
const TOKEN_KEY = 'aria_time.token';
const EMPLOYEE_CODE_KEY = 'aria_time.employee_code';
const DEVICE_ID_KEY = 'aria_time.device_id';

const PRIVACY_KEY = 'aria_time.privacy_notice_accepted';
const ME_CACHE_KEY = 'aria_time.me_cache';

/** Bump when the wording of the privacy notice changes materially, so employees accept it again. */
export const PRIVACY_NOTICE_VERSION = '1';

// Not migrated to a new phone from a backup: the device identity must stay with this phone.
const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

// --- Session ---------------------------------------------------------------

export interface StoredSession {
  token: string;
  employeeCode: string;
}

export async function loadSession(): Promise<StoredSession | null> {
  const [token, employeeCode] = await Promise.all([
    SecureStore.getItemAsync(TOKEN_KEY, secureOptions),
    SecureStore.getItemAsync(EMPLOYEE_CODE_KEY, secureOptions),
  ]);
  return token && employeeCode ? { token, employeeCode } : null;
}

export async function saveSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, session.token, secureOptions);
  await SecureStore.setItemAsync(EMPLOYEE_CODE_KEY, session.employeeCode, secureOptions);
}

export async function clearSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY, secureOptions),
    SecureStore.deleteItemAsync(EMPLOYEE_CODE_KEY, secureOptions),
    AsyncStorage.removeItem(ME_CACHE_KEY),
  ]);
}

// --- Device identity -------------------------------------------------------

/**
 * A random ID generated once per installation and kept in secure storage. It is what HR sees as
 * the "registered device". Reinstalling the app on Android creates a new ID (HR then resets it).
 */
export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY, secureOptions);
  if (existing) return existing;
  const created = Crypto.randomUUID();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, created, secureOptions);
  return created;
}

// --- Privacy notice --------------------------------------------------------

export async function isPrivacyAccepted(): Promise<boolean> {
  return (await AsyncStorage.getItem(PRIVACY_KEY)) === PRIVACY_NOTICE_VERSION;
}

export async function setPrivacyAccepted(): Promise<void> {
  await AsyncStorage.setItem(PRIVACY_KEY, PRIVACY_NOTICE_VERSION);
}

// --- Last known GET /me (lets the home screen work without a connection) ---

interface MeCache {
  me: Me;
  savedAt: number;
}

export async function saveMeCache(me: Me): Promise<void> {
  const value: MeCache = { me, savedAt: Date.now() };
  await AsyncStorage.setItem(ME_CACHE_KEY, JSON.stringify(value));
}

export async function loadMeCache(): Promise<MeCache | null> {
  const raw = await AsyncStorage.getItem(ME_CACHE_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as MeCache;
    return value && typeof value === 'object' && value.me ? value : null;
  } catch {
    return null;
  }
}
