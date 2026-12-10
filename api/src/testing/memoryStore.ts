// In-memory Store for tests. Not used in production.

import type { AllowedLocation } from '../punchRules.js';
import type { Employee, EmployeeTx, LastAccepted, PunchRecord, Store } from '../store.js';

const HO_CENTRE = { lat: 24.7136, lng: 46.6753 };

const headOffice = {
  id: 'loc-ho',
  name: 'Head Office',
  timezone: 'Asia/Riyadh',
  fence: { kind: 'circle' as const, centre: HO_CENTRE, radiusM: 150 },
  maxGpsAccuracyM: 50,
  offsiteCheckoutRule: 'block' as const,
} satisfies AllowedLocation;

const factory: AllowedLocation = {
  ...headOffice,
  id: 'loc-f1',
  name: 'Factory 1',
  fence: { kind: 'circle', centre: { lat: HO_CENTRE.lat + 0.045, lng: HO_CENTRE.lng }, radiusM: 400 },
  offsiteCheckoutRule: 'flag',
};

const employee = (code: string, over: Partial<Employee>): Employee => ({
  id: `emp-${code}`,
  code,
  name: code,
  status: 'active',
  attendanceMode: 'onsite',
  registeredDeviceId: null,
  timezone: 'Asia/Riyadh',
  exemptions: [],
  allowedLocations: [headOffice],
  ...over,
});

export const sampleData = {
  headOffice,
  factory,
  employees: [
    employee('E001', { name: 'On-site Olivia', registeredDeviceId: 'dev-1' }),
    employee('E002', { name: 'Multi-site Mo', attendanceMode: 'multisite', registeredDeviceId: 'dev-2', allowedLocations: [headOffice, factory] }),
    employee('E003', { name: 'Exempt Erin', attendanceMode: 'exempt', registeredDeviceId: 'dev-3', exemptions: [{ startDate: '2026-01-01', endDate: null }] }),
    employee('E004', { name: 'Exited Ed', status: 'exited', registeredDeviceId: 'dev-4' }),
    employee('E005', { name: 'New-phone Nia' }),
  ],
};

export class MemoryStore implements Store {
  employees: Employee[];
  punches: PunchRecord[] = [];

  constructor(data: { employees: Employee[] }) {
    this.employees = structuredClone(data.employees);
  }

  async findEmployeeByCode(code: string) {
    return this.employees.find((e) => e.code === code) ?? null;
  }

  async lastAcceptedPunch(employeeId: string): Promise<LastAccepted> {
    const last = this.punches.filter((p) => p.employeeId === employeeId && p.result === 'accepted').at(-1);
    return last ? { action: last.action, serverTime: last.serverTimeUtc, locationId: last.matchedLocationId } : null;
  }

  async withEmployeeLock<T>(_employeeId: string, fn: (tx: EmployeeTx) => Promise<T>) {
    const tx: EmployeeTx = {
      lastAcceptedPunch: (employeeId) => this.lastAcceptedPunch(employeeId),
      insertPunch: async (p) => {
        this.punches.push(p);
      },
    };
    return fn(tx);
  }

  async setRegisteredDevice(employeeId: string, deviceId: string | null) {
    const e = this.employees.find((x) => x.id === employeeId);
    if (e) e.registeredDeviceId = deviceId;
  }

  async listPunches(employeeId: string, from: Date, to: Date) {
    return this.punches.filter((p) => p.employeeId === employeeId && p.serverTimeUtc >= from && p.serverTimeUtc < to);
  }
}
