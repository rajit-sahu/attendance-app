import Constants from 'expo-constants';

/** Strips whitespace and trailing slashes; returns null when unset. Exported for tests. */
export function normaliseBaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  return value.replace(/\/+$/, '');
}

/**
 * Base URL of the Aria Time API, e.g. https://attendance.example.com.
 * Set EXPO_PUBLIC_API_URL in mobile/.env (see .env.example). Must be referenced with dot
 * notation so Expo can inline it at build time.
 */
export const API_URL = normaliseBaseUrl(process.env.EXPO_PUBLIC_API_URL);

/** Sent with every punch so HR can see which app build made it. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0';

/** How long to wait for the server before treating a request as "no connection". */
export const REQUEST_TIMEOUT_MS = 15_000;

/** How long to wait for a GPS fix before asking the employee to move and retry. */
export const LOCATION_TIMEOUT_MS = 20_000;
