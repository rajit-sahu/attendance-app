// Thin database interface so the same SQL runs on PostgreSQL (pg) in production
// and on PGlite (PostgreSQL compiled to WebAssembly) in tests.
// Pass jsonb values as JSON.stringify(...) with an explicit ::jsonb cast.

import pg from 'pg';

export type Row = Record<string, any>;

export interface Queryable {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function pgDb(connectionString: string, opts: { ssl?: boolean } = {}): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ssl: opts.ssl ? { rejectUnauthorized: false } : undefined,
  });
  return {
    query: (text, params) => pool.query(text, params as any[]) as any,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (text, params) => client.query(text, params as any[]) as any });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
