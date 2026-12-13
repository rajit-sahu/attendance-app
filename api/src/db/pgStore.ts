import type { AllowedLocation } from '../punchRules.js';
import type { Employee, EmployeeTx, LastAccepted, PunchRecord, Store } from '../store.js';
import type { Db, Queryable } from './db.js';

export class PgStore implements Store {
  constructor(readonly db: Db) {}

  async findEmployeeByCode(code: string): Promise<Employee | null> {
    // Employee IDs are matched in any capitals: people type "e1001" (desktop browsers ignore the
    // app's capitals setting). If two IDs ever differ only in capitals, the exact match wins.
    const { rows } = await this.db.query(
      `SELECT id::text, employee_code, name, status, attendance_mode, registered_device_id, timezone,
              primary_location_id::text, login_pin_hash
         FROM employees WHERE lower(employee_code) = lower($1)
        ORDER BY employee_code = $1 DESC
        LIMIT 1`,
      [code],
    );
    const e = rows[0];
    if (!e) return null;

    const exemptions = await this.db.query(
      `SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
         FROM exemptions WHERE employee_id = $1 AND status = 'approved'`,
      [e.id],
    );
    const locations = await this.db.query(
      `SELECT l.id::text, l.name, l.timezone, l.fence_type, l.centre_lat, l.centre_lng, l.radius_m, l.polygon,
              l.max_gps_accuracy_m, l.offsite_checkout_rule
         FROM locations l
        WHERE l.is_active
          AND (l.id = $2::uuid OR l.id IN (SELECT location_id FROM employee_locations WHERE employee_id = $1))
        ORDER BY (l.id = $2::uuid) DESC NULLS LAST, l.name`,
      [e.id, e.primary_location_id],
    );

    return {
      id: e.id,
      code: e.employee_code,
      name: e.name,
      status: e.status,
      attendanceMode: e.attendance_mode,
      registeredDeviceId: e.registered_device_id,
      timezone: e.timezone,
      loginPinHash: e.login_pin_hash,
      exemptions: exemptions.rows.map((x) => ({ startDate: x.start_date, endDate: x.end_date })),
      allowedLocations: locations.rows.map(toAllowedLocation),
    };
  }

  lastAcceptedPunch(employeeId: string) {
    return lastAccepted(this.db, employeeId);
  }

  withEmployeeLock<T>(employeeId: string, fn: (tx: EmployeeTx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT 1 FROM employees WHERE id = $1 FOR UPDATE', [employeeId]);
      return fn({
        lastAcceptedPunch: (id) => lastAccepted(tx, id),
        insertPunch: (p) => insertPunch(tx, p),
      });
    });
  }

  async setRegisteredDevice(employeeId: string, deviceId: string | null) {
    await this.db.query('UPDATE employees SET registered_device_id = $2, updated_at = now() WHERE id = $1', [employeeId, deviceId]);
  }
}

async function lastAccepted(db: Queryable, employeeId: string): Promise<LastAccepted> {
  const { rows } = await db.query(
    `SELECT action, server_time_utc, matched_location_id::text FROM punches
      WHERE employee_id = $1 AND result = 'accepted' ORDER BY server_time_utc DESC, id DESC LIMIT 1`,
    [employeeId],
  );
  const r = rows[0];
  return r ? { action: r.action, serverTime: new Date(r.server_time_utc), locationId: r.matched_location_id } : null;
}

async function insertPunch(db: Queryable, p: PunchRecord) {
  await db.query(
    `INSERT INTO punches (employee_id, action, server_time_utc, device_time, lat, lng, gps_accuracy_m,
        matched_location_id, distance_m, result, refusal_reason, is_exempt, is_offline, is_offsite, needs_review,
        device_id, app_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [p.employeeId, p.action, p.serverTimeUtc, p.deviceTime, p.lat, p.lng, p.gpsAccuracyM, p.matchedLocationId,
      p.distanceM, p.result, p.refusalReason, p.isExempt, p.isOffline, p.isOffsite, p.needsReview, p.deviceId,
      p.appVersion],
  );
}

function toAllowedLocation(l: Record<string, any>): AllowedLocation {
  const polygon = typeof l.polygon === 'string' ? JSON.parse(l.polygon) : l.polygon;
  return {
    id: l.id,
    name: l.name,
    timezone: l.timezone,
    maxGpsAccuracyM: l.max_gps_accuracy_m,
    offsiteCheckoutRule: l.offsite_checkout_rule,
    fence:
      l.fence_type === 'circle'
        ? { kind: 'circle', centre: { lat: l.centre_lat, lng: l.centre_lng }, radiusM: l.radius_m }
        : // GeoJSON Polygon: coordinates[0] is the outer ring of [lng, lat] pairs.
          { kind: 'polygon', ring: (polygon.coordinates[0] as [number, number][]).map(([lng, lat]) => ({ lat, lng })) },
  };
}
