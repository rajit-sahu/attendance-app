// Attendance queries for the HR website. Dates are inclusive and interpreted in
// each employee's own time zone; when omitted they default to that employee's today.

import type { Db } from '../db/db.js';

export type ReportFilters = {
  from?: string;
  to?: string;
  employeeCode?: string;
  department?: string;
  locationId?: string;
};

/** Open check-ins older than this are "missed check-out" (spec default: 16 hours). */
export const MISSED_CHECKOUT_HOURS = 16;

const hoursBetween = (a: Date, b: Date) => Math.round(((b.getTime() - a.getTime()) / 3_600_000) * 100) / 100;

export async function listPunches(db: Db, now: Date, f: ReportFilters & { result?: string }) {
  const { rows } = await db.query(
    `SELECT p.id::text, e.employee_code, e.name AS employee_name, e.department, p.action, p.server_time_utc,
            to_char(p.server_time_utc AT TIME ZONE e.timezone, 'YYYY-MM-DD HH24:MI') AS local_time,
            l.name AS location_name, p.distance_m, p.gps_accuracy_m, p.result, p.refusal_reason,
            p.is_exempt, p.is_offline, p.is_offsite, p.needs_review, p.device_id
       FROM punches p
       JOIN employees e ON e.id = p.employee_id
       LEFT JOIN locations l ON l.id = p.matched_location_id
      WHERE (p.server_time_utc AT TIME ZONE e.timezone)::date
              BETWEEN COALESCE($2::date, ($1::timestamptz AT TIME ZONE e.timezone)::date)
                  AND COALESCE($3::date, ($1::timestamptz AT TIME ZONE e.timezone)::date)
        AND ($4::text IS NULL OR e.employee_code = $4)
        AND ($5::text IS NULL OR e.department = $5)
        AND ($6::uuid IS NULL OR p.matched_location_id = $6)
        AND ($7::text IS NULL OR p.result = $7)
      ORDER BY p.server_time_utc DESC, p.id DESC
      LIMIT 20000`,
    [now, f.from ?? null, f.to ?? null, f.employeeCode ?? null, f.department ?? null, f.locationId ?? null, f.result ?? null],
  );
  return rows.map((r) => ({
    id: r.id,
    employeeCode: r.employee_code,
    employeeName: r.employee_name,
    department: r.department,
    action: r.action,
    serverTime: new Date(r.server_time_utc).toISOString(),
    localTime: r.local_time,
    locationName: r.location_name,
    distanceM: r.distance_m === null ? null : Math.round(r.distance_m),
    gpsAccuracyM: r.gps_accuracy_m === null ? null : Math.round(r.gps_accuracy_m),
    result: r.result,
    refusalReason: r.refusal_reason,
    isExempt: r.is_exempt,
    isOffline: r.is_offline,
    isOffsite: r.is_offsite,
    needsReview: r.needs_review,
    deviceId: r.device_id,
  }));
}

export async function dailyRegister(db: Db, now: Date, f: ReportFilters) {
  const { rows } = await db.query(
    `WITH bounds AS (
       SELECT COALESCE($2::date, ($1::timestamptz AT TIME ZONE 'UTC')::date - 1) AS lo,
              COALESCE($3::date, ($1::timestamptz AT TIME ZONE 'UTC')::date + 1) AS hi
     ),
     emps AS (
       SELECT e.id, e.employee_code, e.name, e.department, e.timezone, e.primary_location_id,
              ($1::timestamptz AT TIME ZONE e.timezone)::date AS today
         FROM employees e
        WHERE e.status = 'active'
          AND ($4::text IS NULL OR e.employee_code = $4)
          AND ($5::text IS NULL OR e.department = $5)
          AND ($6::uuid IS NULL OR e.primary_location_id = $6
               OR EXISTS (SELECT 1 FROM employee_locations el WHERE el.employee_id = e.id AND el.location_id = $6))
     ),
     days AS (
       SELECT generate_series(lo, hi, interval '1 day')::date AS d FROM bounds
     ),
     p AS (
       SELECT p.id, p.employee_id, p.action, p.server_time_utc, p.is_exempt, p.matched_location_id,
              (p.server_time_utc AT TIME ZONE em.timezone)::date AS local_d
         FROM punches p
         JOIN emps em ON em.id = p.employee_id, bounds
        WHERE p.result = 'accepted'
          AND p.server_time_utc >= (bounds.lo - 2)::timestamp AT TIME ZONE 'UTC'
          AND p.server_time_utc <  (bounds.hi + 3)::timestamp AT TIME ZONE 'UTC'
     ),
     pw AS (
       -- A check-out belongs to the day of the check-in before it (night shifts),
       -- unless that check-in is more than a day earlier.
       SELECT p.*, max(CASE WHEN action = 'in' THEN local_d END)
                     OVER (PARTITION BY employee_id ORDER BY server_time_utc, id ROWS UNBOUNDED PRECEDING) AS last_in_d
         FROM p
     ),
     agg AS (
       SELECT employee_id,
              CASE WHEN last_in_d IS NULL OR local_d - last_in_d > 1 THEN local_d ELSE last_in_d END AS work_d,
              min(server_time_utc) FILTER (WHERE action = 'in')  AS first_in,
              max(server_time_utc) FILTER (WHERE action = 'in')  AS last_in,
              max(server_time_utc) FILTER (WHERE action = 'out') AS last_out,
              (array_agg(action ORDER BY server_time_utc DESC, id DESC))[1] AS last_action,
              bool_and(is_exempt) AS all_exempt,
              (array_agg(matched_location_id ORDER BY server_time_utc) FILTER (WHERE matched_location_id IS NOT NULL))[1] AS loc
         FROM pw
        GROUP BY 1, 2
     )
     SELECT to_char(days.d, 'YYYY-MM-DD') AS date, e.employee_code, e.name AS employee_name, e.department,
            l.name AS location_name,
            to_char(a.first_in AT TIME ZONE e.timezone, 'HH24:MI') AS first_in,
            to_char(a.last_out AT TIME ZONE e.timezone, 'HH24:MI') AS last_out,
            CASE WHEN a.last_out > a.first_in
                 THEN round((extract(epoch FROM a.last_out - a.first_in) / 3600.0)::numeric, 2)::float8 END AS hours_worked,
            CASE WHEN a.employee_id IS NULL THEN 'absent'
                 WHEN a.all_exempt THEN 'exempt'
                 WHEN a.last_action = 'in' AND $1::timestamptz - a.last_in > make_interval(hours => $7) THEN 'missed_checkout'
                 ELSE 'present' END AS status
       FROM emps e
       CROSS JOIN days
       LEFT JOIN agg a ON a.employee_id = e.id AND a.work_d = days.d
       LEFT JOIN locations l ON l.id = COALESCE(a.loc, e.primary_location_id)
      WHERE days.d BETWEEN COALESCE($2::date, e.today) AND COALESCE($3::date, e.today)
      ORDER BY days.d, e.employee_code`,
    [now, f.from ?? null, f.to ?? null, f.employeeCode ?? null, f.department ?? null, f.locationId ?? null, MISSED_CHECKOUT_HOURS],
  );
  return rows.map((r) => ({
    date: r.date,
    employeeCode: r.employee_code,
    employeeName: r.employee_name,
    department: r.department,
    locationName: r.location_name,
    firstIn: r.first_in,
    lastOut: r.last_out,
    hoursWorked: r.hours_worked === null ? null : Number(r.hours_worked),
    status: r.status as 'present' | 'absent' | 'missed_checkout' | 'exempt',
  }));
}

export async function whoIsIn(db: Db, now: Date, f: ReportFilters = {}) {
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (p.employee_id) e.employee_code, e.name AS employee_name, e.department, e.timezone,
              l.name AS location_name, p.matched_location_id, p.action, p.server_time_utc,
              to_char(p.server_time_utc AT TIME ZONE e.timezone, 'YYYY-MM-DD HH24:MI') AS local_time
         FROM punches p
         JOIN employees e ON e.id = p.employee_id
         LEFT JOIN locations l ON l.id = p.matched_location_id
        WHERE p.result = 'accepted' AND e.status = 'active'
          AND ($1::text IS NULL OR e.employee_code = $1)
          AND ($2::text IS NULL OR e.department = $2)
        ORDER BY p.employee_id, p.server_time_utc DESC, p.id DESC
     ) last
     WHERE action = 'in' AND ($3::uuid IS NULL OR matched_location_id = $3::uuid)
     ORDER BY employee_code`,
    [f.employeeCode ?? null, f.department ?? null, f.locationId ?? null],
  );
  return rows.map((r) => ({
    employeeCode: r.employee_code,
    employeeName: r.employee_name,
    department: r.department,
    locationName: r.location_name,
    checkInTime: new Date(r.server_time_utc).toISOString(),
    localTime: r.local_time,
    hoursSoFar: hoursBetween(new Date(r.server_time_utc), now),
  }));
}

export async function dashboard(db: Db, now: Date) {
  const { rows } = await db.query(
    `SELECT
       (SELECT count(*) FROM employees WHERE status = 'active')::int AS active_employees,
       (SELECT count(DISTINCT p.employee_id) FROM punches p JOIN employees e ON e.id = p.employee_id
         WHERE p.result = 'accepted' AND p.action = 'in' AND e.status = 'active'
           AND (p.server_time_utc AT TIME ZONE e.timezone)::date = ($1::timestamptz AT TIME ZONE e.timezone)::date)::int AS present_today,
       (SELECT count(*) FROM punches p JOIN employees e ON e.id = p.employee_id
         WHERE p.result = 'refused'
           AND (p.server_time_utc AT TIME ZONE e.timezone)::date = ($1::timestamptz AT TIME ZONE e.timezone)::date)::int AS refused_today`,
    [now],
  );
  const inNow = await whoIsIn(db, now);
  return {
    activeEmployees: rows[0].active_employees,
    checkedInNow: inNow.length,
    presentToday: rows[0].present_today,
    refusedToday: rows[0].refused_today,
    missedCheckouts: inNow.filter((r) => r.hoursSoFar > MISSED_CHECKOUT_HOURS).length,
  };
}
