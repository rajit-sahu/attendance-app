// Offline queue persistence + flushing, against in-memory AsyncStorage and a fake batch endpoint.

import type { BatchPunch, PunchBody, PunchResult } from '../src/api';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockUuid}` }));

const mockPostPunchBatch = jest.fn<Promise<{ results: PunchResult[] }>, [string, BatchPunch[]]>();
jest.mock('../src/api', () => {
  const actual = jest.requireActual('../src/api');
  return { ...actual, postPunchBatch: (token: string, punches: BatchPunch[]) => mockPostPunchBatch(token, punches) };
});

// Imported after the mocks above.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, NetworkError } from '../src/api';
import { flushQueue, getPendingPunches, savePunchOffline } from '../src/offline/queueStore';

function punch(action: 'in' | 'out'): PunchBody {
  return { action, deviceId: 'dev', deviceTime: '2026-12-10T04:00:00.000Z', appVersion: '0.1.0' };
}

function accept(punches: BatchPunch[]) {
  return { results: punches.map(() => ({ result: 'accepted' as const, message: 'ok' })) };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  mockPostPunchBatch.mockReset();
  mockUuid = 0;
});

it('sends oldest first with capturedAgoMs and empties the queue on success', async () => {
  const now = Date.now();
  await savePunchOffline('E001', punch('out'), now - 60_000);
  await savePunchOffline('E001', punch('in'), now - 120_000);
  mockPostPunchBatch.mockImplementation(async (_t, p) => accept(p));

  const result = await flushQueue('tok', 'E001');

  expect(mockPostPunchBatch).toHaveBeenCalledTimes(1);
  const [token, sent] = mockPostPunchBatch.mock.calls[0];
  expect(token).toBe('tok');
  expect(sent.map((p) => p.action)).toEqual(['in', 'out']);
  expect(sent[0].capturedAgoMs).toBeGreaterThanOrEqual(120_000);
  expect(sent[0].capturedAgoMs).toBeLessThan(125_000);
  expect(result).toMatchObject({ remaining: 0, failure: null });
  expect(result.delivered).toHaveLength(2);
  expect(await getPendingPunches('E001')).toEqual([]);
});

it('splits more than 50 punches into several requests', async () => {
  for (let i = 0; i < 120; i++) await savePunchOffline('E001', punch(i % 2 ? 'out' : 'in'), 1_000 + i);
  mockPostPunchBatch.mockImplementation(async (_t, p) => accept(p));

  const result = await flushQueue('tok', 'E001');

  expect(mockPostPunchBatch.mock.calls.map(([, p]) => p.length)).toEqual([50, 50, 20]);
  expect(result.remaining).toBe(0);
});

it('keeps everything when offline', async () => {
  await savePunchOffline('E001', punch('in'), 1_000);
  mockPostPunchBatch.mockRejectedValue(new NetworkError('No response from server'));

  const result = await flushQueue('tok', 'E001');

  expect(result.failure?.kind).toBe('offline');
  expect(result.remaining).toBe(1);
  expect(await getPendingPunches('E001')).toHaveLength(1);
});

it('keeps punches on 401 and on server errors', async () => {
  await savePunchOffline('E001', punch('in'), 1_000);

  mockPostPunchBatch.mockRejectedValueOnce(new ApiError(401, 'unauthorized', null));
  expect((await flushQueue('tok', 'E001')).failure?.kind).toBe('unauthorized');

  mockPostPunchBatch.mockRejectedValueOnce(new ApiError(500, 'internal', null));
  expect((await flushQueue('tok', 'E001')).failure?.kind).toBe('retry_later');

  expect(await getPendingPunches('E001')).toHaveLength(1);
});

it('drops a batch the server rejects outright, so later punches are not blocked', async () => {
  await savePunchOffline('E001', punch('in'), 1_000);
  mockPostPunchBatch.mockRejectedValue(new ApiError(400, 'validation', 'bad punch'));

  const result = await flushQueue('tok', 'E001');

  expect(result.failure).toEqual({ kind: 'rejected', message: 'bad punch', discarded: 1 });
  expect(await getPendingPunches('E001')).toEqual([]);
});

it('only sends the signed-in employee’s punches', async () => {
  await savePunchOffline('E001', punch('in'), 1_000);
  await savePunchOffline('E002', punch('in'), 2_000);
  mockPostPunchBatch.mockImplementation(async (_t, p) => accept(p));

  await flushQueue('tok', 'E001');

  expect(mockPostPunchBatch.mock.calls[0][1]).toHaveLength(1);
  expect(await getPendingPunches('E001')).toEqual([]);
  expect(await getPendingPunches('E002')).toHaveLength(1);
});

it('does not lose a punch saved while a batch is in flight, and shares concurrent flushes', async () => {
  await savePunchOffline('E001', punch('in'), 1_000);
  let release!: () => void;
  mockPostPunchBatch.mockImplementationOnce(
    (_t, p) => new Promise((resolve) => (release = () => resolve(accept(p)))),
  );

  const first = flushQueue('tok', 'E001');
  const second = flushQueue('tok', 'E001');
  expect(second).toBe(first);

  await new Promise((r) => setTimeout(r, 0));
  await savePunchOffline('E001', punch('out'), 5_000); // saved mid-flight
  mockPostPunchBatch.mockRejectedValue(new NetworkError('offline')); // the loop's next request fails
  release();
  const result = await first;

  expect(mockPostPunchBatch).toHaveBeenCalledTimes(2);
  expect(result.delivered).toHaveLength(1);
  const left = await getPendingPunches('E001');
  expect(left.map((p) => p.punch.action)).toEqual(['out']);
});
