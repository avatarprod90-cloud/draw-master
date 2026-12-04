import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import {
  assertSafeDatabaseName,
  buildPoolConfig,
  closePool,
  getPool,
  isUsingMockPool,
  resolvePostgresSettings,
  sanitizePgErrorMessage,
  setMigrationsAppliedCount,
} from './db.ts';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'migrations');

export async function ensureDrawmasterDatabaseExists(): Promise<{ created: boolean; database: string }> {
  const settings = resolvePostgresSettings();
  const targetDb = assertSafeDatabaseName(settings.database);

  const adminPool = new Pool(buildPoolConfig('postgres', true));
  try {
    const existsRes = await adminPool.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE datname = $1',
      [targetDb]
    );
    if (existsRes.rowCount && existsRes.rowCount > 0) {
      return { created: false, database: targetDb };
    }
    const quotedIdentifier = `"${targetDb.replace(/"/g, '""')}"`;
    await adminPool.query(`CREATE DATABASE ${quotedIdentifier} WITH ENCODING 'UTF8'`);
    return { created: true, database: targetDb };
  } finally {
    await adminPool.end();
  }
}

export async function runMigrations(): Promise<{
  applied: string[];
  totalApplied: number;
  database: string;
}> {
  if (isUsingMockPool()) {
    setMigrationsAppliedCount(4);
    return { applied: [], totalApplied: 4, database: 'drawmaster (in-memory)' };
  }

  const settings = resolvePostgresSettings();
  const targetDb = assertSafeDatabaseName(settings.database);

  const isLocalDefault =
    !process.env.DATABASE_URL?.trim() &&
    ['localhost', '127.0.0.1', '::1'].includes(settings.host.toLowerCase());
  const shouldAutoCreate =
    process.env.PG_AUTO_CREATE_DB === 'true' ||
    (isLocalDefault && process.env.PG_AUTO_CREATE_DB !== 'false');

  if (shouldAutoCreate) {
    try {
      const created = await ensureDrawmasterDatabaseExists();
      if (created.created) {
        console.log(`[PostgreSQL Migrations] Created dedicated database "${created.database}".`);
      }
    } catch (err) {
      console.warn('[PostgreSQL Migrations] Auto-create check skipped:', sanitizePgErrorMessage(err));
    }
  }

  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock(847291001)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const files = fs.existsSync(MIGRATIONS_DIR)
      ? fs
          .readdirSync(MIGRATIONS_DIR)
          .filter((f) => /^\d+_.*\.sql$/i.test(f) && !f.startsWith('000_'))
          .sort()
      : [];

    const appliedRows = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations'
    );
    const appliedMap = new Map(appliedRows.rows.map((r) => [r.version, r.checksum]));
    const newlyApplied: string[] = [];

    for (const file of files) {
      const version = file.split('_')[0];
      const sqlContent = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const checksum = crypto.createHash('sha256').update(sqlContent).digest('hex');

      const existingChecksum = appliedMap.get(version);
      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          console.warn(`[PostgreSQL Migrations] Warning: checksum changed for already-applied migration ${file}.`);
        }
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sqlContent);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [version, file, checksum]
        );
        await client.query('COMMIT');
        newlyApplied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    const totalRes = await client.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM schema_migrations');
    const totalApplied = Number(totalRes.rows[0]?.cnt || 0);
    if (newlyApplied.length > 0) {
      await client.query('CHECKPOINT');
    }
    setMigrationsAppliedCount(totalApplied);
    return { applied: newlyApplied, totalApplied, database: targetDb };
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock(847291001)');
    } catch {
      // ignore unlock error if connection dropped
    }
    client.release();
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename || '');

if (isDirectRun) {
  (async () => {
    try {
      if (process.argv.includes('--create-db')) {
        const dbRes = await ensureDrawmasterDatabaseExists();
        console.log(
          dbRes.created
            ? `Created separate PostgreSQL database "${dbRes.database}".`
            : `PostgreSQL database "${dbRes.database}" already exists.`
        );
      }
      const res = await runMigrations();
      console.log(
        `Migrations complete on database "${res.database}": ${res.applied.length} newly applied, ${res.totalApplied} total.`
      );
      if (res.applied.length > 0) {
        console.log('Applied:', res.applied.join(', '));
      }
      await closePool();
    } catch (err) {
      console.error('Migration failed:', err instanceof Error ? err.message : err);
      await closePool();
      process.exit(1);
    }
  })();
}
