import { drizzle } from 'drizzle-orm/node-postgres';
import pkg from 'pg';
const { Pool } = pkg;
import * as schema from './schema.js';
import * as dotenv from 'dotenv';
dotenv.config();

declare global {
  var _postgresPool: pkg.Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env.DATABASE_URL;
    const config: pkg.PoolConfig = connectionString
      ? { connectionString, max: 20, connectionTimeoutMillis: 5000 }
      : {
          host: process.env.SQL_HOST || '192.168.1.14',
          user: process.env.SQL_USER || process.env.SQL_ADMIN_USER || 'postgres',
          password: process.env.SQL_PASSWORD || process.env.SQL_ADMIN_PASSWORD || '',
          database: process.env.SQL_DB_NAME || 'am_manager',
          port: Number(process.env.SQL_PORT) || 5432,
          max: 20,
          connectionTimeoutMillis: 5000,
        };

    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err.message);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export interface PostgresStatusResult {
  configured: boolean;
  connected: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  version: string | null;
  serverTime: string | null;
  latencyMs: number;
  tableCounts: Record<string, number>;
  activeConnections?: number;
  error: string | null;
}

export const getPostgresStatus = async (): Promise<PostgresStatusResult> => {
  const startTime = Date.now();
  const host = process.env.SQL_HOST || (process.env.DATABASE_URL ? 'Cloud / URL Host' : '192.168.1.14');
  const database = process.env.SQL_DB_NAME || 'am_manager';
  const user = process.env.SQL_USER || process.env.SQL_ADMIN_USER || 'postgres';
  const port = Number(process.env.SQL_PORT) || 5432;

  const isConfigured = Boolean(process.env.DATABASE_URL || (process.env.SQL_HOST && process.env.SQL_DB_NAME));

  try {
    const currentPool = createPool();
    const client = await currentPool.connect();
    try {
      const res = await client.query('SELECT NOW() as server_time, current_database() as db_name, version() as version;');
      const latencyMs = Date.now() - startTime;

      const tableCounts: Record<string, number> = {};
      const tables = ['business_settings', 'roles', 'products', 'customers', 'sales', 'expenses', 'suppliers', 'purchases', 'settlements', 'future_orders', 'users'];
      
      for (const table of tables) {
        try {
          const countRes = await client.query(`SELECT COUNT(*)::int as count FROM ${table};`);
          tableCounts[table] = countRes.rows[0]?.count || 0;
        } catch {
          tableCounts[table] = 0;
        }
      }

      return {
        configured: isConfigured,
        connected: true,
        host,
        port,
        database: res.rows[0]?.db_name || database,
        user,
        version: res.rows[0]?.version?.split(' on ')[0] || 'PostgreSQL',
        serverTime: res.rows[0]?.server_time ? new Date(res.rows[0].server_time).toISOString() : null,
        latencyMs,
        tableCounts,
        error: null
      };
    } finally {
      client.release();
    }
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    return {
      configured: isConfigured,
      connected: false,
      host,
      port,
      database,
      user,
      version: null,
      serverTime: null,
      latencyMs,
      tableCounts: {},
      error: err.message || 'Unable to connect to PostgreSQL server'
    };
  }
};

