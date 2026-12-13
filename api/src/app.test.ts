import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { Db } from './db/db.js';
import { createTestDb, HO_CENTRE, ids, TEST_PIN } from './testing/fixtures.js';

const NOW = new Date('2026-12-10T04:02:00Z');
const inside = { lat: HO_CENTRE.lat, lng: HO_CENTRE.lng };
const HOUR = 3_600_000;

let db: Db;
let app: ReturnType<typeof buildApp>;
beforeEach(async () => {
  const t = await createTestDb();
  db = t.db;
  app = buildApp({ db, tokenSecret: 'test-secret', now: () => NOW });
});

async function login(employeeCode: string) {
  const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode, pin: TEST_PIN } });
  return res.json().token as string;
}
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe('POST /auth/login', () => {
  it('returns a token for a valid employee ID and PIN', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', pin: TEST_PIN } });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toEqual(expect.any(String));
  });

  it('rejects a wrong PIN', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', pin: '9999' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an employee with no PIN set', async () => {
    await db.query(`UPDATE employees SET login_pin_hash = NULL WHERE employee_code = 'E001'`);
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', pin: '' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an exited employee', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E004', pin: TEST_PIN } });
    expect(res.statusCode).toBe(401);
  });

  // Desktop browsers ignore the app's "type in capitals" setting, so people type "e001".
  it('accepts the employee ID in any capitals and signs in as that employee', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'e001', pin: TEST_PIN } });
    expect(res.statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(res.json().token) });
    expect(me.json().employeeCode).toBe('E001');
  });

  it('prefers the exact ID when two IDs differ only in capitals', async () => {
    await db.query(
      `INSERT INTO employees (employee_code, name, timezone, attendance_mode, status, login_pin_hash)
       SELECT 'e001', 'Lowercase Twin', timezone, attendance_mode, status, login_pin_hash FROM employees WHERE employee_code = 'E001'`,
    );
    for (const code of ['e001', 'E001']) {
      const token = (await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: code, pin: TEST_PIN } })).json().token;
      const me = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
      expect(me.json().employeeCode).toBe(code);
    }
  });
});

describe('auth on protected routes', () => {
  it('rejects a request with no token', async () => {
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
  });

  it('rejects a tampered token', async () => {
    const token = await login('E001');
    const res = await app.inject({ method: 'GET', url: '/me', headers: auth(token.slice(0, -2) + 'xx') });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an employee token on admin routes', async () => {
    const token = await login('E001');
    expect((await app.inject({ method: 'GET', url: '/admin/locations', headers: auth(token) })).statusCode).toBe(401);
  });
});

describe('POST /devices/register', () => {
  it('binds the first phone to the employee', async () => {
    const token = await login('E005');
    const res = await app.inject({ method: 'POST', url: '/devices/register', headers: auth(token), payload: { deviceId: 'new-phone' } });
    expect(res.statusCode).toBe(200);
    const row = (await db.query(`SELECT registered_device_id FROM employees WHERE employee_code = 'E005'`)).rows[0];
    expect(row.registered_device_id).toBe('new-phone');
  });

  it('refuses a second phone until HR resets the device', async () => {
    const token = await login('E001');
    const res = await app.inject({ method: 'POST', url: '/devices/register', headers: auth(token), payload: { deviceId: 'other' } });
    expect(res.statusCode).toBe(409);
  });
});

describe('GET /me', () => {
  it('returns profile, mode, allowed geofences and current status', async () => {
    const token = await login('E002');
    const res = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      employeeCode: 'E002',
      name: 'Multi-site Mo',
      attendanceMode: 'multisite',
      exemptToday: false,
      checkedIn: false,
      allowedLocations: [{ id: ids.headOffice, name: 'Head Office' }, { id: ids.factory, name: 'Factory 1' }],
    });
  });

  it('tells the app when an exempt employee is exempt today', async () => {
    const token = await login('E003');
    expect((await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().exemptToday).toBe(true);
  });
});

describe('POST /punches', () => {
  it('accepts a check-in inside the fence and reports it in /me', async () => {
    const token = await login('E001');
    const res = await app.inject({
      method: 'POST', url: '/punches', headers: auth(token),
      payload: { action: 'in', deviceId: 'dev-1', ...inside, accuracyM: 10 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ result: 'accepted', message: 'Checked in at Head Office, 07:02' });
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(token) });
    expect(me.json().checkedIn).toBe(true);
  });

  it('returns a refusal with its reason', async () => {
    const token = await login('E001');
    const res = await app.inject({
      method: 'POST', url: '/punches', headers: auth(token),
      payload: { action: 'in', deviceId: 'dev-1', lat: 25.0, lng: 46.6753, accuracyM: 10 },
    });
    expect(res.json()).toMatchObject({ result: 'refused', reason: 'outside_geofence' });
  });

  it('rejects a malformed body', async () => {
    const token = await login('E001');
    const res = await app.inject({ method: 'POST', url: '/punches', headers: auth(token), payload: { action: 'sideways' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /punches/batch', () => {
  it('records offline punches at the times they were made, in order', async () => {
    const token = await login('E001');
    const p = { deviceId: 'dev-1', ...inside, accuracyM: 10 };
    const res = await app.inject({
      method: 'POST', url: '/punches/batch', headers: auth(token),
      payload: { punches: [{ ...p, action: 'in', capturedAgoMs: 9 * HOUR }, { ...p, action: 'out', capturedAgoMs: 1 * HOUR }] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results.map((r: any) => r.result)).toEqual(['accepted', 'accepted']);
    const rows = (await db.query(`SELECT action, server_time_utc, is_offline FROM punches ORDER BY server_time_utc`)).rows;
    expect(rows.map((r) => [r.action, new Date(r.server_time_utc).toISOString(), r.is_offline])).toEqual([
      ['in', new Date(NOW.getTime() - 9 * HOUR).toISOString(), true],
      ['out', new Date(NOW.getTime() - 1 * HOUR).toISOString(), true],
    ]);
  });

  it('rejects more than 50 punches in one batch', async () => {
    const token = await login('E001');
    const one = { action: 'in', deviceId: 'dev-1', capturedAgoMs: 1000 };
    const res = await app.inject({
      method: 'POST', url: '/punches/batch', headers: auth(token), payload: { punches: Array(51).fill(one) },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('GET /me/attendance', () => {
  it('lists the employee\'s punches, newest first, in local time', async () => {
    const token = await login('E001');
    const p = { deviceId: 'dev-1', ...inside, accuracyM: 10 };
    await app.inject({ method: 'POST', url: '/punches/batch', headers: auth(token), payload: {
      punches: [{ ...p, action: 'in', capturedAgoMs: 9 * HOUR }, { ...p, action: 'out', capturedAgoMs: 1 * HOUR }],
    } });
    const res = await app.inject({ method: 'GET', url: '/me/attendance', headers: auth(token) });
    expect(res.statusCode).toBe(200);
    expect(res.json().punches).toEqual([
      { action: 'out', serverTime: '2026-12-10T03:02:00.000Z', localTime: '2026-12-10 06:02', result: 'accepted',
        reason: null, locationName: 'Head Office', isExempt: false, isOffline: true },
      { action: 'in', serverTime: '2026-12-09T19:02:00.000Z', localTime: '2026-12-09 22:02', result: 'accepted',
        reason: null, locationName: 'Head Office', isExempt: false, isOffline: true },
    ]);
  });
});
