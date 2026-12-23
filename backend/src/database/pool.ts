import mysql, { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { env } from '../config/env';

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      database: env.db.database,
      connectionLimit: env.db.connectionLimit,
      charset: 'utf8mb4',
      dateStrings: true, // return DATE/DATETIME as strings; avoids timezone shifts
      timezone: 'Z',
      supportBigNumbers: true,
      decimalNumbers: true,
    });
    // All DATETIME values are written as UTC; make TIMESTAMP columns and NOW() agree with them.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (pool as any).pool.on('connection', (conn: any) => conn.query("SET time_zone = '+00:00'"));
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export type Executor = Pool | PoolConnection;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = RowDataPacket & Record<string, any>;

/** Parameterized SELECT (SEC-015). */
export async function query<T = Row>(sql: string, params: unknown[] = [], ex: Executor = getPool()): Promise<T[]> {
  const [rows] = await ex.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function queryOne<T = Row>(sql: string, params: unknown[] = [], ex: Executor = getPool()): Promise<T | null> {
  const rows = await query<T>(sql, params, ex);
  return rows.length ? rows[0] : null;
}

export async function execute(sql: string, params: unknown[] = [], ex: Executor = getPool()): Promise<ResultSetHeader> {
  const [result] = await ex.query<ResultSetHeader>(sql, params);
  return result;
}

/** Runs fn inside a transaction (DBR-009). */
export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
