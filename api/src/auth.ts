// Signed tokens (HMAC-SHA256). Two kinds: 'employee' (mobile app) and 'admin'
// (HR website); a token of one kind is never accepted on the other's routes.

import { createHmac, timingSafeEqual } from 'node:crypto';

export type TokenKind = 'employee' | 'admin';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const TTL_MS: Record<TokenKind, number> = {
  employee: 30 * 24 * 3600 * 1000,
  admin: 12 * 3600 * 1000,
};

export function signToken(sub: string, kind: TokenKind, secret: string, now: Date): string {
  const payload = b64(JSON.stringify({ sub, kind, exp: now.getTime() + TTL_MS[kind] }));
  const sig = b64(createHmac('sha256', secret).update(payload).digest());
  return `${payload}.${sig}`;
}

/** The subject of a valid, unexpired token of the given kind, else null. */
export function verifyToken(token: string, kind: TokenKind, secret: string, now: Date): string | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof p.sub === 'string' && p.kind === kind && typeof p.exp === 'number' && p.exp > now.getTime() ? p.sub : null;
  } catch {
    return null;
  }
}
