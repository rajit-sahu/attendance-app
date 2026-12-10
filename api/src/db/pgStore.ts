import pg from 'pg';
import type { AllowedLocation } from '../punchRules.js';
import type { Employee, EmployeeTx, LastAccepted, PunchRecord, Store } from '../store.js';

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export class PgStore implements Store {
  constructor(readonly pool: pg.Pool) {}

  static fromUrl(connectionString: string) {
    return new PgStore(new pg.Pool({ connectionString, max: 10 }));
  }

  async close() {
    await this.pool.end();
  }

  async findEmployeeByCode(code: string): Promise<Employee | null> {
    const { rows } = await this.pool.query(
      `SELECT id, employee_code, name, status, attendance_mode, registered_device_id, timezone, primary_location_id
         FROM employees WHERE employee_code = $1`,
      [code],
    );
    const e = rows[0];
    if (!e) return null;

    const [exemptions, locations] = await Promise.all([
      this.pool.query(
        `SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
           FROM exemptions WHERE employee_id = $1 AND status = 'approved'`,
        [e.id],
      ),
      this.pool.query(
        `SELECT l.* FROM locations l
          WHERE l.is_active AND (l.id = $2 OR l.id IN (SELECT location_id FROM employee_locations WHERE employee_id = $1))
          ORDER BY (l.id = $2) DESC, l.name`,
        [e.id, e.primary_location_id],
      ),
    ]);

    return {
      id: e.id,
      code: e.employee_code,
      name: e.name,
      status: e.status,
      attendanceMode: e.attendance_mode,
      registeredDeviceId: e.registered_device_id,
      timezone: e.timezone,
      exemptions: exemptions.rows.map((x) => ({ startDate: x.start_date, endDate: x.end_date })),
      allowedLocations: locations.rows.map(toAllowedLocation),
    };
  }

  lastAcceptedPunch(employeeId: string) {
    return lastAccepted(this.pool, employeeId);
  }

  async withEmployeeLock<T>(employeeId: string, fn: (tx: EmployeeTx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT 1 FROM employees WHERE id = $1 FOR UPDATE', [employeeId]);
      const result = await fn({
        lastAcceptedPunch: (id) => lastAccepted(client, id),
        insertPunch: (p) => insertPunch(client, p),
      });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async setRegisteredDevice(employeeId: string, deviceId: string | null) {
    await this.pool.query('UPDATE employees SET registered_device_id = $2, updated_at = now() WHERE id = $1', [employeeId, deviceId]);
  }

  async listPunches(employeeId: string, from: Date, to: Date): Promise<PunchRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM punches WHERE employee_id = $1 AND server_time_utc >= $2 AND server_time_utc < $3
        ORDER BY server_time_utc, id`,
      [employeeId, from, to],
    );
    return rows.map((r) => ({
      employeeId: r.employee_id,
      action: r.action,
      serverTimeUtc: r.server_time_utc,
      deviceTime: r.device_time,
      lat: r.lat,
      lng: r.lng,
      gpsAccuracyM: r.gps_accuracy_m,
      matchedLocationId: r.matched_location_id,
      distanceM: r.distance_m,
      result: r.result,
      refusalReason: r.refusal_reason,
      isExempt: r.is_exempt,
      isOffline: r.is_offline,
      isOffsite: r.is_offsite,
      deviceId: r.device_id,
      appVersion: r.app_version,
    }));
  }
}

async function lastAccepted(db: Queryable, employeeId: string): Promise<LastAccepted> {
  const { rows } = await db.query(
    `SELECT action, server_time_utc, matched_location_id FROM punches
      WHERE employee_id = $1 AND result = 'accepted' ORDER BY server_time_utc DESC, id DESC LIMIT 1`,
    [employeeId],
  );
  const r = rows[0];
  return r ? { action: r.action, serverTime: r.server_time_utc, locationId: r.matched_location_id } : null;
}

async function insertPunch(db: Queryable, p: PunchRecord) {
  await db.query(
    `INSERT INTO punches (employee_id, action, server_time_utc, device_time, lat, lng, gps_accuracy_m,
        matched_location_id, distance_m, result, refusal_reason, is_exempt, is_offline, is_offsite, device_id, app_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [p.employeeId, p.action, p.serverTimeUtc, p.deviceTime, p.lat, p.lng, p.gpsAccuracyM, p.matchedLocationId,
      p.distanceM, p.result, p.refusalReason, p.isExempt, p.isOffline, p.isOffsite, p.deviceId, p.appVersion],
  );
}

function toAllowedLocation(l: Record<string, any>): AllowedLocation {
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
          { kind: 'polygon', ring: (l.polygon.coordinates[0] as [number, number][]).map(([lng, lat]) => ({ lat, lng })) },
  };
}
