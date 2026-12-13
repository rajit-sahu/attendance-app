// Small persistence helpers. Secrets (token) and the device identity live in secureStore (the OS
// keychain / keystore on a phone, browser storage in the online demo); other state in AsyncStorage.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import type { Me } from './api';
import { secureStore } from './secureStore';

// SecureStore keys may only contain letters, digits, ".", "-" and "_".
const TOKEN_KEY = 'aria_time.token';
const EMPLOYEE_CODE_KEY = 'aria_time.employee_code';
const DEVICE_ID_KEY = 'aria_time.device_id';

const PRIVACY_KEY = 'aria_time.privacy_notice_accepted';
const ME_CACHE_KEY = 'aria_time.me_cache';

/** Bump when the wording of the privacy notice changes materially, so employees accept it again. */
export const PRIVACY_NOTICE_VERSION = '1';

// --- Session ---------------------------------------------------------------

export interface StoredSession {
  token: string;
  employeeCode: string;
}

export async function loadSession(): Promise<StoredSession | null> {
  const [token, employeeCode] = await Promise.all([
    secureStore.getItem(TOKEN_KEY),
    secureStore.getItem(EMPLOYEE_CODE_KEY),
  ]);
  return token && employeeCode ? { token, employeeCode } : null;
}

export async function saveSession(session: StoredSession): Promise<void> {
  await secureStore.setItem(TOKEN_KEY, session.token);
  await secureStore.setItem(EMPLOYEE_CODE_KEY, session.employeeCode);
}

export async function clearSession(): Promise<void> {
  await Promise.all([
    secureStore.deleteItem(TOKEN_KEY),
    secureStore.deleteItem(EMPLOYEE_CODE_KEY),
    AsyncStorage.removeItem(ME_CACHE_KEY),
  ]);
}

// --- Device identity -------------------------------------------------------

/**
 * A random ID generated once per installation and kept in secure storage. It is what HR sees as
 * the "registered device". Reinstalling the app on Android creates a new ID (HR then resets it).
 */
export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await secureStore.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const created = Crypto.randomUUID();
  await secureStore.setItem(DEVICE_ID_KEY, created);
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
