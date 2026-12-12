# Aria Time API contract

All requests and responses are JSON unless noted. Times are ISO-8601 UTC strings (`serverTime`)
plus, where useful, a display string in the employee's local time zone (`localTime`, `YYYY-MM-DD HH:mm`).
Dates in query strings are `YYYY-MM-DD`, inclusive, and are interpreted in each employee's local time zone.

Errors: HTTP 4xx/5xx with `{ "error": "<code>", "message"?: "<human text>" }`.
Validation errors are 400. Missing/invalid token is 401. Wrong kind of user is 403.

Auth: `Authorization: Bearer <token>`. Employee tokens (mobile app) and admin tokens (HR website)
are different kinds; neither works on the other's routes.

The HR website is served by the API server at `/portal/`. In development the website's dev
server proxies `/auth`, `/me`, `/devices`, `/punches`, `/admin` and `/health` to `http://localhost:3000`.

---

## Mobile app (employee) endpoints

### `POST /auth/login`
Body `{ employeeCode: string, pin: string }` → 200 `{ token }`, or 401 `{ error: "invalid_login" }`.
The PIN is set per employee by HR in the website. Exited employees can't sign in.

### `POST /devices/register` (employee)
Body `{ deviceId: string }` → 200 `{ ok: true }` when this phone is now (or already) the registered one;
409 `{ error: "device_already_registered", message }` if another phone is registered.

### `GET /me` (employee)
```json
{
  "employeeCode": "E001", "name": "…", "attendanceMode": "onsite|multisite|exempt",
  "exemptToday": false,
  "timezone": "Asia/Riyadh", "registeredDeviceId": "…|null",
  "checkedIn": true,
  "lastPunch": { "action": "in|out", "at": "ISO", "locationId": "…|null" } ,
  "allowedLocations": [ { "id": "…", "name": "Head Office", "timezone": "…",
      "fence": { "kind": "circle", "centre": { "lat": 0, "lng": 0 }, "radiusM": 150 }
            | { "kind": "polygon", "ring": [ { "lat": 0, "lng": 0 } ] },
      "maxGpsAccuracyM": 50, "offsiteCheckoutRule": "block|flag" } ]
}
```
`exemptToday` true means: don't read location for this employee's punches.

### `POST /punches` (employee)
Body:
```json
{ "action": "in|out", "deviceId": "…",
  "lat": 0, "lng": 0, "accuracyM": 10,
  "mockLocation": false, "rooted": false,
  "deviceTime": "ISO", "appVersion": "0.1.0" }
```
Location fields are omitted for exempt employees. Response 200:
```json
{ "result": "accepted|refused|ignored", "reason": "…(when not accepted)",
  "message": "Checked in at Head Office, 07:02",
  "matchedLocationId": "…|null", "distanceM": 0, "isExempt": false, "flags": ["offsite"] }
```
Show `message` to the employee as-is. Refusal reasons: `account_inactive`, `device_not_registered`,
`already_checked_in`, `not_checked_in`, `spoofing`, `location_missing`, `no_locations`,
`gps_inaccurate`, `outside_geofence`; `ignored` has reason `double_tap`.

### `POST /punches/batch` (employee) — punches saved while offline
Body `{ "punches": [ { …same fields as POST /punches…, "capturedAgoMs": 125000 } ] }`, oldest first, max 50.
`capturedAgoMs` = how long ago the punch was made, measured on the phone just before sending.
The server records time = (server receive time − capturedAgoMs), marks the punch offline, and validates
it with the same rules. Punches older than 24 h are flagged for HR review.
Response 200 `{ "results": [ <same shape as POST /punches response>, … ] }` in the same order.

### `GET /me/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD` (employee)
Default: the last 30 days. Response:
```json
{ "punches": [ { "action": "in|out", "serverTime": "ISO", "localTime": "2026-12-10 07:02",
    "result": "accepted|refused", "reason": "…|null", "locationName": "…|null",
    "isExempt": false, "isOffline": false } ] }
```
Newest first.

---

## HR website (admin) endpoints

All under `/admin`, admin token required (except login).

### `POST /admin/login`
Body `{ email, password }` → `{ token, user: { id, email, name, role } }`, or 401.
### `GET /admin/me` → `{ id, email, name, role }`

Roles: in this version only `hr_admin` exists and has full access. Scoped roles from the spec
(`location_admin`, `manager`) come later.

### Locations
Location object:
```json
{ "id": "uuid", "code": "HO-RUH", "name": "Head Office",
  "type": "office|factory|warehouse|project_site|other",
  "parentLocationId": "uuid|null", "country": "SA", "city": "…|null", "address": "…|null",
  "timezone": "Asia/Riyadh",
  "fenceType": "circle|polygon", "centreLat": 24.7, "centreLng": 46.6, "radiusM": 150,
  "polygon": null,
  "maxGpsAccuracyM": 50, "offsiteCheckoutRule": "block|flag",
  "shiftStartTime": "08:00|null", "graceMinutes": 10, "isActive": true }
```
`polygon` is a GeoJSON Polygon (`{ "type": "Polygon", "coordinates": [[[lng, lat], …]] }`), required
when `fenceType` is `polygon`. Circle radius is 30–3000 m.

- `GET /admin/locations` → `{ rows: Location[] }` (sorted by name)
- `POST /admin/locations` body Location without `id` → 201 Location. 409 `{ error: "duplicate_code" }`.
- `PUT /admin/locations/:id` body Location without `id` → 200 Location. Geofence changes are logged.

Locations are never deleted; set `isActive: false`.

### Employees
Employee object:
```json
{ "id": "uuid", "employeeCode": "E001", "name": "…", "email": "…|null", "mobile": "…|null",
  "department": "…|null", "designation": "…|null", "legalEntity": "…|null", "country": "…|null",
  "timezone": "Asia/Riyadh", "primaryLocationId": "uuid|null", "extraLocationIds": ["uuid"],
  "attendanceMode": "onsite|multisite|exempt", "status": "active|on_leave|exited",
  "registeredDeviceId": "…|null", "hasPin": true }
```
- `GET /admin/employees?search=` → `{ rows: Employee[] }` (search matches code, name, email, department)
- `POST /admin/employees` body Employee without `id`, `registeredDeviceId`, `hasPin`; optional `pin` → 201 Employee. 409 `duplicate_code`.
- `PUT /admin/employees/:id` same body → 200 Employee
- `POST /admin/employees/:id/device-reset` → 200 Employee (clears `registeredDeviceId`)
- `POST /admin/employees/:id/pin` body `{ pin }` (4–8 digits) → 200 `{ ok: true }`

### Exemptions
```json
{ "id": "uuid", "employeeId": "uuid", "employeeCode": "E003", "employeeName": "…",
  "reason": "remote_work|business_travel|field_role|medical|other",
  "startDate": "2026-12-01", "endDate": "2027-01-31|null",
  "status": "approved|ended", "approvedBy": "admin email", "createdAt": "ISO" }
```
- `GET /admin/exemptions` → `{ rows }` newest first
- `POST /admin/exemptions` body `{ employeeId, reason, startDate, endDate|null }` → 201 Exemption
- `POST /admin/exemptions/:id/end` → 200 Exemption (status `ended`)

An exemption only applies to employees whose attendance mode is `exempt`.

### Attendance and reports
Common filters (all optional): `from`, `to` (default today), `employeeCode`, `department`, `locationId`.
Add `format=csv` to any of these to download a CSV file instead of JSON.

- `GET /admin/punches?…&result=accepted|refused` → `{ rows: [ { id, employeeCode, employeeName, department,
  action, serverTime, localTime, locationName, distanceM, gpsAccuracyM, result, refusalReason,
  isExempt, isOffline, isOffsite, needsReview, deviceId } ] }` newest first. (Punch detail / refused attempts.)
- `GET /admin/reports/daily-register?…` → `{ rows: [ { date, employeeCode, employeeName, department,
  locationName, firstIn, lastOut, hoursWorked, status } ] }` one row per active employee per day;
  `firstIn`/`lastOut` are `HH:mm` local or null; `hoursWorked` number (2 dp) or null;
  `status` is `present|absent|missed_checkout|exempt`.
- `GET /admin/reports/who-is-in` → `{ rows: [ { employeeCode, employeeName, department, locationName,
  checkInTime, localTime, hoursSoFar } ] }`
- `GET /admin/dashboard` → `{ activeEmployees, checkedInNow, presentToday, refusedToday, missedCheckouts }`

### Admin users
- `GET /admin/users` → `{ rows: [ { id, email, name, role, isActive } ] }`
- `POST /admin/users` body `{ email, name, password, role }` → 201 user (password ≥ 10 chars)
- `PUT /admin/users/:id` body `{ name?, role?, isActive?, password? }` → 200 user
  409 `min_admins` if deactivating would leave fewer than 2 active HR admins (spec: never locked out);
  409 `cannot_deactivate_self` for your own account.

### Audit log
- `GET /admin/audit?limit=200` → `{ rows: [ { at, userEmail, action, entity, entityId, oldValues, newValues } ] }`
