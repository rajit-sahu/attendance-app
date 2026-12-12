// Pure logic for the offline punch queue: no storage, no network, no React Native imports,
// so it can be unit-tested directly (see __tests__/queueLogic-test.ts).

import type { BatchPunch, PunchAction, PunchBody } from '../api';

/** Server limit for POST /punches/batch. */
export const MAX_BATCH_SIZE = 50;

export interface QueuedPunch {
  /** Local id, used to remove the punch after the server has it. */
  id: string;
  /** Who made the punch, so a punch is only ever sent with that employee's token. */
  employeeCode: string;
  /** Date.now() on the phone at the moment the punch was made. */
  capturedAt: number;
  /** Exactly what would have been sent to POST /punches. */
  punch: PunchBody;
}

export function sameEmployee(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

function isQueuedPunch(value: unknown): value is QueuedPunch {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const punch = v.punch as Record<string, unknown> | null | undefined;
  return (
    typeof v.id === 'string' &&
    typeof v.employeeCode === 'string' &&
    typeof v.capturedAt === 'number' &&
    Number.isFinite(v.capturedAt) &&
    typeof punch === 'object' &&
    punch !== null &&
    (punch.action === 'in' || punch.action === 'out') &&
    typeof punch.deviceId === 'string'
  );
}

/** Oldest first; ties keep their original order (Array.prototype.sort is stable). */
function sortOldestFirst(queue: QueuedPunch[]): QueuedPunch[] {
  return [...queue].sort((a, b) => a.capturedAt - b.capturedAt);
}

/** Reads the stored JSON. Anything unreadable is dropped rather than crashing the app. */
export function parseQueue(raw: string | null | undefined): QueuedPunch[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return sortOldestFirst(data.filter(isQueuedPunch));
}

export function serializeQueue(queue: QueuedPunch[]): string {
  return JSON.stringify(queue);
}

export function enqueue(queue: QueuedPunch[], item: QueuedPunch): QueuedPunch[] {
  return sortOldestFirst([...queue.filter((q) => q.id !== item.id), item]);
}

/** This employee's waiting punches, oldest first. */
export function pendingFor(queue: QueuedPunch[], employeeCode: string): QueuedPunch[] {
  return sortOldestFirst(queue.filter((q) => sameEmployee(q.employeeCode, employeeCode)));
}

/** The next punches to send for this employee: oldest first, at most `max`. */
export function nextBatch(queue: QueuedPunch[], employeeCode: string, max: number = MAX_BATCH_SIZE): QueuedPunch[] {
  return pendingFor(queue, employeeCode).slice(0, Math.max(0, max));
}

/**
 * Builds the POST /punches/batch payload. `capturedAgoMs` is measured just before sending:
 * now - capturedAt, never negative (the phone clock may have been moved backwards).
 */
export function toBatchPayload(batch: QueuedPunch[], now: number): BatchPunch[] {
  return batch.map((item) => ({
    ...item.punch,
    capturedAgoMs: Math.max(0, Math.round(now - item.capturedAt)),
  }));
}

export function removeByIds(queue: QueuedPunch[], ids: readonly string[]): QueuedPunch[] {
  const sent = new Set(ids);
  return queue.filter((q) => !sent.has(q.id));
}

/** What to do when POST /punches/batch fails. */
export type BatchFailure =
  /** No response: keep the punches, try again when back online. */
  | 'offline'
  /** Token expired/revoked: keep the punches, send after the employee signs in again. */
  | 'unauthorized'
  /** Temporary server problem (5xx, 408, 429): keep the punches, try again later. */
  | 'retry_later'
  /** The server rejected the request itself (400, 403, 413, ...); resending the same punches can never succeed. */
  | 'rejected';

/** `status` is the HTTP status, or null when there was no response at all. */
export function classifyBatchFailure(status: number | null): BatchFailure {
  if (status === null) return 'offline';
  if (status === 502 || status === 503 || status === 504) return 'offline';
  if (status === 401) return 'unauthorized';
  if (status === 408 || status === 429 || status >= 500) return 'retry_later';
  return 'rejected';
}

export interface EffectiveStatus {
  checkedIn: boolean;
  /** When the current check-in started (ms since epoch), if checked in and known. */
  since: number | null;
}

/**
 * Status to show on the home screen. Punches still waiting in the queue are newer than anything
 * the server knows about, so the latest of them decides; otherwise the server's view (GET /me) does.
 */
export function effectiveStatus(
  server: { checkedIn: boolean; lastPunch: { action: PunchAction; at: string } | null } | null,
  pending: QueuedPunch[],
): EffectiveStatus {
  if (pending.length > 0) {
    const latest = sortOldestFirst(pending)[pending.length - 1];
    const checkedIn = latest.punch.action === 'in';
    return { checkedIn, since: checkedIn ? latest.capturedAt : null };
  }
  if (!server) return { checkedIn: false, since: null };
  if (!server.checkedIn) return { checkedIn: false, since: null };
  const at = server.lastPunch?.action === 'in' ? Date.parse(server.lastPunch.at) : NaN;
  return { checkedIn: true, since: Number.isFinite(at) ? at : null };
}
