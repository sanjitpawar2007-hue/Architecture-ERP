import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { env } from '../config/env.js';

const { Pool } = pg;

let adapter = null;
let initPromise = null;

function createPgPoolAdapter() {
  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.dbSsl ? { rejectUnauthorized: false } : false
  });

  return {
    engine: 'postgresql-pg',
    async query(text, params = []) {
      return pool.query(text, params);
    },
    async exec(sqlText) {
      return pool.query(sqlText);
    },
    async withTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (text, params = []) => client.query(text, params)
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    }
  };
}

async function createPgliteAdapter() {
  fs.mkdirSync(env.pgliteDataDir, { recursive: true });
  const db = new PGlite(env.pgliteDataDir);
  await db.waitReady;

  return {
    engine: 'postgresql-pglite',
    dataDir: env.pgliteDataDir,
    async query(text, params = []) {
      return db.query(text, params);
    },
    async exec(sqlText) {
      return db.exec(sqlText);
    },
    async withTransaction(fn) {
      return db.transaction(async (tx) => {
        return fn({
          query: (text, params = []) => tx.query(text, params)
        });
      });
    },
    async close() {
      await db.close();
    }
  };
}

export async function getDb() {
  if (adapter) return adapter;
  if (!initPromise) {
    initPromise = (async () => {
      const useExternalPg =
        env.dbMode === 'pg' || (env.dbMode === 'auto' && Boolean(env.databaseUrl));

      if (useExternalPg) {
        if (!env.databaseUrl) {
          throw new Error('DB_MODE=pg requires DATABASE_URL to be configured.');
        }
        const pgAdapter = createPgPoolAdapter();
        await pgAdapter.query('SELECT 1');
        adapter = pgAdapter;
      } else {
        adapter = await createPgliteAdapter();
      }
      return adapter;
    })();
  }
  return initPromise;
}

export async function query(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}

export async function exec(sqlText) {
  const db = await getDb();
  return db.exec(sqlText);
}

export async function withTransaction(fn) {
  const db = await getDb();
  return db.withTransaction(fn);
}

export async function getDbInfo() {
  const db = await getDb();
  const res = await db.query('SELECT version() AS version');
  return {
    engine: db.engine,
    version: res.rows[0]?.version || 'PostgreSQL',
    persistentPath: db.dataDir || null
  };
}

export async function closeDb() {
  if (adapter) {
    await adapter.close();
    adapter = null;
    initPromise = null;
  }
}
