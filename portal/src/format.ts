// Display labels and small formatting helpers shared by the pages.
import type {
  AttendanceMode,
  EmployeeStatus,
  ExemptionReason,
  LocationType,
  OffsiteCheckoutRule,
  RegisterStatus,
} from './api'

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  office: 'Office',
  factory: 'Factory',
  warehouse: 'Warehouse',
  project_site: 'Project site',
  other: 'Other',
}

export const OFFSITE_RULE_LABELS: Record<OffsiteCheckoutRule, string> = {
  block: 'Block off-site check-out',
  flag: 'Allow and flag for HR',
}

export const OFFSITE_RULE_SHORT: Record<OffsiteCheckoutRule, string> = {
  block: 'Block',
  flag: 'Allow, flag',
}

export const MODE_LABELS: Record<AttendanceMode, string> = {
  onsite: 'On-site',
  multisite: 'Multi-site',
  exempt: 'Exempt (remote)',
}

export const MODE_HELP: Record<AttendanceMode, string> = {
  onsite: 'Must be inside the geofence of an assigned location.',
  multisite: 'Must be inside the geofence of any one of the assigned locations.',
  exempt: 'No geofence check and no location captured, while an exemption is in force.',
}

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  active: 'Active',
  on_leave: 'On leave',
  exited: 'Exited',
}

export const EXEMPTION_REASON_LABELS: Record<ExemptionReason, string> = {
  remote_work: 'Remote work',
  business_travel: 'Business travel',
  field_role: 'Field role',
  medical: 'Medical',
  other: 'Other',
}

export const REGISTER_STATUS_LABELS: Record<RegisterStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  missed_checkout: 'Missed check-out',
  exempt: 'Exempt',
}

/** Refusal reasons from POST /punches, in plain words. */
export const REFUSAL_REASON_LABELS: Record<string, string> = {
  account_inactive: 'Account not active',
  device_not_registered: 'Not the registered phone',
  already_checked_in: 'Already checked in',
  not_checked_in: 'Not checked in',
  spoofing: 'Fake location / rooted phone',
  location_missing: 'No location sent',
  no_locations: 'No assigned locations',
  gps_inaccurate: 'GPS not accurate enough',
  outside_geofence: 'Outside geofence',
  double_tap: 'Double tap (ignored)',
}

export function refusalLabel(reason: string | null): string {
  if (!reason) return ''
  return REFUSAL_REASON_LABELS[reason] ?? reason.replace(/_/g, ' ')
}

export const ROLE_LABELS: Record<string, string> = {
  hr_admin: 'HR admin',
  location_admin: 'Location admin',
  manager: 'Line manager',
}

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** Today's date as YYYY-MM-DD in the browser's time zone. */
export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** An ISO timestamp shown in the browser's local time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatNumber(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return ''
  return n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function formatHours(h: number | null | undefined): string {
  if (h === null || h === undefined) return ''
  return h.toFixed(2)
}

/** Empty string -> null, otherwise trimmed. */
export function blankToNull(s: string): string | null {
  const t = s.trim()
  return t === '' ? null : t
}

/** All IANA time zones the browser knows, for the time zone pickers. */
export function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC']
  }
}

/** The browser's own time zone, as a default for new records. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}
