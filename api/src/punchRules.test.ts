import { describe, expect, it } from 'vitest';
import { evaluatePunch, type PunchContext } from './punchRules.js';

const HO_CENTRE = { lat: 24.7136, lng: 46.6753 };
const north = (m: number) => ({ lat: HO_CENTRE.lat + m / 111_195, lng: HO_CENTRE.lng });
const NOW = new Date('2026-12-10T04:02:00Z'); // 07:02 in Riyadh (UTC+3)

const headOffice = {
  id: 'loc-ho',
  name: 'Head Office',
  timezone: 'Asia/Riyadh',
  fence: { kind: 'circle' as const, centre: HO_CENTRE, radiusM: 150 },
  maxGpsAccuracyM: 50,
  offsiteCheckoutRule: 'block' as const,
};
const factory = {
  ...headOffice,
  id: 'loc-f1',
  name: 'Factory 1',
  fence: { kind: 'circle' as const, centre: north(5_000), radiusM: 400 },
  offsiteCheckoutRule: 'flag' as const,
};

function ctx(over: Partial<PunchContext> = {}, req: Partial<PunchContext['request']> = {}): PunchContext {
  return {
    employee: {
      status: 'active',
      attendanceMode: 'onsite',
      registeredDeviceId: 'dev-1',
      timezone: 'Asia/Riyadh',
      exemptions: [],
    },
    allowedLocations: [headOffice],
    lastAccepted: null,
    serverTime: NOW,
    today: '2026-12-10',
    ...over,
    request: { action: 'in', deviceId: 'dev-1', lat: north(20).lat, lng: north(20).lng, accuracyM: 10, ...req },
  };
}

describe('account and device', () => {
  it('refuses an exited employee', () => {
    const c = ctx();
    c.employee.status = 'exited';
    expect(evaluatePunch(c)).toMatchObject({ result: 'refused', reason: 'account_inactive' });
  });

  it('refuses a phone that is not the registered device', () => {
    expect(evaluatePunch(ctx({}, { deviceId: 'dev-2' }))).toMatchObject({
      result: 'refused',
      reason: 'device_not_registered',
    });
  });
});

describe('on-site check-in', () => {
  it('accepts a check-in inside the geofence and names the location and local time', () => {
    expect(evaluatePunch(ctx())).toEqual({
      result: 'accepted',
      matchedLocationId: 'loc-ho',
      distanceM: 0,
      isExempt: false,
      flags: [],
      message: 'Checked in at Head Office, 07:02',
    });
  });

  it('refuses a check-in 50 m outside and shows the distance', () => {
    expect(evaluatePunch(ctx({}, { ...north(200) }))).toMatchObject({
      result: 'refused',
      reason: 'outside_geofence',
      matchedLocationId: null,
      message: 'You are 50 m from Head Office. Check-in only works within 150 m.',
    });
  });

  it('shows kilometres when far away', () => {
    expect(evaluatePunch(ctx({}, { ...north(1_550) })).message).toBe(
      'You are 1.4 km from Head Office. Check-in only works within 150 m.',
    );
  });

  it('refuses when the phone reports a mock location', () => {
    expect(evaluatePunch(ctx({}, { mockLocation: true }))).toMatchObject({ result: 'refused', reason: 'spoofing' });
  });

  it('refuses a rooted or jailbroken phone', () => {
    expect(evaluatePunch(ctx({}, { rooted: true }))).toMatchObject({ result: 'refused', reason: 'spoofing' });
  });

  it('refuses when no location was sent', () => {
    expect(evaluatePunch(ctx({}, { lat: undefined, lng: undefined }))).toMatchObject({
      result: 'refused',
      reason: 'location_missing',
    });
  });

  it('refuses a reading less accurate than the location allows', () => {
    expect(evaluatePunch(ctx({}, { accuracyM: 80 }))).toMatchObject({
      result: 'refused',
      reason: 'gps_inaccurate',
      message: 'Your location is not accurate enough (±80 m). Move near a door or window and try again.',
    });
  });

  it('refuses when the employee has no assigned locations', () => {
    expect(evaluatePunch(ctx({ allowedLocations: [] }))).toMatchObject({ result: 'refused', reason: 'no_locations' });
  });
});

describe('multi-site', () => {
  it('accepts at any assigned location', () => {
    const r = evaluatePunch(ctx({ allowedLocations: [headOffice, factory] }, { ...north(5_100) }));
    expect(r).toMatchObject({ result: 'accepted', matchedLocationId: 'loc-f1', message: 'Checked in at Factory 1, 07:02' });
  });

  it('refuses at a location that is not assigned', () => {
    expect(evaluatePunch(ctx({ allowedLocations: [headOffice] }, { ...north(5_100) }))).toMatchObject({
      result: 'refused',
      reason: 'outside_geofence',
    });
  });
});

describe('exempt employees', () => {
  const exempt = (exemptions: PunchContext['employee']['exemptions']) => {
    const c = ctx({}, { lat: undefined, lng: undefined, accuracyM: undefined });
    c.employee.attendanceMode = 'exempt';
    c.employee.exemptions = exemptions;
    return c;
  };

  it('accepts with no location and labels the punch Exempt', () => {
    expect(evaluatePunch(exempt([{ startDate: '2026-12-01', endDate: null }]))).toEqual({
      result: 'accepted',
      matchedLocationId: null,
      distanceM: null,
      isExempt: true,
      flags: [],
      message: 'Checked in (Exempt), 07:02',
    });
  });

  it('accepts on the last day of a temporary exemption', () => {
    expect(evaluatePunch(exempt([{ startDate: '2026-12-01', endDate: '2026-12-10' }])).isExempt).toBe(true);
  });

  it('stops working the day after the end date and falls back to the geofence', () => {
    expect(evaluatePunch(exempt([{ startDate: '2026-12-01', endDate: '2026-12-09' }]))).toMatchObject({
      result: 'refused',
      reason: 'location_missing',
    });
  });

  it('ignores a mock-location flag, since no location is read', () => {
    const c = exempt([{ startDate: '2026-12-01', endDate: null }]);
    c.request.mockLocation = true;
    expect(evaluatePunch(c).result).toBe('accepted');
  });
});

describe('sequence', () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms);

  it('ignores a second press within 2 minutes as a double tap', () => {
    const r = evaluatePunch(ctx({ lastAccepted: { action: 'in', serverTime: ago(60_000), locationId: 'loc-ho' } }));
    expect(r).toMatchObject({ result: 'ignored', reason: 'double_tap' });
  });

  it('refuses a second check-in without a check-out in between', () => {
    const r = evaluatePunch(ctx({ lastAccepted: { action: 'in', serverTime: ago(3_600_000), locationId: 'loc-ho' } }));
    expect(r).toMatchObject({ result: 'refused', reason: 'already_checked_in' });
  });

  it('refuses a check-out when not checked in', () => {
    expect(evaluatePunch(ctx({}, { action: 'out' }))).toMatchObject({ result: 'refused', reason: 'not_checked_in' });
  });

  it('accepts a check-out inside the fence', () => {
    const r = evaluatePunch(
      ctx({ lastAccepted: { action: 'in', serverTime: ago(8 * 3_600_000), locationId: 'loc-ho' } }, { action: 'out' }),
    );
    expect(r).toMatchObject({ result: 'accepted', message: 'Checked out at Head Office, 07:02' });
  });
});

describe('off-site check-out', () => {
  const checkedInAt = (locationId: string) => ({
    lastAccepted: { action: 'in' as const, serverTime: new Date(NOW.getTime() - 8 * 3_600_000), locationId },
    allowedLocations: [headOffice, factory],
  });

  it('is refused when the check-in location blocks it', () => {
    expect(evaluatePunch(ctx(checkedInAt('loc-ho'), { action: 'out', ...north(2_000) }))).toMatchObject({
      result: 'refused',
      reason: 'outside_geofence',
    });
  });

  it('is accepted and flagged when the check-in location allows it', () => {
    expect(evaluatePunch(ctx(checkedInAt('loc-f1'), { action: 'out', ...north(2_000) }))).toMatchObject({
      result: 'accepted',
      matchedLocationId: null,
      flags: ['offsite'],
      message: 'Checked out (off-site), 07:02',
    });
  });
});
