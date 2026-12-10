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
  offline?: boolean;
  appVersion?: string;
};

/** YYYY-MM-DD for the instant t in the given time zone. */
export function localDate(t: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}

export async function submitPunch(store: Store, employeeCode: string, req: PunchRequest, now: Date): Promise<PunchDecision> {
  const employee = await store.findEmployeeByCode(employeeCode);
  if (!employee) throw new Error('employee_not_found');

  return store.withEmployeeLock(employee.id, async (tx) => {
    const lastAccepted = await tx.lastAcceptedPunch(employee.id);
    const decision = evaluatePunch({
      employee,
      allowedLocations: employee.allowedLocations,
      lastAccepted,
      serverTime: now,
      today: localDate(now, employee.timezone),
      request: req,
    });

    if (decision.result === 'ignored') return decision;

    // Exempt punches never store a location, whatever the phone sent.
    const keepLocation = !decision.isExempt;
    const deviceTime = req.deviceTime ? new Date(req.deviceTime) : null;
    await tx.insertPunch({
      employeeId: employee.id,
      action: req.action,
      serverTimeUtc: now,
      deviceTime: deviceTime && !Number.isNaN(deviceTime.getTime()) ? deviceTime : null,
      lat: keepLocation ? req.lat ?? null : null,
      lng: keepLocation ? req.lng ?? null : null,
      gpsAccuracyM: keepLocation ? req.accuracyM ?? null : null,
      matchedLocationId: decision.matchedLocationId,
      distanceM: decision.distanceM,
      result: decision.result,
      refusalReason: decision.reason ?? null,
      isExempt: decision.isExempt,
      isOffline: req.offline === true,
      isOffsite: decision.flags.includes('offsite'),
      deviceId: req.deviceId,
      appVersion: req.appVersion ?? null,
    });
    return decision;
  });
}
