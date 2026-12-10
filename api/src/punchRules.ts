// The server's final decision on a check-in or check-out (spec: "Validation
// rules, in order"). Pure: the caller loads the employee, their locations and
// last accepted punch, and supplies the server clock. The phone's clock is
// never used for the decision.

import { matchFence, type Fence, type Point } from './geofence.js';

export type Action = 'in' | 'out';
export type AttendanceMode = 'onsite' | 'multisite' | 'exempt';
export type OffsiteCheckoutRule = 'block' | 'flag';

export type AllowedLocation = {
  id: string;
  name: string;
  timezone: string;
  fence: Fence;
  maxGpsAccuracyM: number;
  offsiteCheckoutRule: OffsiteCheckoutRule;
};

export type PunchContext = {
  employee: {
    status: 'active' | 'on_leave' | 'exited';
    attendanceMode: AttendanceMode;
    registeredDeviceId: string | null;
    timezone: string;
    /** Approved exemptions; dates are YYYY-MM-DD, end inclusive, null = open-ended. */
    exemptions: { startDate: string; endDate: string | null }[];
  };
  allowedLocations: AllowedLocation[];
  lastAccepted: { action: Action; serverTime: Date; locationId: string | null } | null;
  serverTime: Date;
  /** The employee's local calendar date at serverTime, YYYY-MM-DD. */
  today: string;
  request: {
    action: Action;
    deviceId: string;
    lat?: number;
    lng?: number;
    accuracyM?: number;
    mockLocation?: boolean;
    rooted?: boolean;
  };
};

export type RefusalReason =
  | 'account_inactive'
  | 'device_not_registered'
  | 'already_checked_in'
  | 'not_checked_in'
  | 'spoofing'
  | 'location_missing'
  | 'no_locations'
  | 'gps_inaccurate'
  | 'outside_geofence';

export type PunchDecision = {
  result: 'accepted' | 'refused' | 'ignored';
  reason?: RefusalReason | 'double_tap';
  message: string;
  matchedLocationId: string | null;
  /** Metres outside the nearest allowed fence; 0 when inside; null when no location was checked. */
  distanceM: number | null;
  isExempt: boolean;
  flags: 'offsite'[];
};

export const DOUBLE_TAP_MS = 2 * 60 * 1000;

export function evaluatePunch(c: PunchContext): PunchDecision {
  const { employee, request: req, lastAccepted, serverTime } = c;
  const verb = req.action === 'in' ? 'Checked in' : 'Checked out';
  const noun = req.action === 'in' ? 'Check-in' : 'Check-out';

  if (employee.status !== 'active') {
    return refuse('account_inactive', 'Your account is not active. Please contact HR.');
  }
  if (!employee.registeredDeviceId || employee.registeredDeviceId !== req.deviceId) {
    return refuse('device_not_registered', 'This phone is not registered to you. Ask HR to reset your device.');
  }

  if (lastAccepted && serverTime.getTime() - lastAccepted.serverTime.getTime() < DOUBLE_TAP_MS) {
    return { ...base(), result: 'ignored', reason: 'double_tap', message: 'Already recorded.' };
  }
  if (req.action === 'in' && lastAccepted?.action === 'in') {
    return refuse('already_checked_in', 'You are already checked in. Check out first.');
  }
  if (req.action === 'out' && lastAccepted?.action !== 'in') {
    return refuse('not_checked_in', 'You are not checked in.');
  }

  if (employee.attendanceMode === 'exempt' && hasActiveExemption(employee.exemptions, c.today)) {
    return accept(null, null, true, [], `${verb} (Exempt), ${clock(serverTime, employee.timezone)}`);
  }

  if (req.mockLocation || req.rooted) {
    return refuse('spoofing', 'A fake-location app or a rooted/jailbroken phone was detected. Check-in is not allowed.');
  }
  if (req.lat === undefined || req.lng === undefined || req.accuracyM === undefined) {
    return refuse('location_missing', 'Your location could not be read. Turn on location and try again.');
  }
  if (c.allowedLocations.length === 0) {
    return refuse('no_locations', 'You have no assigned work location. Please contact HR.');
  }

  const point: Point = { lat: req.lat, lng: req.lng };
  const match = matchFence(point, c.allowedLocations);
  const relevantId = match.matchedId ?? match.nearestId;
  const relevant = c.allowedLocations.find((l) => l.id === relevantId)!;

  if (req.accuracyM > relevant.maxGpsAccuracyM) {
    return refuse(
      'gps_inaccurate',
      `Your location is not accurate enough (±${Math.round(req.accuracyM)} m). Move near a door or window and try again.`,
    );
  }

  if (match.matchedId !== null) {
    return accept(relevant.id, 0, false, [], `${verb} at ${relevant.name}, ${clock(serverTime, relevant.timezone)}`);
  }

  const distanceM = match.distanceM!;
  if (req.action === 'out') {
    const checkedInAt = c.allowedLocations.find((l) => l.id === lastAccepted?.locationId) ?? relevant;
    if (checkedInAt.offsiteCheckoutRule === 'flag') {
      return accept(null, distanceM, false, ['offsite'], `${verb} (off-site), ${clock(serverTime, employee.timezone)}`);
    }
  }

  const limit =
    relevant.fence.kind === 'circle'
      ? `within ${relevant.fence.radiusM} m`
      : `inside the ${relevant.name} boundary`;
  return {
    ...refuse('outside_geofence', `You are ${formatDistance(distanceM)} from ${relevant.name}. ${noun} only works ${limit}.`),
    distanceM,
  };

  function base(): PunchDecision {
    return { result: 'refused', message: '', matchedLocationId: null, distanceM: null, isExempt: false, flags: [] };
  }
  function refuse(reason: RefusalReason, message: string): PunchDecision {
    return { ...base(), reason, message };
  }
}

function accept(
  matchedLocationId: string | null,
  distanceM: number | null,
  isExempt: boolean,
  flags: 'offsite'[],
  message: string,
): PunchDecision {
  return { result: 'accepted', matchedLocationId, distanceM, isExempt, flags, message };
}

export function hasActiveExemption(exemptions: PunchContext['employee']['exemptions'], today: string): boolean {
  return exemptions.some((e) => e.startDate <= today && (e.endDate === null || today <= e.endDate));
}

function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** HH:mm in the given IANA time zone. */
export function clock(t: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(t);
}
