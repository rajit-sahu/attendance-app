import { evaluatePunch, type Action, type PunchDecision } from './punchRules.js';
import type { Store } from './store.js';

export type PunchRequest = {
  action: Action;
  deviceId: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  mockLocation?: boolean;
  rooted?: boolean;
  /** The phone's clock, stored for reference only. */
  deviceTime?: string;
  appVersion?: string;
};

/** Offline punches held longer than this are flagged for HR review. */
export const OFFLINE_REVIEW_AFTER_MS = 24 * 3600 * 1000;

/** YYYY-MM-DD for the instant t in the given time zone. */
export function localDate(t: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}

/**
 * Validate and record one punch. `now` is the server clock. For a punch that was
 * saved on the phone while offline, pass how long ago it was made: it is judged
 * and recorded at (now - capturedAgoMs) and marked offline.
 */
export async function submitPunch(
  store: Store,
  employeeCode: string,
  req: PunchRequest,
  now: Date,
  opts: { capturedAgoMs?: number } = {},
): Promise<PunchDecision> {
  const employee = await store.findEmployeeByCode(employeeCode);
  if (!employee) throw new Error('employee_not_found');

  const offline = opts.capturedAgoMs !== undefined;
  const agoMs = Math.max(0, opts.capturedAgoMs ?? 0);
  const at = new Date(now.getTime() - agoMs);

  return store.withEmployeeLock(employee.id, async (tx) => {
    const lastAccepted = await tx.lastAcceptedPunch(employee.id);
    const decision = evaluatePunch({
      employee,
      allowedLocations: employee.allowedLocations,
      lastAccepted,
      serverTime: at,
      today: localDate(at, employee.timezone),
      request: req,
    });

    if (decision.result === 'ignored') return decision;

    // Exempt punches never store a location, whatever the phone sent.
    const keepLocation = !decision.isExempt;
    const deviceTime = req.deviceTime ? new Date(req.deviceTime) : null;
    await tx.insertPunch({
      employeeId: employee.id,
      action: req.action,
      serverTimeUtc: at,
      deviceTime: deviceTime && !Number.isNaN(deviceTime.getTime()) ? deviceTime : null,
      lat: keepLocation ? req.lat ?? null : null,
      lng: keepLocation ? req.lng ?? null : null,
      gpsAccuracyM: keepLocation ? req.accuracyM ?? null : null,
      matchedLocationId: decision.matchedLocationId,
      distanceM: decision.distanceM,
      result: decision.result,
      refusalReason: decision.reason ?? null,
      isExempt: decision.isExempt,
      isOffline: offline,
      isOffsite: decision.flags.includes('offsite'),
      needsReview: offline && agoMs > OFFLINE_REVIEW_AFTER_MS,
      deviceId: req.deviceId,
      appVersion: req.appVersion ?? null,
    });
    return decision;
  });
}
