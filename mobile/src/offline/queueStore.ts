// Offline punch queue: persistence (AsyncStorage) and sending (POST /punches/batch).
// The decisions themselves live in ./queueLogic.ts.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { describeError, isApiError, isNetworkError, postPunchBatch, type PunchBody, type PunchResult } from '../api';
import {
  classifyBatchFailure,
  enqueue,
  nextBatch,
  parseQueue,
  pendingFor,
  removeByIds,
  serializeQueue,
  toBatchPayload,
  type BatchFailure,
  type QueuedPunch,
} from './queueLogic';

const STORAGE_KEY = 'aria_time.punch_queue.v1';

// Every read-modify-write of the stored queue runs through this chain, so a punch saved while a
// batch is being sent is never lost by the batch's "remove sent punches" write.
let chain: Promise<unknown> = Promise.resolve();
function withLock<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

async function readQueue(): Promise<QueuedPunch[]> {
  return parseQueue(await AsyncStorage.getItem(STORAGE_KEY));
}

async function writeQueue(queue: QueuedPunch[]): Promise<void> {
  if (queue.length === 0) await AsyncStorage.removeItem(STORAGE_KEY);
  else await AsyncStorage.setItem(STORAGE_KEY, serializeQueue(queue));
}

/** Saves a punch that couldn't be sent. `capturedAt` is when the employee pressed the button. */
export function savePunchOffline(employeeCode: string, punch: PunchBody, capturedAt: number): Promise<QueuedPunch> {
  const item: QueuedPunch = { id: Crypto.randomUUID(), employeeCode, capturedAt, punch };
  return withLock(async () => {
    await writeQueue(enqueue(await readQueue(), item));
    return item;
  });
}

/** This employee's punches still waiting to be sent, oldest first. */
export async function getPendingPunches(employeeCode: string): Promise<QueuedPunch[]> {
  return pendingFor(await withLock(readQueue), employeeCode);
}

export interface FlushResult {
  /** Punches the server has now received (accepted, refused or ignored), with its answer for each. */
  delivered: { queued: QueuedPunch; result: PunchResult | null }[];
  /** Punches still waiting after this attempt. */
  remaining: number;
  /** Set when the attempt stopped early. */
  failure: { kind: BatchFailure; message: string; discarded: number } | null;
}

let inFlight: { employeeCode: string; promise: Promise<FlushResult> } | null = null;

/**
 * Sends this employee's waiting punches, oldest first, up to 50 per request, until the queue is
 * empty or a request fails. Punches are removed only after the server has answered 200.
 * Concurrent calls for the same employee share one attempt.
 */
export function flushQueue(token: string, employeeCode: string): Promise<FlushResult> {
  if (inFlight && inFlight.employeeCode === employeeCode) return inFlight.promise;
  const promise = doFlush(token, employeeCode).finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  inFlight = { employeeCode, promise };
  return promise;
}

async function doFlush(token: string, employeeCode: string): Promise<FlushResult> {
  const delivered: FlushResult['delivered'] = [];
  let failure: FlushResult['failure'] = null;

  for (;;) {
    const batch = nextBatch(await withLock(readQueue), employeeCode);
    if (batch.length === 0) break;

    const ids = batch.map((b) => b.id);
    let response: { results: PunchResult[] };
    try {
      // capturedAgoMs is computed here, immediately before sending.
      response = await postPunchBatch(token, toBatchPayload(batch, Date.now()));
    } catch (e) {
      const kind: BatchFailure = isNetworkError(e)
        ? 'offline'
        : isApiError(e)
          ? classifyBatchFailure(e.status)
          : 'retry_later';
      let discarded = 0;
      if (kind === 'rejected') {
        // The server will never accept this request; keeping it would block every later punch
        // (they must be sent in order). Drop it and tell the employee so they can tell HR.
        await withLock(async () => writeQueue(removeByIds(await readQueue(), ids)));
        discarded = batch.length;
      }
      failure = { kind, message: describeError(e), discarded };
      break;
    }

    // Only now, after a successful response, are the punches removed from the phone.
    await withLock(async () => writeQueue(removeByIds(await readQueue(), ids)));
    const results = Array.isArray(response?.results) ? response.results : [];
    batch.forEach((queued, i) => delivered.push({ queued, result: results[i] ?? null }));
  }

  const remaining = pendingFor(await withLock(readQueue), employeeCode).length;
  return { delivered, remaining, failure };
}
