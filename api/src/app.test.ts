import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { MemoryStore, sampleData } from './testing/memoryStore.js';

const NOW = new Date('2026-12-10T04:02:00Z');
const inside = { lat: sampleData.headOffice.fence.centre.lat, lng: sampleData.headOffice.fence.centre.lng };

let store: MemoryStore;
let app: ReturnType<typeof buildApp>;
beforeEach(() => {
  store = new MemoryStore(sampleData);
  app = buildApp({ store, tokenSecret: 'test-secret', devLoginCode: '000000', now: () => NOW });
});

async function login(employeeCode: string) {
  const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode, code: '000000' } });
  return res.json().token as string;
}
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe('POST /auth/login', () => {
  it('returns a token for a valid employee ID and code', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', code: '000000' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toEqual(expect.any(String));
  });

  it('rejects a wrong code', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', code: '123456' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects an exited employee', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E004', code: '000000' } });
    expect(res.statusCode).toBe(401);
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
});

describe('POST /devices/register', () => {
  it('binds the first phone to the employee', async () => {
    const token = await login('E005');
    const res = await app.inject({ method: 'POST', url: '/devices/register', headers: auth(token), payload: { deviceId: 'new-phone' } });
    expect(res.statusCode).toBe(200);
    expect(store.employees.find((e) => e.code === 'E005')!.registeredDeviceId).toBe('new-phone');
  });

  it('refuses a second phone until HR resets the device', async () => {
    const token = await login('E001');
    const res = await app.inject({ method: 'POST', url: '/devices/register', headers: auth(token), payload: { deviceId: 'other' } });
    expect(res.statusCode).toBe(409);
    expect(store.employees.find((e) => e.code === 'E001')!.registeredDeviceId).toBe('dev-1');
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
      checkedIn: false,
      allowedLocations: [{ id: 'loc-ho', name: 'Head Office' }, { id: 'loc-f1', name: 'Factory 1' }],
    });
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
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ result: 'refused', reason: 'outside_geofence' });
  });

  it('rejects a malformed body', async () => {
    const token = await login('E001');
    const res = await app.inject({ method: 'POST', url: '/punches', headers: auth(token), payload: { action: 'sideways' } });
    expect(res.statusCode).toBe(400);
  });
});
