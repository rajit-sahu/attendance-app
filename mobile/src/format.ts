// Display helpers (pure; see __tests__/format-test.ts).

/** "3 h 05 min", "45 min", "0 min". Negative durations (phone clock behind) show as 0 min. */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return `${hours} h ${String(minutes).padStart(2, '0')} min`;
}

/** 24-hour "HH:mm" in the phone's time zone. */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "YYYY-MM-DD HH:mm" in the phone's time zone. */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${date} ${formatClock(ms)}`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const REASON_TEXT: Record<string, string> = {
  account_inactive: 'Account not active',
  device_not_registered: 'Not your registered phone',
  already_checked_in: 'Already checked in',
  not_checked_in: 'Not checked in',
  spoofing: 'Fake location or rooted phone detected',
  location_missing: 'No location sent',
  no_locations: 'No workplace assigned',
  gps_inaccurate: 'GPS not accurate enough',
  outside_geofence: 'Outside the workplace area',
  double_tap: 'Double tap ignored',
};

/** Plain words for a refusal reason code from the server (unknown codes are shown tidied up). */
export function reasonText(reason: string | null | undefined): string {
  if (!reason) return 'Refused';
  return REASON_TEXT[reason] ?? reason.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
