import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { Db } from '../db/db.js';
import { ADMIN, createTestDb, employeeId, HO_CENTRE, ids, TEST_PIN } from '../testing/fixtures.js';

const NOW = new Date('2026-12-10T04:02:00Z'); // 07:02 in Riyadh

let db: Db;
let app: ReturnType<typeof buildApp>;
let token: string;
beforeEach(async () => {
  ({ db } = await createTestDb());
  app = buildApp({ db, tokenSecret: 'test-secret', now: () => NOW });
  token = (await app.inject({ method: 'POST', url: '/admin/login', payload: ADMIN })).json().token;
});

const h = () => ({ authorization: `Bearer ${token}` });
const get = (url: string) => app.inject({ method: 'GET', url, headers: h() });
const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers: h(), payload });
const put = (url: string, payload: object) => app.inject({ method: 'PUT', url, headers: h(), payload });

/** Insert an accepted punch directly. `local` is Riyadh time (UTC+3), e.g. '2026-12-10 07:00'. */
async function punch(code: string, action: 'in' | 'out', local: string, extra: { exempt?: boolean; result?: string; locationId?: string | null } = {}) {
  const utc = new Date(`${local.replace(' ', 'T')}:00+03:00`);
  await db.query(
    `INSERT INTO punches (employee_id, action, server_time_utc, result, refusal_reason, is_exempt, matched_location_id, distance_m)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 0)`,
    [await employeeId(db, code), action, utc, extra.result ?? 'accepted', extra.result === 'refused' ? 'outside_geofence' : null,
      extra.exempt ?? false, extra.exempt ? null : extra.locationId === undefined ? ids.headOffice : extra.locationId],
  );
}

const newLocation = {
  code: 'WH-1', name: 'Warehouse Yard', type: 'warehouse', parentLocationId: null, country: 'SA', city: 'Riyadh',
  address: null, timezone: 'Asia/Riyadh', fenceType: 'circle', centreLat: 24.8, centreLng: 46.7, radiusM: 300,
  polygon: null, maxGpsAccuracyM: 50, offsiteCheckoutRule: 'flag', shiftStartTime: '08:00', graceMinutes: 10, isActive: true,
};

describe('admin sign-in', () => {
  it('returns a token and the user for the right password', async () => {
    const res = await app.inject({ method: 'POST', url: '/admin/login', payload: ADMIN });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ email: ADMIN.email, role: 'hr_admin' });
  });

  it('rejects a wrong password', async () => {
    const res = await app.inject({ method: 'POST', url: '/admin/login', payload: { ...ADMIN, password: 'nope-nope-nope' } });
    expect(res.statusCode).toBe(401);
  });

  it('rejects requests without a token', async () => {
    expect((await app.inject({ method: 'GET', url: '/admin/locations' })).statusCode).toBe(401);
  });

  it('does not accept an admin token on the mobile app routes', async () => {
    expect((await get('/me')).statusCode).toBe(401);
  });

  it('GET /admin/me returns the signed-in user', async () => {
    expect((await get('/admin/me')).json()).toMatchObject({ email: ADMIN.email, name: 'HR Admin' });
  });
});

describe('locations', () => {
  it('lists locations sorted by name', async () => {
    const rows = (await get('/admin/locations')).json().rows;
    expect(rows.map((r: any) => r.name)).toEqual(['Factory 1', 'Head Office']);
    expect(rows[1]).toMatchObject({ id: ids.headOffice, code: 'HO', fenceType: 'circle', radiusM: 150, isActive: true });
  });

  it('creates a location', async () => {
    const res = await post('/admin/locations', newLocation);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ ...newLocation, id: expect.any(String) });
  });

  it('refuses a duplicate code', async () => {
    expect((await post('/admin/locations', { ...newLocation, code: 'HO' })).statusCode).toBe(409);
  });

  it('refuses a radius outside 30–3000 m', async () => {
    expect((await post('/admin/locations', { ...newLocation, radiusM: 5000 })).statusCode).toBe(400);
  });

  it('refuses a polygon fence without a polygon', async () => {
    expect((await post('/admin/locations', { ...newLocation, fenceType: 'polygon', polygon: null })).statusCode).toBe(400);
  });

  it('logs geofence changes with old and new values', async () => {
    const ho = (await get('/admin/locations')).json().rows.find((r: any) => r.id === ids.headOffice);
    const res = await put(`/admin/locations/${ids.headOffice}`, { ...ho, id: undefined, radiusM: 200 });
    expect(res.statusCode).toBe(200);
    expect(res.json().radiusM).toBe(200);
    const hist = (await db.query('SELECT changed_by, old_values, new_values FROM location_history')).rows;
    expect(hist).toHaveLength(1);
    expect(hist[0].changed_by).toBe(ADMIN.email);
    expect(hist[0].old_values.radius_m).toBe(150);
    expect(hist[0].new_values.radius_m).toBe(200);
  });

  it('returns 404 for an unknown location', async () => {
    const res = await put('/admin/locations/00000000-0000-4000-8000-000000000999', newLocation);
    expect(res.statusCode).toBe(404);
  });
});

describe('employees', () => {
  const newEmployee = {
    employeeCode: 'E100', name: 'Fatima Noor', email: 'fatima@example.com', mobile: null, department: 'Finance',
    designation: 'Accountant', legalEntity: null, country: 'SA', timezone: 'Asia/Riyadh',
    primaryLocationId: ids.headOffice, extraLocationIds: [ids.factory], attendanceMode: 'multisite', status: 'active',
  };

  it('lists employees and searches by name', async () => {
    expect((await get('/admin/employees')).json().rows).toHaveLength(5);
    const rows = (await get('/admin/employees?search=olivia')).json().rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ employeeCode: 'E001', registeredDeviceId: 'dev-1', hasPin: true, extraLocationIds: [] });
  });

  it('creates an employee with a PIN who can then sign in on the app', async () => {
    const res = await post('/admin/employees', { ...newEmployee, pin: '4321' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ ...newEmployee, hasPin: true, registeredDeviceId: null });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E100', pin: '4321' } });
    expect(login.statusCode).toBe(200);
  });

  it('refuses a duplicate employee ID', async () => {
    expect((await post('/admin/employees', { ...newEmployee, employeeCode: 'E001' })).statusCode).toBe(409);
  });

  it('updates mode and allowed locations', async () => {
    const id = await employeeId(db, 'E001');
    const current = (await get('/admin/employees?search=E001')).json().rows[0];
    const res = await put(`/admin/employees/${id}`, {
      ...current, id: undefined, registeredDeviceId: undefined, hasPin: undefined,
      attendanceMode: 'multisite', extraLocationIds: [ids.factory],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ attendanceMode: 'multisite', extraLocationIds: [ids.factory] });
  });

  it('resets the registered device', async () => {
    const id = await employeeId(db, 'E001');
    const res = await post(`/admin/employees/${id}/device-reset`);
    expect(res.json().registeredDeviceId).toBeNull();
  });

  it('sets a new PIN', async () => {
    const id = await employeeId(db, 'E001');
    expect((await post(`/admin/employees/${id}/pin`, { pin: '8642' })).statusCode).toBe(200);
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', pin: '8642' } });
    expect(login.statusCode).toBe(200);
    const old = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E001', pin: TEST_PIN } });
    expect(old.statusCode).toBe(401);
  });

  it('refuses a PIN that is not 4–8 digits', async () => {
    const id = await employeeId(db, 'E001');
    expect((await post(`/admin/employees/${id}/pin`, { pin: '12' })).statusCode).toBe(400);
    expect((await post(`/admin/employees/${id}/pin`, { pin: 'abcd' })).statusCode).toBe(400);
  });
});

describe('exemptions', () => {
  it('lists exemptions with employee details', async () => {
    const rows = (await get('/admin/exemptions')).json().rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ employeeCode: 'E003', reason: 'remote_work', startDate: '2026-01-01', endDate: null, status: 'approved' });
  });

  it('creates an exemption approved by the signed-in admin', async () => {
    const res = await post('/admin/exemptions', {
      employeeId: await employeeId(db, 'E001'), reason: 'business_travel', startDate: '2026-12-10', endDate: '2026-12-20',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ employeeCode: 'E001', approvedBy: ADMIN.email, status: 'approved', endDate: '2026-12-20' });
  });

  it('ends an exemption so the employee is no longer exempt', async () => {
    const [ex] = (await get('/admin/exemptions')).json().rows;
    expect((await post(`/admin/exemptions/${ex.id}/end`)).json().status).toBe('ended');
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { employeeCode: 'E003', pin: TEST_PIN } });
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${login.json().token}` } });
    expect(me.json().exemptToday).toBe(false);
  });
});

describe('punch detail', () => {
  beforeEach(async () => {
    await punch('E001', 'in', '2026-12-10 06:55');
    await punch('E002', 'in', '2026-12-10 07:00', { result: 'refused', locationId: null });
    await punch('E001', 'in', '2026-12-09 07:00');
  });

  it('lists the day\'s punches, newest first, in local time', async () => {
    const rows = (await get('/admin/punches?from=2026-12-10&to=2026-12-10')).json().rows;
    expect(rows.map((r: any) => [r.employeeCode, r.localTime, r.result])).toEqual([
      ['E002', '2026-12-10 07:00', 'refused'],
      ['E001', '2026-12-10 06:55', 'accepted'],
    ]);
    expect(rows[1]).toMatchObject({ employeeName: 'On-site Olivia', locationName: 'Head Office', department: 'Operations' });
  });

  it('filters by result and employee', async () => {
    expect((await get('/admin/punches?from=2026-12-09&to=2026-12-10&result=refused')).json().rows).toHaveLength(1);
    expect((await get('/admin/punches?from=2026-12-09&to=2026-12-10&employeeCode=E001')).json().rows).toHaveLength(2);
  });

  it('defaults to today', async () => {
    expect((await get('/admin/punches')).json().rows).toHaveLength(2);
  });

  it('downloads as CSV', async () => {
    const res = await get('/admin/punches?from=2026-12-10&to=2026-12-10&format=csv');
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="punches-2026-12-10-to-2026-12-10.csv"/);
    expect(res.body.startsWith('\uFEFF')).toBe(true); // so Excel reads UTF-8
    const lines = res.body.slice(1).trim().split('\r\n');
    expect(lines[0]).toMatch(/^Employee ID,Name,/);
    expect(lines).toHaveLength(3);
  });

  it('neutralises spreadsheet formulas in CSV cells', async () => {
    await db.query(`UPDATE employees SET name = '=HYPERLINK("x")' WHERE employee_code = 'E001'`);
    const res = await get('/admin/punches?from=2026-12-10&to=2026-12-10&format=csv');
    expect(res.body).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('daily attendance register', () => {
  it('reports present, absent, exempt and missed check-out per employee per day', async () => {
    await punch('E001', 'in', '2026-12-09 07:00');
    await punch('E001', 'out', '2026-12-09 16:30');
    await punch('E002', 'in', '2026-12-09 08:00'); // never checked out
    await punch('E003', 'in', '2026-12-09 09:00', { exempt: true });
    await punch('E003', 'out', '2026-12-09 17:00', { exempt: true });
    const rows = (await get('/admin/reports/daily-register?from=2026-12-09&to=2026-12-09')).json().rows;
    expect(rows.map((r: any) => [r.employeeCode, r.status, r.firstIn, r.lastOut, r.hoursWorked])).toEqual([
      ['E001', 'present', '07:00', '16:30', 9.5],
      ['E002', 'missed_checkout', '08:00', null, null],
      ['E003', 'exempt', '09:00', '17:00', 8],
      ['E005', 'absent', null, null, null],
    ]);
    expect(rows[0]).toMatchObject({ date: '2026-12-09', employeeName: 'On-site Olivia', locationName: 'Head Office' });
  });

  it('puts a night shift on the day it started', async () => {
    await punch('E001', 'in', '2026-12-08 22:00');
    await punch('E001', 'out', '2026-12-09 06:00');
    const rows = (await get('/admin/reports/daily-register?from=2026-12-08&to=2026-12-09&employeeCode=E001')).json().rows;
    expect(rows.map((r: any) => [r.date, r.status, r.hoursWorked])).toEqual([
      ['2026-12-08', 'present', 8],
      ['2026-12-09', 'absent', null],
    ]);
  });

  it('does not call someone checked in this morning a missed check-out', async () => {
    await punch('E001', 'in', '2026-12-10 06:30');
    const rows = (await get('/admin/reports/daily-register?employeeCode=E001')).json().rows;
    expect(rows).toEqual([expect.objectContaining({ date: '2026-12-10', status: 'present', firstIn: '06:30', lastOut: null })]);
  });

  it('downloads as CSV', async () => {
    const res = await get('/admin/reports/daily-register?format=csv');
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.body.slice(1).split('\r\n')[0]).toBe('Date,Employee ID,Name,Department,Location,First in,Last out,Hours worked,Status');
  });
});

describe('who is in now and dashboard', () => {
  beforeEach(async () => {
    await punch('E001', 'in', '2026-12-10 06:02');
    await punch('E002', 'in', '2026-12-09 08:00');
    await punch('E002', 'out', '2026-12-09 17:00');
    await punch('E005', 'in', '2026-12-09 07:00'); // open for 24 h: missed check-out
    await punch('E002', 'in', '2026-12-10 07:00', { result: 'refused', locationId: null });
  });

  it('lists employees currently checked in with hours so far', async () => {
    const rows = (await get('/admin/reports/who-is-in')).json().rows;
    expect(rows.map((r: any) => [r.employeeCode, r.locationName, r.hoursSoFar])).toEqual([
      ['E001', 'Head Office', 1],
      ['E005', 'Head Office', 24.03],
    ]);
  });

  it('summarises today', async () => {
    expect((await get('/admin/dashboard')).json()).toEqual({
      activeEmployees: 4, checkedInNow: 2, presentToday: 1, refusedToday: 1, missedCheckouts: 1,
    });
  });
});

describe('admin users and audit log', () => {
  const addAdmin = (email: string) => post('/admin/users', { email, name: email, password: 'long-enough-pw', role: 'hr_admin' });

  it('adds an admin who can sign in, and deactivating them stops sign-in', async () => {
    await addAdmin('second@example.com');
    const res = await addAdmin('third@example.com');
    expect(res.statusCode).toBe(201);
    const login = () => app.inject({ method: 'POST', url: '/admin/login', payload: { email: 'third@example.com', password: 'long-enough-pw' } });
    expect((await login()).statusCode).toBe(200);
    expect((await put(`/admin/users/${res.json().id}`, { isActive: false })).statusCode).toBe(200);
    expect((await login()).statusCode).toBe(401);
  });

  it('keeps at least two active HR admins, as the spec requires', async () => {
    const second = (await addAdmin('second@example.com')).json();
    const res = await put(`/admin/users/${second.id}`, { isActive: false });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('min_admins');
  });

  it('does not let an admin deactivate themselves', async () => {
    await addAdmin('second@example.com');
    await addAdmin('third@example.com');
    const me = (await get('/admin/me')).json();
    const res = await put(`/admin/users/${me.id}`, { isActive: false });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('cannot_deactivate_self');
  });

  it('refuses a short password', async () => {
    expect((await post('/admin/users', { email: 'x@example.com', name: 'X', password: 'short', role: 'hr_admin' })).statusCode).toBe(400);
  });

  it('never returns password hashes', async () => {
    expect(JSON.stringify((await get('/admin/users')).json())).not.toContain('scrypt$');
  });

  it('records changes in the audit log', async () => {
    await post('/admin/locations', newLocation);
    const rows = (await get('/admin/audit')).json().rows;
    expect(rows[0]).toMatchObject({ userEmail: ADMIN.email, action: 'create', entity: 'location', newValues: expect.objectContaining({ code: 'WH-1' }) });
  });
});
