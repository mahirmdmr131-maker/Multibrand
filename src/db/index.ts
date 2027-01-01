import { drizzle } from 'drizzle-orm/node-postgres';
import pkg from 'pg';
const { Pool } = pkg;
import * as schema from './schema.js';
import * as dotenv from 'dotenv';
dotenv.config();

declare global {
  var _postgresPool: pkg.Pool | undefined;
}

import { getTableName, getTableColumns } from 'drizzle-orm';

const hasDbConfig = Boolean(
  process.env.DATABASE_URL?.trim() ||
  (process.env.SQL_HOST?.trim() && process.env.SQL_DB_NAME?.trim())
);

export const isPostgresConfigured = hasDbConfig;

// In-memory Drizzle-compatible store used only when no PostgreSQL server is configured.
const memTables = new Map<string, any[]>();
const memSerials = new Map<string, number>();

const getTableStore = (table: any): any[] => {
  let name = 'default';
  try {
    name = getTableName(table);
  } catch {
    name = String(table?.[Symbol.for('drizzle:Name')] || 'default');
  }
  if (!memTables.has(name)) {
    const initial: any[] = [];
    if (name === 'brands') {
      initial.push({
        id: 'amfp',
        name: 'AM',
        status: 'active',
        legalEntityId: null,
        config: {
          prefix: 'AMFP',
          active: true,
          tagline: 'Primary Business Brand',
          currency: 'INR',
          currencySymbol: '₹',
          financialYearStartMonth: 4,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    memTables.set(name, initial);
  }
  return memTables.get(name)!;
};

const getColumnKeyMap = (table: any): Record<string, string> => {
  const map: Record<string, string> = {};
  try {
    const cols = getTableColumns(table);
    for (const [key, col] of Object.entries<any>(cols)) {
      map[key] = key;
      if (col?.name) map[col.name] = key;
    }
  } catch {
    // ignore
  }
  return map;
};

const getPrimaryKeyField = (table: any): { key: string; isSerial: boolean; hasPk: boolean } => {
  try {
    const cols = getTableColumns(table);
    for (const [key, col] of Object.entries<any>(cols)) {
      if (col?.primary) {
        return { key, isSerial: col?.columnType === 'PgSerial' || col?.dataType === 'number', hasPk: true };
      }
    }
  } catch {
    // ignore
  }
  return { key: 'id', isSerial: false, hasPk: false };
};

const buildPredicate = (expr: any, colMap: Record<string, string>): ((row: any) => boolean) => {
  if (!expr) return () => true;
  const chunks = expr?.queryChunks;
  if (!Array.isArray(chunks)) return () => true;

  // Handle and(...) — SQL chunks wrapping sub-expressions
  const subPredicates: ((row: any) => boolean)[] = [];
  for (const ch of chunks) {
    if (ch && Array.isArray(ch.queryChunks)) {
      subPredicates.push(buildPredicate(ch, colMap));
    }
  }
  if (subPredicates.length > 0) {
    return (row: any) => subPredicates.every((fn) => fn(row));
  }

  // Handle eq(column, value)
  let colName: string | null = null;
  let hasParam = false;
  let paramValue: any = undefined;
  let op = '=';

  for (const ch of chunks) {
    if (!ch) continue;
    const ctor = ch.constructor?.name;
    if (ctor === 'StringChunk' && Array.isArray(ch.value)) {
      const text = ch.value.join('');
      if (text.includes('!=')) op = '!=';
      else if (text.includes('=')) op = '=';
    } else if (ctor === 'Param') {
      hasParam = true;
      paramValue = ch.value;
    } else if (typeof ch.name === 'string' && ch.table) {
      colName = colMap[ch.name] || ch.name;
    }
  }

  if (colName && hasParam) {
    return (row: any) => (op === '!=' ? row?.[colName!] !== paramValue : row?.[colName!] === paramValue);
  }
  return () => true;
};

const createMockDb = (): any => {
  const wrapResult = <T>(getValue: () => T) => {
    const chain: any = {
      then(onFulfilled: any, onRejected: any) {
        try {
          return Promise.resolve(getValue()).then(onFulfilled, onRejected);
        } catch (err) {
          return Promise.reject(err).then(onFulfilled, onRejected);
        }
      },
      catch(onRejected: any) {
        return Promise.resolve().then(getValue).catch(onRejected);
      },
      finally(onFinally: any) {
        return Promise.resolve().then(getValue).finally(onFinally);
      },
    };
    return chain;
  };

  const mock: any = {
    select: (projection?: Record<string, any>) => ({
      from: (table: any) => {
        const colMap = getColumnKeyMap(table);
        let predicate: (row: any) => boolean = () => true;
        let maxRows: number | null = null;
        const projectRow = (row: any) => {
          if (!projection || typeof projection !== 'object') return { ...row };
          const out: any = {};
          for (const [alias, col] of Object.entries<any>(projection)) {
            const key = col?.name ? (colMap[col.name] || col.name) : alias;
            out[alias] = row?.[key];
          }
          return out;
        };
        const query: any = {
          where: (cond: any) => {
            predicate = buildPredicate(cond, colMap);
            return query;
          },
          orderBy: () => query,
          limit: (n: number) => {
            maxRows = Number(n);
            return query;
          },
          ...wrapResult(() => {
            const matched = getTableStore(table).filter(predicate).map(projectRow);
            return maxRows !== null && Number.isFinite(maxRows) ? matched.slice(0, maxRows) : matched;
          }),
        };
        query.where = (cond: any) => {
          predicate = buildPredicate(cond, colMap);
          return query;
        };
        return query;
      },
    }),

    insert: (table: any) => ({
      values: (rawValues: any) => {
        const rowsToInsert = Array.isArray(rawValues) ? rawValues : [rawValues];
        const tableName = (() => {
          try { return getTableName(table); } catch { return 'default'; }
        })();
        const colMap = getColumnKeyMap(table);
        const pk = getPrimaryKeyField(table);
        let conflictMode: 'none' | 'nothing' | 'update' = 'none';
        let conflictTargetKey: string = pk.key;
        let conflictSet: any = null;
        let executed = false;
        let resultRows: any[] = [];

        const executeInsert = () => {
          if (executed) return resultRows;
          executed = true;
          const store = getTableStore(table);
          const out: any[] = [];
          for (const input of rowsToInsert) {
            const row = { ...input };
            if (pk.isSerial && (row[pk.key] === undefined || row[pk.key] === null)) {
              const nextId = (memSerials.get(tableName) || 0) + 1;
              memSerials.set(tableName, nextId);
              row[pk.key] = nextId;
            }
            const existingIdx = pk.hasPk && row[conflictTargetKey] !== undefined
              ? store.findIndex((r) => r[conflictTargetKey] === row[conflictTargetKey])
              : -1;
            if (existingIdx >= 0) {
              if (conflictMode === 'nothing') {
                continue;
              }
              if (conflictMode === 'update') {
                store[existingIdx] = { ...store[existingIdx], ...(conflictSet || row) };
                out.push({ ...store[existingIdx] });
                continue;
              }
              store[existingIdx] = { ...store[existingIdx], ...row };
              out.push({ ...store[existingIdx] });
            } else {
              if (row.createdAt === undefined) row.createdAt = new Date();
              store.push(row);
              out.push({ ...row });
            }
          }
          resultRows = out;
          return resultRows;
        };

        const chain: any = {
          onConflictDoNothing: () => {
            conflictMode = 'nothing';
            return chain;
          },
          onConflictDoUpdate: (opts: any) => {
            conflictMode = 'update';
            const tCol = opts?.target;
            if (tCol?.name) conflictTargetKey = colMap[tCol.name] || tCol.name;
            conflictSet = opts?.set || null;
            return chain;
          },
          returning: () => wrapResult(() => executeInsert()),
          ...wrapResult(() => executeInsert()),
        };
        return chain;
      },
    }),

    update: (table: any) => ({
      set: (patch: any) => {
        const colMap = getColumnKeyMap(table);
        let predicate: (row: any) => boolean = () => true;
        let executed = false;
        let updatedRows: any[] = [];

        const executeUpdate = () => {
          if (executed) return updatedRows;
          executed = true;
          const store = getTableStore(table);
          const out: any[] = [];
          for (let i = 0; i < store.length; i++) {
            if (predicate(store[i])) {
              store[i] = { ...store[i], ...patch };
              out.push({ ...store[i] });
            }
          }
          updatedRows = out;
          return updatedRows;
        };

        const chain: any = {
          where: (cond: any) => {
            predicate = buildPredicate(cond, colMap);
            return chain;
          },
          returning: () => wrapResult(() => executeUpdate()),
          ...wrapResult(() => executeUpdate()),
        };
        return chain;
      },
    }),

    delete: (table: any) => {
      const colMap = getColumnKeyMap(table);
      let predicate: (row: any) => boolean = () => true;
      let executed = false;
      let deletedRows: any[] = [];

      const executeDelete = () => {
        if (executed) return deletedRows;
        executed = true;
        const store = getTableStore(table);
        const kept: any[] = [];
        const removed: any[] = [];
        for (const row of store) {
          if (predicate(row)) removed.push({ ...row });
          else kept.push(row);
        }
        store.length = 0;
        store.push(...kept);
        deletedRows = removed;
        return deletedRows;
      };

      const chain: any = {
        where: (cond: any) => {
          predicate = buildPredicate(cond, colMap);
          return chain;
        },
        returning: () => wrapResult(() => executeDelete()),
        ...wrapResult(() => executeDelete()),
      };
      return chain;
    },

    execute: async () => ({ rows: [] }),
    transaction: async (fn: any) => fn(mock),
    query: new Proxy(
      {},
      {
        get: () => ({
          findMany: async () => [],
          findFirst: async () => null,
        }),
      }
    ),
  };
  return mock;
};

const createMockPool = (): any => ({
  query: async () => ({ rows: [] }),
  connect: async () => {
    throw new Error('PostgreSQL is not configured in this environment');
  },
  on: () => {},
  end: async () => {},
});

export const createPool = (): pkg.Pool => {
  if (!global._postgresPool) {
    if (!hasDbConfig) {
      const mockPool = createMockPool();
      global._postgresPool = mockPool;
      return mockPool;
    }
    try {
      const connectionString = process.env.DATABASE_URL;
      const config: pkg.PoolConfig = connectionString
        ? { connectionString, max: 20, connectionTimeoutMillis: 3000 }
        : {
            host: process.env.SQL_HOST || '192.168.1.14',
            user: process.env.SQL_USER || process.env.SQL_ADMIN_USER || 'postgres',
            password: process.env.SQL_PASSWORD || process.env.SQL_ADMIN_PASSWORD || '',
            database: process.env.SQL_DB_NAME || 'am_manager',
            port: Number(process.env.SQL_PORT) || 5432,
            max: 20,
            connectionTimeoutMillis: 3000,
          };

      const realPool = new Pool(config);

      realPool.on('error', (err) => {
        console.error('Unexpected error on idle SQL pool client:', err.message);
      });
      global._postgresPool = realPool;
    } catch (err: any) {
      console.warn('[AI Studio] Database pool initialization failed — using offline stub:', err?.message || err);
      global._postgresPool = createMockPool();
    }
  }
  return global._postgresPool as pkg.Pool;
};

let dbInstance: ReturnType<typeof drizzle<typeof schema>>;
if (!hasDbConfig) {
  console.warn('[AI Studio] PostgreSQL not configured — using offline stub. Provision a database to enable server persistence.');
  dbInstance = createMockDb();
} else {
  try {
    const pool = createPool();
    dbInstance = drizzle(pool, { schema });
  } catch (err: any) {
    console.warn('[AI Studio] Drizzle initialization failed — using offline stub:', err?.message || err);
    dbInstance = createMockDb();
  }
}
export const db = dbInstance;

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

