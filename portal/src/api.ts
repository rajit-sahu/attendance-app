// All HTTP calls to the Aria Time API server, typed to docs/api.md
// ("HR website (admin) endpoints"). Paths are relative: in production the portal is
// served by the API server at /portal/ (same origin); in development Vite proxies them.

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** In this version only `hr_admin` exists and has full access. */
export type AdminRole = 'hr_admin'

export interface AdminUser {
  id: string
  email: string
  name: string
  role: AdminRole
}

export interface AdminUserRow extends AdminUser {
  isActive: boolean
}

export interface LoginResponse {
  token: string
  user: AdminUser
}

export interface NewAdminUser {
  email: string
  name: string
  /** At least 10 characters. */
  password: string
  role: AdminRole
}

export interface AdminUserUpdate {
  name?: string
  role?: AdminRole
  isActive?: boolean
  password?: string
}

export type LocationType = 'office' | 'factory' | 'warehouse' | 'project_site' | 'other'
export type FenceType = 'circle' | 'polygon'
export type OffsiteCheckoutRule = 'block' | 'flag'

/** GeoJSON Polygon. Positions are [lng, lat]; the ring is closed (first = last). */
export interface GeoJsonPolygon {
  type: 'Polygon'
  coordinates: [number, number][][]
}

export interface Location {
  id: string
  code: string
  name: string
  type: LocationType
  parentLocationId: string | null
  country: string
  city: string | null
  address: string | null
  timezone: string
  fenceType: FenceType
  /** Set for circle fences; null for polygon fences. */
  centreLat: number | null
  centreLng: number | null
  /** 30 to 3000 m for circle fences; null for polygon fences. */
  radiusM: number | null
  /** Required when fenceType is 'polygon'; null for circles. */
  polygon: GeoJsonPolygon | null
  maxGpsAccuracyM: number
  offsiteCheckoutRule: OffsiteCheckoutRule
  /** "HH:mm" or null */
  shiftStartTime: string | null
  graceMinutes: number
  isActive: boolean
}

export type LocationInput = Omit<Location, 'id'>

export type AttendanceMode = 'onsite' | 'multisite' | 'exempt'
export type EmployeeStatus = 'active' | 'on_leave' | 'exited'

export interface Employee {
  id: string
  employeeCode: string
  name: string
  email: string | null
  mobile: string | null
  department: string | null
  designation: string | null
  legalEntity: string | null
  country: string | null
  timezone: string
  primaryLocationId: string | null
  extraLocationIds: string[]
  attendanceMode: AttendanceMode
  status: EmployeeStatus
  registeredDeviceId: string | null
  hasPin: boolean
}

export type EmployeeInput = Omit<Employee, 'id' | 'registeredDeviceId' | 'hasPin'> & {
  /** Optional initial PIN (4-8 digits). */
  pin?: string
}

export type ExemptionReason = 'remote_work' | 'business_travel' | 'field_role' | 'medical' | 'other'
export type ExemptionStatus = 'approved' | 'ended'

export interface Exemption {
  id: string
  employeeId: string
  employeeCode: string
  employeeName: string
  reason: ExemptionReason
  /** YYYY-MM-DD */
  startDate: string
  /** YYYY-MM-DD or null (open-ended) */
  endDate: string | null
  status: ExemptionStatus
  /** Admin email */
  approvedBy: string
  /** ISO */
  createdAt: string
}

export interface ExemptionInput {
  employeeId: string
  reason: ExemptionReason
  startDate: string
  endDate: string | null
}

/** Common filters for attendance and reports. Dates are YYYY-MM-DD, inclusive. */
export interface ReportFilters {
  from?: string
  to?: string
  employeeCode?: string
  department?: string
  locationId?: string
}

export type PunchResult = 'accepted' | 'refused'

export interface PunchFilters extends ReportFilters {
  result?: PunchResult
}

export interface PunchRow {
  /** Type not stated in the contract (the database uses a serial number). */
  id: string | number
  employeeCode: string
  employeeName: string
  department: string | null
  action: 'in' | 'out'
  /** ISO UTC */
  serverTime: string
  /** "YYYY-MM-DD HH:mm" in the employee's time zone */
  localTime: string
  locationName: string | null
  distanceM: number | null
  gpsAccuracyM: number | null
  result: PunchResult
  refusalReason: string | null
  isExempt: boolean
  isOffline: boolean
  isOffsite: boolean
  needsReview: boolean
  deviceId: string | null
}

export type RegisterStatus = 'present' | 'absent' | 'missed_checkout' | 'exempt'

export interface DailyRegisterRow {
  /** YYYY-MM-DD */
  date: string
  employeeCode: string
  employeeName: string
  department: string | null
  locationName: string | null
  /** "HH:mm" local, or null */
  firstIn: string | null
  lastOut: string | null
  /** Hours, 2 dp, or null */
  hoursWorked: number | null
  status: RegisterStatus
}

export interface WhoIsInRow {
  employeeCode: string
  employeeName: string
  department: string | null
  locationName: string | null
  /** Check-in time (ISO UTC) */
  checkInTime: string
  /** Check-in time as "YYYY-MM-DD HH:mm" in the employee's time zone */
  localTime: string
  hoursSoFar: number
}

export interface DashboardFigures {
  activeEmployees: number
  checkedInNow: number
  presentToday: number
  refusedToday: number
  missedCheckouts: number
}

export interface AuditRow {
  /** ISO */
  at: string
  userEmail: string | null
  action: string
  entity: string
  entityId: string | null
  oldValues: Record<string, unknown> | null
  newValues: Record<string, unknown> | null
}

interface Rows<T> {
  rows: T[]
}

// ---------------------------------------------------------------------------
// Token storage and 401 handling
// ---------------------------------------------------------------------------

const TOKEN_KEY = 'ariaTime.adminToken'

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore
  }
}

let unauthorizedHandler: (() => void) | null = null

/** Called whenever the server answers 401 to an authenticated call (token missing/expired). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const ERROR_TEXT: Record<string, string> = {
  invalid_login: 'Wrong email or password.',
  duplicate_code: 'That code is already in use. Codes must be unique.',
  network_error: 'Could not reach the server. Check your connection and try again.',
  unauthorized: 'Your session has ended. Please sign in again.',
  forbidden: 'You do not have permission to do that.',
  not_found: 'Not found. It may have been changed by someone else; reload the page.',
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message?: string) {
    super(message || ERROR_TEXT[code] || describeCode(code, status))
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

function describeCode(code: string, status: number): string {
  const words = code.replace(/_/g, ' ')
  const text = words.charAt(0).toUpperCase() + words.slice(1)
  return status ? `${text} (HTTP ${status}).` : `${text}.`
}

/** Text to show the user for any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return 'Something went wrong.'
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

type QueryValue = string | number | boolean | null | undefined

export function buildQuery(params: Record<string, QueryValue>): string {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    q.set(key, String(value))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT'
  body?: unknown
  /** Don't treat 401 as "session ended" (used by the login call). */
  noAuthRedirect?: boolean
}

async function send(path: string, opts: RequestOptions, accept: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: accept }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'network_error')
  }

  if (!res.ok) {
    let code = res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : res.status === 404 ? 'not_found' : 'error'
    let message: string | undefined
    try {
      const body = (await res.json()) as { error?: unknown; message?: unknown }
      if (typeof body.error === 'string') code = body.error
      if (typeof body.message === 'string') message = body.message
    } catch {
      // not JSON
    }
    if (res.status === 401 && !opts.noAuthRedirect) {
      clearToken()
      unauthorizedHandler?.()
    }
    throw new ApiError(res.status, code, message)
  }
  return res
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await send(path, opts, 'application/json')
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

async function rows<T>(path: string): Promise<T[]> {
  const body = await request<Rows<T>>(path)
  return body.rows ?? []
}

function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
      // fall through
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header)
  return plain ? plain[1].trim() : null
}

/**
 * Fetch a CSV (same query plus format=csv) with the auth header and save it as a file.
 * A plain link can't send the Authorization header, hence the blob download.
 */
export async function downloadCsv(
  path: string,
  params: Record<string, QueryValue>,
  fallbackName: string,
): Promise<void> {
  const res = await send(path + buildQuery({ ...params, format: 'csv' }), {}, 'text/csv, */*')
  const blob = await res.blob()
  const name = filenameFromDisposition(res.headers.get('Content-Disposition')) ?? fallbackName
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

// Auth
export function login(email: string, password: string): Promise<LoginResponse> {
  return request<LoginResponse>('/admin/login', {
    method: 'POST',
    body: { email, password },
    noAuthRedirect: true,
  })
}

export function getMe(): Promise<AdminUser> {
  return request<AdminUser>('/admin/me')
}

// Locations
export function listLocations(): Promise<Location[]> {
  return rows<Location>('/admin/locations')
}

export function createLocation(input: LocationInput): Promise<Location> {
  return request<Location>('/admin/locations', { method: 'POST', body: input })
}

export function updateLocation(id: string, input: LocationInput): Promise<Location> {
  return request<Location>(`/admin/locations/${encodeURIComponent(id)}`, { method: 'PUT', body: input })
}

// Employees
export function listEmployees(search?: string): Promise<Employee[]> {
  return rows<Employee>('/admin/employees' + buildQuery({ search }))
}

export function createEmployee(input: EmployeeInput): Promise<Employee> {
  return request<Employee>('/admin/employees', { method: 'POST', body: input })
}

export function updateEmployee(id: string, input: EmployeeInput): Promise<Employee> {
  return request<Employee>(`/admin/employees/${encodeURIComponent(id)}`, { method: 'PUT', body: input })
}

export function resetDevice(id: string): Promise<Employee> {
  return request<Employee>(`/admin/employees/${encodeURIComponent(id)}/device-reset`, { method: 'POST' })
}

export function setPin(id: string, pin: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/admin/employees/${encodeURIComponent(id)}/pin`, {
    method: 'POST',
    body: { pin },
  })
}

// Exemptions
export function listExemptions(): Promise<Exemption[]> {
  return rows<Exemption>('/admin/exemptions')
}

export function createExemption(input: ExemptionInput): Promise<Exemption> {
  return request<Exemption>('/admin/exemptions', { method: 'POST', body: input })
}

export function endExemption(id: string): Promise<Exemption> {
  return request<Exemption>(`/admin/exemptions/${encodeURIComponent(id)}/end`, { method: 'POST' })
}

// Attendance and reports
export const PUNCHES_PATH = '/admin/punches'
export const DAILY_REGISTER_PATH = '/admin/reports/daily-register'

export function listPunches(filters: PunchFilters): Promise<PunchRow[]> {
  return rows<PunchRow>(PUNCHES_PATH + buildQuery({ ...filters }))
}

export function dailyRegister(filters: ReportFilters): Promise<DailyRegisterRow[]> {
  return rows<DailyRegisterRow>(DAILY_REGISTER_PATH + buildQuery({ ...filters }))
}

export function whoIsIn(): Promise<WhoIsInRow[]> {
  return rows<WhoIsInRow>('/admin/reports/who-is-in')
}

export function getDashboard(): Promise<DashboardFigures> {
  return request<DashboardFigures>('/admin/dashboard')
}

// Admin users
export function listUsers(): Promise<AdminUserRow[]> {
  return rows<AdminUserRow>('/admin/users')
}

export function createUser(input: NewAdminUser): Promise<AdminUserRow> {
  return request<AdminUserRow>('/admin/users', { method: 'POST', body: input })
}

export function updateUser(id: string, update: AdminUserUpdate): Promise<AdminUserRow> {
  return request<AdminUserRow>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body: update })
}

// Audit log
export function listAudit(limit = 200): Promise<AuditRow[]> {
  return rows<AuditRow>('/admin/audit' + buildQuery({ limit }))
}
