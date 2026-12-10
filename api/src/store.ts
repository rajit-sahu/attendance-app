// Storage interface. PgStore (src/db/pgStore.ts) is the real one;
// MemoryStore (src/testing/memoryStore.ts) is for tests.

import type { Action, AllowedLocation, AttendanceMode, PunchContext } from './punchRules.js';

export type Employee = {
  id: string;
  code: string;
  name: string;
  status: PunchContext['employee']['status'];
  attendanceMode: AttendanceMode;
  registeredDeviceId: string | null;
  timezone: string;
  exemptions: PunchContext['employee']['exemptions'];
  /** Primary location plus any extra allowed locations, active ones only. */
  allowedLocations: AllowedLocation[];
};

export type PunchRecord = {
  employeeId: string;
  action: Action;
  serverTimeUtc: Date;
  deviceTime: Date | null;
  lat: number | null;
  lng: number | null;
  gpsAccuracyM: number | null;
  matchedLocationId: string | null;
  distanceM: number | null;
  result: 'accepted' | 'refused';
  refusalReason: string | null;
  isExempt: boolean;
  isOffline: boolean;
  isOffsite: boolean;
  deviceId: string | null;
  appVersion: string | null;
};

export type LastAccepted = PunchContext['lastAccepted'];

/** Reads and writes for one employee inside a transaction that holds that employee's lock. */
export interface EmployeeTx {
  lastAcceptedPunch(employeeId: string): Promise<LastAccepted>;
  insertPunch(p: PunchRecord): Promise<void>;
}

export interface Store {
  findEmployeeByCode(code: string): Promise<Employee | null>;
  /** Run fn with the employee row locked, so two punches from one person can't interleave. */
  withEmployeeLock<T>(employeeId: string, fn: (tx: EmployeeTx) => Promise<T>): Promise<T>;
  lastAcceptedPunch(employeeId: string): Promise<LastAccepted>;
  setRegisteredDevice(employeeId: string, deviceId: string | null): Promise<void>;
  listPunches(employeeId: string, from: Date, to: Date): Promise<PunchRecord[]>;
}
