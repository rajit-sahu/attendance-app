// Typed client for the employee endpoints in docs/api.md ("Mobile app (employee) endpoints").
// Every network call the app makes goes through `request` below.

import { API_URL, REQUEST_TIMEOUT_MS } from './config';

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

export type PunchAction = 'in' | 'out';
export type AttendanceMode = 'onsite' | 'multisite' | 'exempt';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type Fence =
  | { kind: 'circle'; centre: GeoPoint; radiusM: number }
  | { kind: 'polygon'; ring: GeoPoint[] };

export interface AllowedLocation {
  id: string;
  name: string;
  timezone: string;
  fence: Fence;
  maxGpsAccuracyM: number;
  offsiteCheckoutRule: 'block' | 'flag';
}

export interface LastPunch {
  action: PunchAction;
  /** ISO-8601 UTC */
  at: string;
  locationId: string | null;
}

/** GET /me */
export interface Me {
  employeeCode: string;
  name: string;
  attendanceMode: AttendanceMode;
  /** true: don't read location for this employee's punches */
  exemptToday: boolean;
  timezone: string;
  registeredDeviceId: string | null;
  checkedIn: boolean;
  /** Treated as nullable: an employee who has never punched has no last punch. */
  lastPunch: LastPunch | null;
  allowedLocations: AllowedLocation[];
}

/** Body of POST /punches. Location fields (and the device-integrity flags) are omitted for exempt employees. */
export interface PunchBody {
  action: PunchAction;
  deviceId: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  mockLocation?: boolean;
  rooted?: boolean;
  /** ISO-8601, phone clock; informational only (the server uses its own clock). */
  deviceTime: string;
  appVersion: string;
}

/** One element of POST /punches/batch: same fields as POST /punches plus capturedAgoMs. */
export interface BatchPunch extends PunchBody {
  capturedAgoMs: number;
}

export type PunchOutcome = 'accepted' | 'refused' | 'ignored';

export type RefusalReason =
  | 'account_inactive'
  | 'device_not_registered'
  | 'already_checked_in'
  | 'not_checked_in'
  | 'spoofing'
  | 'location_missing'
  | 'no_locations'
  | 'gps_inaccurate'
  | 'outside_geofence'
  | 'double_tap';

/** Response of POST /punches (and each element of the batch response). */
export interface PunchResult {
  result: PunchOutcome;
  /** Present when not accepted. Typed loosely so new server reasons don't break the app. */
  reason?: RefusalReason | (string & {}) | null;
  /** Shown to the employee as-is. */
  message: string;
  matchedLocationId?: string | null;
  distanceM?: number | null;
  isExempt?: boolean;
  flags?: string[];
}

/** One row of GET /me/attendance (newest first). */
export interface AttendancePunch {
  action: PunchAction;
  serverTime: string;
  /** Employee's local time, "YYYY-MM-DD HH:mm" */
  localTime: string;
  result: 'accepted' | 'refused';
  reason: string | null;
  locationName: string | null;
  isExempt: boolean;
  isOffline: boolean;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * The server could not be reached: no connection, timeout, or a gateway error (502/503/504)
 * meaning the API server itself did not answer. Punches that fail this way are queued offline.
 */
export class NetworkError extends Error {
  readonly kind = 'network' as const;
  /** HTTP status for gateway errors, null when there was no response at all. */
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'NetworkError';
    this.status = status;
  }
}

/** The server answered with an error (4xx/5xx), body `{ error, message? }`. */
export class ApiError extends Error {
  readonly kind = 'api' as const;
  readonly status: number;
  /** Machine-readable `error` code from the server, e.g. "invalid_login". */
  readonly code: string;
  /** The server's human-readable `message`, if it sent one. */
  readonly serverMessage: string | null;
  constructor(status: number, code: string, serverMessage: string | null) {
    super(serverMessage ?? `Request failed (${code}).`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.serverMessage = serverMessage;
  }
}

/** The app was built without EXPO_PUBLIC_API_URL. */
export class ConfigError extends Error {
  readonly kind = 'config' as const;
  constructor() {
    super('This copy of Aria Time has no server address. Ask IT to set EXPO_PUBLIC_API_URL and rebuild the app.');
    this.name = 'ConfigError';
  }
}

// Checked by `kind` rather than instanceof so the guards don't depend on how classes are transpiled.
export function isNetworkError(e: unknown): e is NetworkError {
  return typeof e === 'object' && e !== null && (e as { kind?: unknown }).kind === 'network';
}
export function isApiError(e: unknown): e is ApiError {
  return typeof e === 'object' && e !== null && (e as { kind?: unknown }).kind === 'api';
}

/** Plain-words message for any error thrown by this module. */
export function describeError(e: unknown): string {
  if (isNetworkError(e)) {
    return "Can't reach the Aria Time server. Check your internet connection and try again.";
  }
  if (isApiError(e)) {
    if (e.serverMessage) return e.serverMessage;
    if (e.status === 401) return 'Your session has ended. Please sign in again.';
    if (e.status >= 500) return 'The Aria Time server had a problem. Please try again in a moment.';
    return `Something went wrong (${e.code}). Please try again.`;
  }
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong. Please try again.';
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

let unauthorizedHandler: (() => void) | null = null;

/**
 * Called whenever an authenticated request gets 401 (expired or revoked token), so the app can
 * return to the sign-in screen. Not called for the login request itself.
 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

const GATEWAY_STATUSES = new Set([502, 503, 504]);

interface RequestOptions {
  token?: string;
  body?: unknown;
}

async function request<T>(method: 'GET' | 'POST', path: string, options: RequestOptions = {}): Promise<T> {
  if (!API_URL) throw new ConfigError();

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let status: number;
  let ok: boolean;
  let text: string;
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    status = response.status;
    ok = response.ok;
    text = await response.text();
  } catch {
    // fetch rejects only when there is no usable response: offline, DNS, TLS, timeout/abort.
    throw new NetworkError('No response from server');
  } finally {
    clearTimeout(timer);
  }

  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (ok) return data as T;

  if (GATEWAY_STATUSES.has(status)) {
    throw new NetworkError(`Server unavailable (HTTP ${status})`, status);
  }

  const body = (data ?? {}) as { error?: unknown; message?: unknown };
  const code = typeof body.error === 'string' ? body.error : `http_${status}`;
  const message = typeof body.message === 'string' && body.message.trim() ? body.message : null;

  if (status === 401 && options.token) unauthorizedHandler?.();

  throw new ApiError(status, code, message);
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/** POST /auth/login. 401 `invalid_login` for a wrong ID/PIN or an exited employee. */
export function login(employeeCode: string, pin: string): Promise<{ token: string }> {
  return request('POST', '/auth/login', { body: { employeeCode, pin } });
}

/** POST /devices/register. 409 `device_already_registered` (with message) if another phone is registered. */
export function registerDevice(token: string, deviceId: string): Promise<{ ok: true }> {
  return request('POST', '/devices/register', { token, body: { deviceId } });
}

/** GET /me */
export function getMe(token: string): Promise<Me> {
  return request('GET', '/me', { token });
}

/** POST /punches */
export function postPunch(token: string, punch: PunchBody): Promise<PunchResult> {
  return request('POST', '/punches', { token, body: punch });
}

/** POST /punches/batch: oldest first, at most 50. Results come back in the same order. */
export function postPunchBatch(token: string, punches: BatchPunch[]): Promise<{ results: PunchResult[] }> {
  return request('POST', '/punches/batch', { token, body: { punches } });
}

/** GET /me/attendance. Without a range the server returns the last 30 days, newest first. */
export function getAttendance(
  token: string,
  range?: { from: string; to: string },
): Promise<{ punches: AttendancePunch[] }> {
  const query = range ? `?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}` : '';
  return request('GET', `/me/attendance${query}`, { token });
}
