// HR website API (docs/api.md, "HR website (admin) endpoints").
// Every change is written to audit_log in the same transaction.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { signToken, verifyToken } from '../auth.js';
import { toCsv, type CsvColumn } from '../csv.js';
import type { Db, Queryable } from '../db/db.js';
import { hashSecret, verifySecret } from '../passwords.js';
import { dailyRegister, dashboard, listPunches, whoIsIn, type ReportFilters } from './reports.js';

type AdminUser = { id: string; email: string; name: string; role: string };

export const MIN_ACTIVE_ADMINS = 2;

declare module 'fastify' {
  interface FastifyRequest {
    admin: AdminUser;
  }
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) {
    super(message ?? code);
  }
}

const nullable = (type: string, extra: object = {}) => ({ type: [type, 'null'], ...extra });
const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };

const locationBody = {
  type: 'object',
  required: ['code', 'name', 'type', 'country', 'timezone', 'fenceType'],
  properties: {
    code: { type: 'string', minLength: 1, maxLength: 50 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    type: { enum: ['office', 'factory', 'warehouse', 'project_site', 'other'] },
    parentLocationId: nullable('string', { format: 'uuid' }),
    country: { type: 'string', minLength: 1, maxLength: 100 },
    city: nullable('string', { maxLength: 200 }),
    address: nullable('string', { maxLength: 500 }),
    timezone: { type: 'string', minLength: 1, maxLength: 100 },
    fenceType: { enum: ['circle', 'polygon'] },
    centreLat: nullable('number', { minimum: -90, maximum: 90 }),
    centreLng: nullable('number', { minimum: -180, maximum: 180 }),
    radiusM: nullable('integer', { minimum: 30, maximum: 3000 }),
    polygon: nullable('object'),
    maxGpsAccuracyM: { type: 'integer', minimum: 5, maximum: 1000, default: 50 },
    offsiteCheckoutRule: { enum: ['block', 'flag'], default: 'block' },
    shiftStartTime: nullable('string', { pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' }),
    graceMinutes: { type: 'integer', minimum: 0, maximum: 240, default: 10 },
    isActive: { type: 'boolean', default: true },
  },
} as const;

const pin = { type: 'string', pattern: '^[0-9]{4,8}$' };

const employeeBody = {
  type: 'object',
  required: ['employeeCode', 'name', 'timezone', 'attendanceMode', 'status'],
  properties: {
    employeeCode: { type: 'string', minLength: 1, maxLength: 50 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    email: nullable('string', { maxLength: 200 }),
    mobile: nullable('string', { maxLength: 50 }),
    department: nullable('string', { maxLength: 200 }),
    designation: nullable('string', { maxLength: 200 }),
    legalEntity: nullable('string', { maxLength: 200 }),
    country: nullable('string', { maxLength: 100 }),
    timezone: { type: 'string', minLength: 1, maxLength: 100 },
    primaryLocationId: nullable('string', { format: 'uuid' }),
    extraLocationIds: { type: 'array', items: uuid, default: [] },
    attendanceMode: { enum: ['onsite', 'multisite', 'exempt'] },
    status: { enum: ['active', 'on_leave', 'exited'] },
    pin,
  },
} as const;

const reportQuery = {
  type: 'object',
  properties: {
    from: date,
    to: date,
    employeeCode: { type: 'string' },
    department: { type: 'string' },
    locationId: uuid,
    result: { enum: ['accepted', 'refused'] },
    format: { enum: ['json', 'csv'] },
  },
} as const;

type ReportQuery = ReportFilters & { result?: 'accepted' | 'refused'; format?: 'json' | 'csv' };

function validTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

async function audit(db: Queryable, user: AdminUser, action: string, entity: string, entityId: string | null, oldValues: unknown, newValues: unknown) {
  await db.query(
    `INSERT INTO audit_log (user_email, action, entity, entity_id, old_values, new_values) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
    [user.email, action, entity, entityId, oldValues === null ? null : JSON.stringify(oldValues), newValues === null ? null : JSON.stringify(newValues)],
  );
}

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === '23505';

// ---------- row mapping ----------

const LOCATION_COLUMNS = `id::text, code, name, type, parent_location_id::text, country, city, address, timezone, fence_type,
  centre_lat, centre_lng, radius_m, polygon, max_gps_accuracy_m, offsite_checkout_rule,
  to_char(shift_start_time, 'HH24:MI') AS shift_start_time, grace_minutes, is_active`;

const toLocation = (r: Record<string, any>) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  type: r.type,
  parentLocationId: r.parent_location_id,
  country: r.country,
  city: r.city,
  address: r.address,
  timezone: r.timezone,
  fenceType: r.fence_type,
  centreLat: r.centre_lat,
  centreLng: r.centre_lng,
  radiusM: r.radius_m,
  polygon: typeof r.polygon === 'string' ? JSON.parse(r.polygon) : r.polygon,
  maxGpsAccuracyM: r.max_gps_accuracy_m,
  offsiteCheckoutRule: r.offsite_checkout_rule,
  shiftStartTime: r.shift_start_time,
  graceMinutes: r.grace_minutes,
  isActive: r.is_active,
});

const EMPLOYEE_COLUMNS = `e.id::text, e.employee_code, e.name, e.email, e.mobile, e.department, e.designation, e.legal_entity,
  e.country, e.timezone, e.primary_location_id::text, e.attendance_mode, e.status, e.registered_device_id,
  e.login_pin_hash IS NOT NULL AS has_pin,
  COALESCE((SELECT array_agg(el.location_id::text ORDER BY el.location_id) FROM employee_locations el WHERE el.employee_id = e.id), '{}') AS extra_location_ids`;

const toEmployee = (r: Record<string, any>) => ({
  id: r.id,
  employeeCode: r.employee_code,
  name: r.name,
  email: r.email,
  mobile: r.mobile,
  department: r.department,
  designation: r.designation,
  legalEntity: r.legal_entity,
  country: r.country,
  timezone: r.timezone,
  primaryLocationId: r.primary_location_id,
  extraLocationIds: r.extra_location_ids as string[],
  attendanceMode: r.attendance_mode,
  status: r.status,
  registeredDeviceId: r.registered_device_id,
  hasPin: r.has_pin,
});

const EXEMPTION_SELECT = `SELECT x.id::text, x.employee_id::text, e.employee_code, e.name AS employee_name, x.reason,
    to_char(x.start_date, 'YYYY-MM-DD') AS start_date, to_char(x.end_date, 'YYYY-MM-DD') AS end_date,
    x.status, x.approved_by, x.created_at
  FROM exemptions x JOIN employees e ON e.id = x.employee_id`;

const toExemption = (r: Record<string, any>) => ({
  id: r.id,
  employeeId: r.employee_id,
  employeeCode: r.employee_code,
  employeeName: r.employee_name,
  reason: r.reason,
  startDate: r.start_date,
  endDate: r.end_date,
  status: r.status,
  approvedBy: r.approved_by,
  createdAt: new Date(r.created_at).toISOString(),
});

const toUser = (r: Record<string, any>) => ({ id: r.id, email: r.email, name: r.name, role: r.role, isActive: r.is_active });

// ---------- CSV layouts ----------

type PunchRow = Awaited<ReturnType<typeof listPunches>>[number];
const punchCsv: CsvColumn<PunchRow>[] = [
  ['Employee ID', (r) => r.employeeCode],
  ['Name', (r) => r.employeeName],
  ['Department', (r) => r.department],
  ['Action', (r) => (r.action === 'in' ? 'Check in' : 'Check out')],
  ['Local time', (r) => r.localTime],
  ['UTC time', (r) => r.serverTime],
  ['Location', (r) => r.locationName ?? (r.isExempt ? 'Exempt' : '')],
  ['Distance from geofence (m)', (r) => r.distanceM],
  ['GPS accuracy (m)', (r) => r.gpsAccuracyM],
  ['Result', (r) => r.result],
  ['Refusal reason', (r) => r.refusalReason],
  ['Exempt', (r) => r.isExempt],
  ['Offline', (r) => r.isOffline],
  ['Off-site', (r) => r.isOffsite],
  ['Needs review', (r) => r.needsReview],
  ['Device', (r) => r.deviceId],
];

type RegisterRow = Awaited<ReturnType<typeof dailyRegister>>[number];
const STATUS_LABEL = { present: 'Present', absent: 'Absent', missed_checkout: 'Missed check-out', exempt: 'Exempt' };
const registerCsv: CsvColumn<RegisterRow>[] = [
  ['Date', (r) => r.date],
  ['Employee ID', (r) => r.employeeCode],
  ['Name', (r) => r.employeeName],
  ['Department', (r) => r.department],
  ['Location', (r) => r.locationName],
  ['First in', (r) => r.firstIn],
  ['Last out', (r) => r.lastOut],
  ['Hours worked', (r) => r.hoursWorked],
  ['Status', (r) => STATUS_LABEL[r.status]],
];

// ---------- routes ----------

export function registerAdminRoutes(app: FastifyInstance, opts: { db: Db; tokenSecret: string; now: () => Date }) {
  const { db, now } = opts;

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const e = err as { validation?: unknown; statusCode?: number; message: string };
    if (e.validation) return reply.code(400).send({ error: 'invalid_request', message: e.message });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: 'request_error', message: e.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'server_error' });
  });

  app.post<{ Body: { email: string; password: string } }>(
    '/admin/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { type: 'string', maxLength: 200 }, password: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (req, reply) => {
      const { rows } = await db.query(
        `SELECT id::text, email, name, role, password_hash FROM admin_users WHERE lower(email) = lower($1) AND is_active`,
        [req.body.email.trim()],
      );
      const u = rows[0];
      if (!u || !(await verifySecret(req.body.password, u.password_hash))) {
        return reply.code(401).send({ error: 'invalid_login', message: 'Email or password is incorrect.' });
      }
      return { token: signToken(u.id, 'admin', opts.tokenSecret, now()), user: { id: u.id, email: u.email, name: u.name, role: u.role } };
    },
  );

  // Everything else under /admin needs an admin token.
  app.register(async (admin) => {
    admin.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
      const header = req.headers.authorization ?? '';
      const id = header.startsWith('Bearer ') ? verifyToken(header.slice(7), 'admin', opts.tokenSecret, now()) : null;
      const { rows } = id
        ? await db.query(`SELECT id::text, email, name, role FROM admin_users WHERE id = $1 AND is_active`, [id])
        : { rows: [] };
      if (!rows[0]) return reply.code(401).send({ error: 'unauthorized' });
      req.admin = rows[0] as AdminUser;
    });

    admin.get('/admin/me', async (req) => req.admin);

    // ----- locations -----

    admin.get('/admin/locations', async () => {
      const { rows } = await db.query(`SELECT ${LOCATION_COLUMNS} FROM locations ORDER BY name, code`);
      return { rows: rows.map(toLocation) };
    });

    const locationParams = (b: Record<string, any>) => {
      if (!validTimezone(b.timezone)) throw new HttpError(400, 'invalid_timezone', `Unknown time zone "${b.timezone}".`);
      if (b.fenceType === 'circle' && (b.centreLat == null || b.centreLng == null || b.radiusM == null)) {
        throw new HttpError(400, 'invalid_fence', 'A circle fence needs a centre point and a radius.');
      }
      if (b.fenceType === 'polygon') {
        const ring = b.polygon?.coordinates?.[0];
        if (b.polygon?.type !== 'Polygon' || !Array.isArray(ring) || ring.length < 4) {
          throw new HttpError(400, 'invalid_fence', 'A polygon fence needs at least three corners.');
        }
      }
      const circle = b.fenceType === 'circle';
      return [
        b.code.trim(), b.name.trim(), b.type, b.parentLocationId ?? null, b.country, b.city ?? null, b.address ?? null,
        b.timezone, b.fenceType, circle ? b.centreLat : null, circle ? b.centreLng : null, circle ? b.radiusM : null,
        circle ? null : JSON.stringify(b.polygon), b.maxGpsAccuracyM, b.offsiteCheckoutRule, b.shiftStartTime ?? null,
        b.graceMinutes, b.isActive,
      ];
    };

    admin.post<{ Body: Record<string, any> }>('/admin/locations', { schema: { body: locationBody } }, async (req, reply) => {
      const params = locationParams(req.body);
      try {
        const loc = await db.transaction(async (tx) => {
          const { rows } = await tx.query(
            `INSERT INTO locations (code, name, type, parent_location_id, country, city, address, timezone, fence_type,
                centre_lat, centre_lng, radius_m, polygon, max_gps_accuracy_m, offsite_checkout_rule, shift_start_time,
                grace_minutes, is_active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16::time,$17,$18)
             RETURNING ${LOCATION_COLUMNS}`,
            params,
          );
          const created = toLocation(rows[0]);
          await audit(tx, req.admin, 'create', 'location', created.id, null, created);
          return created;
        });
        return reply.code(201).send(loc);
      } catch (err) {
        if (isUniqueViolation(err)) throw new HttpError(409, 'duplicate_code', 'A location with this code already exists.');
        throw err;
      }
    });

    admin.put<{ Params: { id: string }; Body: Record<string, any> }>(
      '/admin/locations/:id',
      { schema: { params: { type: 'object', properties: { id: uuid } }, body: locationBody } },
      async (req) => {
        const params = locationParams(req.body);
        try {
          return await db.transaction(async (tx) => {
            const old = (await tx.query(`SELECT to_jsonb(l) AS j FROM locations l WHERE id = $1 FOR UPDATE`, [req.params.id])).rows[0];
            if (!old) throw new HttpError(404, 'not_found');
            const { rows } = await tx.query(
              `UPDATE locations SET code=$2, name=$3, type=$4, parent_location_id=$5, country=$6, city=$7, address=$8,
                  timezone=$9, fence_type=$10, centre_lat=$11, centre_lng=$12, radius_m=$13, polygon=$14::jsonb,
                  max_gps_accuracy_m=$15, offsite_checkout_rule=$16, shift_start_time=$17::time, grace_minutes=$18,
                  is_active=$19, updated_at=now()
                WHERE id = $1 RETURNING ${LOCATION_COLUMNS}`,
              [req.params.id, ...params],
            );
            const updated = toLocation(rows[0]);
            const now_ = (await tx.query(`SELECT to_jsonb(l) AS j FROM locations l WHERE id = $1`, [req.params.id])).rows[0];
            await tx.query(
              `INSERT INTO location_history (location_id, changed_by, old_values, new_values) VALUES ($1, $2, $3::jsonb, $4::jsonb)`,
              [req.params.id, req.admin.email, JSON.stringify(old.j), JSON.stringify(now_.j)],
            );
            await audit(tx, req.admin, 'update', 'location', req.params.id, old.j, now_.j);
            return updated;
          });
        } catch (err) {
          if (isUniqueViolation(err)) throw new HttpError(409, 'duplicate_code', 'A location with this code already exists.');
          throw err;
        }
      },
    );

    // ----- employees -----

    const getEmployee = async (q: Queryable, id: string) => {
      const { rows } = await q.query(`SELECT ${EMPLOYEE_COLUMNS} FROM employees e WHERE e.id = $1`, [id]);
      if (!rows[0]) throw new HttpError(404, 'not_found');
      return toEmployee(rows[0]);
    };

    admin.get<{ Querystring: { search?: string } }>(
      '/admin/employees',
      { schema: { querystring: { type: 'object', properties: { search: { type: 'string', maxLength: 200 } } } } },
      async (req) => {
        const search = req.query.search?.trim();
        const { rows } = await db.query(
          `SELECT ${EMPLOYEE_COLUMNS} FROM employees e
            WHERE $1::text IS NULL
               OR e.employee_code ILIKE $1 OR e.name ILIKE $1 OR e.email ILIKE $1 OR e.department ILIKE $1
            ORDER BY e.employee_code LIMIT 5000`,
          [search ? `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null],
        );
        return { rows: rows.map(toEmployee) };
      },
    );

    const employeeParams = (b: Record<string, any>) => {
      if (!validTimezone(b.timezone)) throw new HttpError(400, 'invalid_timezone', `Unknown time zone "${b.timezone}".`);
      return [
        b.employeeCode.trim(), b.name.trim(), b.email ?? null, b.mobile ?? null, b.department ?? null, b.designation ?? null,
        b.legalEntity ?? null, b.country ?? null, b.timezone, b.primaryLocationId ?? null, b.attendanceMode, b.status,
      ];
    };

    const setExtraLocations = async (tx: Queryable, employeeId: string, ids: string[]) => {
      await tx.query(`DELETE FROM employee_locations WHERE employee_id = $1`, [employeeId]);
      for (const locId of new Set(ids)) {
        await tx.query(`INSERT INTO employee_locations (employee_id, location_id) VALUES ($1, $2)`, [employeeId, locId]);
      }
    };

    admin.post<{ Body: Record<string, any> }>('/admin/employees', { schema: { body: employeeBody } }, async (req, reply) => {
      const params = employeeParams(req.body);
      const pinHash = req.body.pin ? await hashSecret(req.body.pin) : null;
      try {
        const emp = await db.transaction(async (tx) => {
          const { rows } = await tx.query(
            `INSERT INTO employees (employee_code, name, email, mobile, department, designation, legal_entity, country,
                timezone, primary_location_id, attendance_mode, status, login_pin_hash)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::text`,
            [...params, pinHash],
          );
          await setExtraLocations(tx, rows[0].id, req.body.extraLocationIds);
          const created = await getEmployee(tx, rows[0].id);
          await audit(tx, req.admin, 'create', 'employee', created.id, null, created);
          return created;
        });
        return reply.code(201).send(emp);
      } catch (err) {
        if (isUniqueViolation(err)) throw new HttpError(409, 'duplicate_code', 'An employee with this ID already exists.');
        throw err;
      }
    });

    admin.put<{ Params: { id: string }; Body: Record<string, any> }>(
      '/admin/employees/:id',
      { schema: { params: { type: 'object', properties: { id: uuid } }, body: employeeBody } },
      async (req) => {
        const params = employeeParams(req.body);
        try {
          return await db.transaction(async (tx) => {
            const old = await getEmployee(tx, req.params.id);
            await tx.query(
              `UPDATE employees SET employee_code=$2, name=$3, email=$4, mobile=$5, department=$6, designation=$7,
                  legal_entity=$8, country=$9, timezone=$10, primary_location_id=$11, attendance_mode=$12, status=$13,
                  updated_at=now()
                WHERE id = $1`,
              [req.params.id, ...params],
            );
            await setExtraLocations(tx, req.params.id, req.body.extraLocationIds);
            const updated = await getEmployee(tx, req.params.id);
            await audit(tx, req.admin, 'update', 'employee', req.params.id, old, updated);
            return updated;
          });
        } catch (err) {
          if (isUniqueViolation(err)) throw new HttpError(409, 'duplicate_code', 'An employee with this ID already exists.');
          throw err;
        }
      },
    );

    admin.post<{ Params: { id: string } }>(
      '/admin/employees/:id/device-reset',
      { schema: { params: { type: 'object', properties: { id: uuid } } } },
      async (req) =>
        db.transaction(async (tx) => {
          const old = await getEmployee(tx, req.params.id);
          await tx.query(`UPDATE employees SET registered_device_id = NULL, updated_at = now() WHERE id = $1`, [req.params.id]);
          await audit(tx, req.admin, 'device_reset', 'employee', req.params.id, { registeredDeviceId: old.registeredDeviceId }, { registeredDeviceId: null });
          return getEmployee(tx, req.params.id);
        }),
    );

    admin.post<{ Params: { id: string }; Body: { pin: string } }>(
      '/admin/employees/:id/pin',
      {
        schema: {
          params: { type: 'object', properties: { id: uuid } },
          body: { type: 'object', required: ['pin'], properties: { pin } },
        },
      },
      async (req) => {
        const hash = await hashSecret(req.body.pin);
        await db.transaction(async (tx) => {
          await getEmployee(tx, req.params.id);
          await tx.query(`UPDATE employees SET login_pin_hash = $2, updated_at = now() WHERE id = $1`, [req.params.id, hash]);
          await audit(tx, req.admin, 'set_pin', 'employee', req.params.id, null, null);
        });
        return { ok: true };
      },
    );

    // ----- exemptions -----

    admin.get('/admin/exemptions', async () => {
      const { rows } = await db.query(`${EXEMPTION_SELECT} ORDER BY x.created_at DESC, x.id`);
      return { rows: rows.map(toExemption) };
    });

    admin.post<{ Body: { employeeId: string; reason: string; startDate: string; endDate: string | null } }>(
      '/admin/exemptions',
      {
        schema: {
          body: {
            type: 'object',
            required: ['employeeId', 'reason', 'startDate'],
            properties: {
              employeeId: uuid,
              reason: { enum: ['remote_work', 'business_travel', 'field_role', 'medical', 'other'] },
              startDate: date,
              endDate: nullable('string', { format: 'date' }),
            },
          },
        },
      },
      async (req, reply) => {
        const b = req.body;
        if (b.endDate && b.endDate < b.startDate) throw new HttpError(400, 'invalid_dates', 'End date is before start date.');
        const ex = await db.transaction(async (tx) => {
          await getEmployee(tx, b.employeeId);
          const { rows } = await tx.query(
            `INSERT INTO exemptions (employee_id, reason, start_date, end_date, requested_by, approved_by, status)
             VALUES ($1, $2, $3::date, $4::date, $5, $5, 'approved') RETURNING id::text`,
            [b.employeeId, b.reason, b.startDate, b.endDate ?? null, req.admin.email],
          );
          const created = toExemption((await tx.query(`${EXEMPTION_SELECT} WHERE x.id = $1`, [rows[0].id])).rows[0]);
          await audit(tx, req.admin, 'create', 'exemption', created.id, null, created);
          return created;
        });
        return reply.code(201).send(ex);
      },
    );

    admin.post<{ Params: { id: string } }>(
      '/admin/exemptions/:id/end',
      { schema: { params: { type: 'object', properties: { id: uuid } } } },
      async (req) =>
        db.transaction(async (tx) => {
          const old = (await tx.query(`${EXEMPTION_SELECT} WHERE x.id = $1`, [req.params.id])).rows[0];
          if (!old) throw new HttpError(404, 'not_found');
          await tx.query(`UPDATE exemptions SET status = 'ended' WHERE id = $1`, [req.params.id]);
          const ended = toExemption((await tx.query(`${EXEMPTION_SELECT} WHERE x.id = $1`, [req.params.id])).rows[0]);
          await audit(tx, req.admin, 'end', 'exemption', req.params.id, toExemption(old), ended);
          return ended;
        }),
    );

    // ----- attendance and reports -----

    const sendCsv = (reply: FastifyReply, name: string, q: ReportQuery, body: string) => {
      const today = now().toISOString().slice(0, 10);
      const filename = `${name}-${q.from ?? today}-to-${q.to ?? today}.csv`;
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${filename}"`)
        .send(body);
    };

    admin.get<{ Querystring: ReportQuery }>('/admin/punches', { schema: { querystring: reportQuery } }, async (req, reply) => {
      const rows = await listPunches(db, now(), req.query);
      return req.query.format === 'csv' ? sendCsv(reply, 'punches', req.query, toCsv(punchCsv, rows)) : { rows };
    });

    admin.get<{ Querystring: ReportQuery }>(
      '/admin/reports/daily-register',
      { schema: { querystring: reportQuery } },
      async (req, reply) => {
        const rows = await dailyRegister(db, now(), req.query);
        return req.query.format === 'csv' ? sendCsv(reply, 'daily-register', req.query, toCsv(registerCsv, rows)) : { rows };
      },
    );

    admin.get<{ Querystring: ReportQuery }>('/admin/reports/who-is-in', { schema: { querystring: reportQuery } }, async (req, reply) => {
      const rows = await whoIsIn(db, now(), req.query);
      if (req.query.format !== 'csv') return { rows };
      return sendCsv(reply, 'who-is-in', req.query, toCsv([
        ['Employee ID', (r) => r.employeeCode], ['Name', (r) => r.employeeName], ['Department', (r) => r.department],
        ['Location', (r) => r.locationName], ['Checked in (local)', (r) => r.localTime], ['Hours so far', (r) => r.hoursSoFar],
      ], rows));
    });

    admin.get('/admin/dashboard', async () => dashboard(db, now()));

    // ----- admin users -----

    admin.get('/admin/users', async () => {
      const { rows } = await db.query(`SELECT id::text, email, name, role, is_active FROM admin_users ORDER BY email`);
      return { rows: rows.map(toUser) };
    });

    const password = { type: 'string', minLength: 10, maxLength: 200 };

    admin.post<{ Body: { email: string; name: string; password: string; role: string } }>(
      '/admin/users',
      {
        schema: {
          body: {
            type: 'object',
            required: ['email', 'name', 'password'],
            properties: {
              email: { type: 'string', minLength: 3, maxLength: 200, pattern: '^[^@\\s]+@[^@\\s]+$' },
              name: { type: 'string', minLength: 1, maxLength: 200 },
              password,
              role: { enum: ['hr_admin'], default: 'hr_admin' },
            },
          },
        },
      },
      async (req, reply) => {
        const hash = await hashSecret(req.body.password);
        try {
          const user = await db.transaction(async (tx) => {
            const { rows } = await tx.query(
              `INSERT INTO admin_users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)
               RETURNING id::text, email, name, role, is_active`,
              [req.body.email.trim().toLowerCase(), req.body.name.trim(), req.body.role, hash],
            );
            const created = toUser(rows[0]);
            await audit(tx, req.admin, 'create', 'admin_user', created.id, null, created);
            return created;
          });
          return reply.code(201).send(user);
        } catch (err) {
          if (isUniqueViolation(err)) throw new HttpError(409, 'duplicate_email', 'An admin with this email already exists.');
          throw err;
        }
      },
    );

    admin.put<{ Params: { id: string }; Body: { name?: string; role?: string; isActive?: boolean; password?: string } }>(
      '/admin/users/:id',
      {
        schema: {
          params: { type: 'object', properties: { id: uuid } },
          body: {
            type: 'object',
            properties: { name: { type: 'string', minLength: 1, maxLength: 200 }, role: { enum: ['hr_admin'] }, isActive: { type: 'boolean' }, password },
          },
        },
      },
      async (req) => {
        const b = req.body;
        const hash = b.password ? await hashSecret(b.password) : null;
        return db.transaction(async (tx) => {
          const old = (await tx.query(`SELECT id::text, email, name, role, is_active FROM admin_users WHERE id = $1 FOR UPDATE`, [req.params.id])).rows[0];
          if (!old) throw new HttpError(404, 'not_found');
          if (b.isActive === false && old.is_active) {
            if (old.id === req.admin.id) {
              throw new HttpError(409, 'cannot_deactivate_self', 'You cannot deactivate your own account.');
            }
            // Spec: at least two HR admins at all times, so the system is never locked out.
            const active = (await tx.query(`SELECT count(*)::int AS n FROM admin_users WHERE is_active`)).rows[0].n;
            if (active <= MIN_ACTIVE_ADMINS) {
              throw new HttpError(409, 'min_admins', `At least ${MIN_ACTIVE_ADMINS} HR admins must stay active. Add another admin first.`);
            }
          }
          const { rows } = await tx.query(
            `UPDATE admin_users SET name = COALESCE($2, name), role = COALESCE($3, role), is_active = COALESCE($4, is_active),
                password_hash = COALESCE($5, password_hash), updated_at = now()
              WHERE id = $1 RETURNING id::text, email, name, role, is_active`,
            [req.params.id, b.name ?? null, b.role ?? null, b.isActive ?? null, hash],
          );
          const updated = toUser(rows[0]);
          await audit(tx, req.admin, b.password ? 'update_with_password' : 'update', 'admin_user', req.params.id, toUser(old), updated);
          return updated;
        });
      },
    );

    // ----- audit log -----

    admin.get<{ Querystring: { limit?: number } }>(
      '/admin/audit',
      { schema: { querystring: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 5000, default: 200 } } } } },
      async (req) => {
        const { rows } = await db.query(
          `SELECT at, user_email, action, entity, entity_id, old_values, new_values FROM audit_log ORDER BY at DESC, id DESC LIMIT $1`,
          [req.query.limit ?? 200],
        );
        return {
          rows: rows.map((r) => ({
            at: new Date(r.at).toISOString(),
            userEmail: r.user_email,
            action: r.action,
            entity: r.entity,
            entityId: r.entity_id,
            oldValues: r.old_values,
            newValues: r.new_values,
          })),
        };
      },
    );
  });
}
