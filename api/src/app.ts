// HTTP API: mobile app routes here, HR website routes in admin/routes.ts.

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { registerAdminRoutes } from './admin/routes.js';
import { signToken, verifyToken } from './auth.js';
import type { Db } from './db/db.js';
import { PgStore } from './db/pgStore.js';
import { verifySecret } from './passwords.js';
import { hasActiveExemption } from './punchRules.js';
import { localDate, submitPunch, type PunchRequest } from './punchService.js';
import type { Employee } from './store.js';

export type AppOptions = {
  db: Db;
  tokenSecret: string;
  now?: () => Date;
  logger?: boolean;
  /** Folder with the built HR website; served at /portal/ when given. */
  portalDir?: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    employee: Employee;
  }
}

const punchProperties = {
  action: { enum: ['in', 'out'] },
  deviceId: { type: 'string', minLength: 1, maxLength: 200 },
  lat: { type: 'number', minimum: -90, maximum: 90 },
  lng: { type: 'number', minimum: -180, maximum: 180 },
  accuracyM: { type: 'number', minimum: 0 },
  mockLocation: { type: 'boolean' },
  rooted: { type: 'boolean' },
  deviceTime: { type: 'string', maxLength: 40 },
  appVersion: { type: 'string', maxLength: 40 },
} as const;

export function buildApp(opts: AppOptions) {
  const { db } = opts;
  const store = new PgStore(db);
  const now = opts.now ?? (() => new Date());
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true });

  app.get('/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  app.post<{ Body: { employeeCode: string; pin: string } }>(
    '/auth/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['employeeCode', 'pin'],
          properties: { employeeCode: { type: 'string', minLength: 1, maxLength: 50 }, pin: { type: 'string', maxLength: 20 } },
        },
      },
    },
    async (req, reply) => {
      const employee = await store.findEmployeeByCode(req.body.employeeCode.trim());
      const ok = employee && employee.status !== 'exited' && (await verifySecret(req.body.pin, employee.loginPinHash));
      if (!ok) return reply.code(401).send({ error: 'invalid_login', message: 'Employee ID or PIN is incorrect.' });
      return { token: signToken(employee.code, 'employee', opts.tokenSecret, now()) };
    },
  );

  const requireEmployee = async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization ?? '';
    const code = header.startsWith('Bearer ') ? verifyToken(header.slice(7), 'employee', opts.tokenSecret, now()) : null;
    const employee = code ? await store.findEmployeeByCode(code) : null;
    if (!employee || employee.status === 'exited') return reply.code(401).send({ error: 'unauthorized' });
    req.employee = employee;
  };

  app.post<{ Body: { deviceId: string } }>(
    '/devices/register',
    {
      preHandler: requireEmployee,
      schema: { body: { type: 'object', required: ['deviceId'], properties: { deviceId: punchProperties.deviceId } } },
    },
    async (req, reply) => {
      const current = req.employee.registeredDeviceId;
      if (current && current !== req.body.deviceId) {
        return reply.code(409).send({
          error: 'device_already_registered',
          message: 'Another phone is registered to you. Ask HR to reset your device.',
        });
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
      exemptToday: e.attendanceMode === 'exempt' && hasActiveExemption(e.exemptions, localDate(now(), e.timezone)),
      timezone: e.timezone,
      registeredDeviceId: e.registeredDeviceId,
      checkedIn: last?.action === 'in',
      lastPunch: last ? { action: last.action, at: last.serverTime.toISOString(), locationId: last.locationId } : null,
      allowedLocations: e.allowedLocations,
    };
  });

  app.get<{ Querystring: { from?: string; to?: string } }>(
    '/me/attendance',
    {
      preHandler: requireEmployee,
      schema: {
        querystring: {
          type: 'object',
          properties: { from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' } },
        },
      },
    },
    async (req) => {
      const e = req.employee;
      const to = req.query.to ?? localDate(now(), e.timezone);
      const from = req.query.from ?? localDate(new Date(new Date(`${to}T12:00:00Z`).getTime() - 29 * 86_400_000), 'UTC');
      const { rows } = await db.query(
        `SELECT p.action, p.server_time_utc, to_char(p.server_time_utc AT TIME ZONE $2, 'YYYY-MM-DD HH24:MI') AS local_time,
                p.result, p.refusal_reason, l.name AS location_name, p.is_exempt, p.is_offline
           FROM punches p LEFT JOIN locations l ON l.id = p.matched_location_id
          WHERE p.employee_id = $1 AND (p.server_time_utc AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
          ORDER BY p.server_time_utc DESC, p.id DESC
          LIMIT 500`,
        [e.id, e.timezone, from, to],
      );
      return {
        punches: rows.map((r) => ({
          action: r.action,
          serverTime: new Date(r.server_time_utc).toISOString(),
          localTime: r.local_time,
          result: r.result,
          reason: r.refusal_reason,
          locationName: r.location_name,
          isExempt: r.is_exempt,
          isOffline: r.is_offline,
        })),
      };
    },
  );

  app.post<{ Body: PunchRequest }>(
    '/punches',
    {
      preHandler: requireEmployee,
      schema: {
        body: { type: 'object', required: ['action', 'deviceId'], additionalProperties: false, properties: punchProperties },
      },
    },
    async (req) => submitPunch(store, req.employee.code, req.body, now()),
  );

  app.post<{ Body: { punches: (PunchRequest & { capturedAgoMs: number })[] } }>(
    '/punches/batch',
    {
      preHandler: requireEmployee,
      schema: {
        body: {
          type: 'object',
          required: ['punches'],
          properties: {
            punches: {
              type: 'array',
              maxItems: 50,
              items: {
                type: 'object',
                required: ['action', 'deviceId', 'capturedAgoMs'],
                additionalProperties: false,
                properties: { ...punchProperties, capturedAgoMs: { type: 'number', minimum: 0 } },
              },
            },
          },
        },
      },
    },
    async (req) => {
      const received = now();
      const results = [];
      for (const { capturedAgoMs, ...punch } of req.body.punches) {
        results.push(await submitPunch(store, req.employee.code, punch, received, { capturedAgoMs }));
      }
      return { results };
    },
  );

  registerAdminRoutes(app, { db, tokenSecret: opts.tokenSecret, now });

  if (opts.portalDir) registerPortal(app, opts.portalDir);

  return app;
}

/** Serve the built HR website at /portal/, with index.html for its client-side page links. */
function registerPortal(app: FastifyInstance, root: string) {
  // Loaded only here: when the website is served elsewhere (Vercel), this package must not load,
  // because Vercel's module loader can't run its ESM-only dependency (content-disposition 3).
  app.register(import('@fastify/static'), { root, prefix: '/portal/', index: 'index.html' });
  app.get('/', (_req, reply) => reply.redirect('/portal/'));
  app.get('/portal', (_req, reply) => reply.redirect('/portal/'));
  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0];
    // Page links like /portal/employees; real files (with an extension) that don't exist stay 404.
    if (req.method === 'GET' && path.startsWith('/portal/') && !/\.[a-z0-9]+$/i.test(path)) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'not_found' });
  });
}
