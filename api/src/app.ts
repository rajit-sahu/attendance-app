// HTTP API for the mobile app (spec "API outline", first group).

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { signToken, verifyToken } from './auth.js';
import { submitPunch, type PunchRequest } from './punchService.js';
import type { Employee, Store } from './store.js';

export type AppOptions = {
  store: Store;
  tokenSecret: string;
  /** Prototype sign-in code standing in for SSO / SMS one-time codes. */
  devLoginCode: string;
  now?: () => Date;
  logger?: boolean;
};

declare module 'fastify' {
  interface FastifyRequest {
    employee: Employee;
  }
}

export function buildApp(opts: AppOptions) {
  const { store } = opts;
  const now = opts.now ?? (() => new Date());
  const app = Fastify({ logger: opts.logger ?? false });

  app.get('/health', async () => ({ ok: true }));

  app.post<{ Body: { employeeCode: string; code: string } }>(
    '/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['employeeCode', 'code'],
          properties: { employeeCode: { type: 'string', minLength: 1 }, code: { type: 'string' } },
        },
      },
    },
    async (req, reply) => {
      const employee = await store.findEmployeeByCode(req.body.employeeCode);
      if (!employee || employee.status === 'exited' || req.body.code !== opts.devLoginCode) {
        return reply.code(401).send({ error: 'invalid_login' });
      }
      return { token: signToken(employee.code, opts.tokenSecret, now()) };
    },
  );

  // Everything below needs a valid token.
  const requireEmployee = async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization ?? '';
    const code = header.startsWith('Bearer ') ? verifyToken(header.slice(7), opts.tokenSecret, now()) : null;
    const employee = code ? await store.findEmployeeByCode(code) : null;
    if (!employee || employee.status === 'exited') return reply.code(401).send({ error: 'unauthorized' });
    req.employee = employee;
  };

  app.post<{ Body: { deviceId: string } }>(
    '/devices/register',
    {
      preHandler: requireEmployee,
      schema: {
        body: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string', minLength: 1 } } },
      },
    },
    async (req, reply) => {
      const current = req.employee.registeredDeviceId;
      if (current && current !== req.body.deviceId) {
        return reply.code(409).send({ error: 'device_already_registered', message: 'Another phone is registered to you. Ask HR to reset your device.' });
      }
      if (!current) await store.setRegisteredDevice(req.employee.id, req.body.deviceId);
      return { ok: true };
    },
  );

  app.get('/me', { preHandler: requireEmployee }, async (req) => {
    const e = req.employee;
    const last = await store.lastAcceptedPunch(e.id);
    return {
      employeeCode: e.code,
      name: e.name,
      attendanceMode: e.attendanceMode,
      timezone: e.timezone,
      registeredDeviceId: e.registeredDeviceId,
      checkedIn: last?.action === 'in',
      lastPunch: last ? { action: last.action, at: last.serverTime.toISOString(), locationId: last.locationId } : null,
      allowedLocations: e.allowedLocations,
    };
  });

  app.post<{ Body: PunchRequest }>(
    '/punches',
    {
      preHandler: requireEmployee,
      schema: {
        body: {
          type: 'object',
          required: ['action', 'deviceId'],
          additionalProperties: false,
          properties: {
            action: { enum: ['in', 'out'] },
            deviceId: { type: 'string', minLength: 1 },
            lat: { type: 'number', minimum: -90, maximum: 90 },
            lng: { type: 'number', minimum: -180, maximum: 180 },
            accuracyM: { type: 'number', minimum: 0 },
            mockLocation: { type: 'boolean' },
            rooted: { type: 'boolean' },
            deviceTime: { type: 'string' },
            offline: { type: 'boolean' },
            appVersion: { type: 'string' },
          },
        },
      },
    },
    async (req) => submitPunch(store, req.employee.code, req.body, now()),
  );

  return app;
}
