import type { PunchAction, PunchBody } from '../src/api';
import {
  MAX_BATCH_SIZE,
  classifyBatchFailure,
  effectiveStatus,
  enqueue,
  nextBatch,
  parseQueue,
  pendingFor,
  removeByIds,
  serializeQueue,
  toBatchPayload,
  type QueuedPunch,
} from '../src/offline/queueLogic';

function punch(action: PunchAction, extra: Partial<PunchBody> = {}): PunchBody {
  return {
    action,
    deviceId: 'device-1',
    lat: 24.7,
    lng: 46.6,
    accuracyM: 12,
    mockLocation: false,
    rooted: false,
    deviceTime: '2026-12-10T04:00:00.000Z',
    appVersion: '0.1.0',
    ...extra,
  };
}

function item(id: string, capturedAt: number, action: PunchAction = 'in', employeeCode = 'E001'): QueuedPunch {
  return { id, employeeCode, capturedAt, punch: punch(action) };
}

describe('parseQueue / serializeQueue', () => {
  it('round-trips and sorts oldest first', () => {
    const q = [item('b', 2000), item('a', 1000)];
    expect(parseQueue(serializeQueue(q)).map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('returns [] for missing or corrupt data', () => {
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue('')).toEqual([]);
    expect(parseQueue('not json')).toEqual([]);
    expect(parseQueue('{"a":1}')).toEqual([]);
  });

  it('drops malformed entries but keeps valid ones', () => {
    const raw = JSON.stringify([
      item('ok', 1000),
      { id: 'no-punch', employeeCode: 'E001', capturedAt: 5 },
      { id: 'bad-action', employeeCode: 'E001', capturedAt: 5, punch: { ...punch('in'), action: 'sideways' } },
      { id: 'bad-time', employeeCode: 'E001', capturedAt: 'yesterday', punch: punch('in') },
      null,
    ]);
    expect(parseQueue(raw).map((p) => p.id)).toEqual(['ok']);
  });
});

describe('enqueue', () => {
  it('keeps the queue ordered by capture time and does not mutate the input', () => {
    const q = [item('a', 1000), item('c', 3000)];
    const next = enqueue(q, item('b', 2000));
    expect(next.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(q.map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('replaces an item with the same id instead of duplicating it', () => {
    const q = enqueue([item('a', 1000)], item('a', 1000, 'out'));
    expect(q).toHaveLength(1);
    expect(q[0].punch.action).toBe('out');
  });

  it('keeps insertion order for identical timestamps', () => {
    const q = enqueue(enqueue([], item('first', 1000)), item('second', 1000));
    expect(q.map((p) => p.id)).toEqual(['first', 'second']);
  });
});

describe('pendingFor / nextBatch', () => {
  const mixed = [item('a', 1000, 'in', 'E001'), item('x', 1500, 'in', 'E002'), item('b', 2000, 'out', 'e001 ')];

  it('only returns the given employee (case/whitespace-insensitive)', () => {
    expect(pendingFor(mixed, 'E001').map((p) => p.id)).toEqual(['a', 'b']);
    expect(pendingFor(mixed, 'e002').map((p) => p.id)).toEqual(['x']);
    expect(pendingFor(mixed, 'E999')).toEqual([]);
  });

  it('caps a batch at 50, oldest first', () => {
    const many = Array.from({ length: 120 }, (_, i) => item(`p${i}`, 10_000 - i)); // stored newest first
    const batch = nextBatch(many, 'E001');
    expect(MAX_BATCH_SIZE).toBe(50);
    expect(batch).toHaveLength(50);
    expect(batch[0].capturedAt).toBe(10_000 - 119);
    for (let i = 1; i < batch.length; i++) expect(batch[i].capturedAt).toBeGreaterThan(batch[i - 1].capturedAt);
  });

  it('respects a custom max', () => {
    expect(nextBatch(mixed, 'E001', 1).map((p) => p.id)).toEqual(['a']);
    expect(nextBatch(mixed, 'E001', 0)).toEqual([]);
  });
});

describe('toBatchPayload', () => {
  it('adds capturedAgoMs measured from "now" and keeps all punch fields', () => {
    const payload = toBatchPayload([item('a', 1_000), item('b', 61_000, 'out')], 186_000);
    expect(payload).toEqual([
      { ...punch('in'), capturedAgoMs: 185_000 },
      { ...punch('out'), capturedAgoMs: 125_000 },
    ]);
  });

  it('never sends a negative age (phone clock moved backwards)', () => {
    expect(toBatchPayload([item('a', 5_000)], 1_000)[0].capturedAgoMs).toBe(0);
  });

  it('keeps an exempt punch free of location fields', () => {
    const exempt: QueuedPunch = {
      id: 'e',
      employeeCode: 'E003',
      capturedAt: 0,
      punch: { action: 'in', deviceId: 'd', deviceTime: '2026-12-10T04:00:00.000Z', appVersion: '0.1.0' },
    };
    const [sent] = toBatchPayload([exempt], 10);
    expect(Object.keys(sent).sort()).toEqual(['action', 'appVersion', 'capturedAgoMs', 'deviceId', 'deviceTime']);
  });
});

describe('removeByIds', () => {
  it('removes only the sent punches, keeping ones added meanwhile', () => {
    const q = [item('a', 1), item('b', 2), item('new', 3)];
    expect(removeByIds(q, ['a', 'b']).map((p) => p.id)).toEqual(['new']);
    expect(removeByIds(q, [])).toHaveLength(3);
  });
});

describe('classifyBatchFailure', () => {
  it.each([
    [null, 'offline'],
    [502, 'offline'],
    [503, 'offline'],
    [504, 'offline'],
    [401, 'unauthorized'],
    [408, 'retry_later'],
    [429, 'retry_later'],
    [500, 'retry_later'],
    [400, 'rejected'],
    [403, 'rejected'],
    [413, 'rejected'],
  ] as const)('status %p -> %p', (status, expected) => {
    expect(classifyBatchFailure(status)).toBe(expected);
  });
});

describe('effectiveStatus', () => {
  const checkedIn = { checkedIn: true, lastPunch: { action: 'in' as const, at: '2026-12-10T04:00:00.000Z' } };
  const checkedOut = { checkedIn: false, lastPunch: { action: 'out' as const, at: '2026-12-10T13:00:00.000Z' } };

  it('uses the server status when nothing is waiting', () => {
    expect(effectiveStatus(checkedIn, [])).toEqual({ checkedIn: true, since: Date.parse('2026-12-10T04:00:00.000Z') });
    expect(effectiveStatus(checkedOut, [])).toEqual({ checkedIn: false, since: null });
    expect(effectiveStatus(null, [])).toEqual({ checkedIn: false, since: null });
    expect(effectiveStatus({ checkedIn: false, lastPunch: null }, [])).toEqual({ checkedIn: false, since: null });
  });

  it('lets the newest waiting punch win over the server status', () => {
    expect(effectiveStatus(checkedOut, [item('a', 5_000, 'in')])).toEqual({ checkedIn: true, since: 5_000 });
    expect(effectiveStatus(checkedIn, [item('a', 5_000, 'in'), item('b', 9_000, 'out')])).toEqual({
      checkedIn: false,
      since: null,
    });
  });
});
