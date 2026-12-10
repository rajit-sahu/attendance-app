// Minimal signed tokens (HMAC-SHA256) for the prototype's dev sign-in.
// Replaced by Microsoft Entra ID tokens when SSO is added.

import { createHmac, timingSafeEqual } from 'node:crypto';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;

export function signToken(employeeCode: string, secret: string, now: Date): string {
  const payload = b64(JSON.stringify({ sub: employeeCode, exp: now.getTime() + TOKEN_TTL_MS }));
  const sig = b64(createHmac('sha256', secret).update(payload).digest());
  return `${payload}.${sig}`;
}

/** The employee code in a valid, unexpired token, else null. */
export function verifyToken(token: string, secret: string, now: Date): string | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof sub === 'string' && typeof exp === 'number' && exp > now.getTime() ? sub : null;
  } catch {
    return null;
  }
}
