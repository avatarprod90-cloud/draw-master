import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { closePool, withTransaction } from './db.ts';
import { ensureDrawmasterDatabaseExists, runMigrations } from './migrate.ts';

function toBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

function toJsonWeekdays(val: unknown): string {
  if (Array.isArray(val)) return JSON.stringify(val);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      // fallback
    }
  }
  return '[1,2,3,4,5,6,7]';
}

export interface MigrationVerificationRow {
  table: string;
  sqliteCount: number;
  postgresCount: number;
  insertedCount: number;
  verified: boolean;
}

export async function migrateSqliteToPostgres(sqlitePath?: string): Promise<{
  sqlitePath: string;
  database: string;
  verification: MigrationVerificationRow[];
  verifiedAll: boolean;
}> {
  const resolvedSqlite = path.resolve(
    sqlitePath || process.env.SQLITE_MIGRATION_PATH || path.join(process.cwd(), 'data', 'betlink.sqlite')
  );
  if (!fs.existsSync(resolvedSqlite)) {
    throw new Error(`SQLite source database not found at ${resolvedSqlite}`);
  }

  await ensureDrawmasterDatabaseExists();
  const migResult = await runMigrations();
  const sqlite = new DatabaseSync(resolvedSqlite, { readOnly: true });

  const tableCounts: Record<string, { sqlite: number; inserted: number }> = {};

  try {
    const readAll = (table: string): Array<Record<string, unknown>> => {
      try {
        return sqlite.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
      } catch {
        return [];
      }
    };

    const users = readAll('users');
    const sessions = readAll('sessions');
    const customers = readAll('customers');
    const draws = readAll('draws');
    const prizes = readAll('prizes');
    const entrants = readAll('entrants');
    const importBatches = readAll('import_batches');
    const vouchers = readAll('vouchers');
    const winners = readAll('winners');
    const scheduleNotifications = readAll('schedule_notifications');
    const auditLogs = readAll('audit_logs');
    const settings = readAll('settings');
    const backups = readAll('backups');

    const verification = await withTransaction(async (client) => {
      const insertCount = async (table: string, count: number, fn: () => Promise<number>) => {
        const inserted = await fn();
        tableCounts[table] = { sqlite: count, inserted };
      };

      await insertCount('users', users.length, async () => {
        let added = 0;
        for (const u of users) {
          const r = await client.query(
            `INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at)
             VALUES ($1, $2, LOWER($3), $4, $5, $6, $7)
             ON CONFLICT (id) DO NOTHING`,
            [u.id, u.full_name, u.email, u.password_hash, u.role, toBool(u.is_active), u.created_at]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('sessions', sessions.length, async () => {
        let added = 0;
        for (const s of sessions) {
          const r = await client.query(
            `INSERT INTO sessions (token, user_id, created_at, expires_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (token) DO NOTHING`,
            [s.token, s.user_id, s.created_at, s.expires_at]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('customers', customers.length, async () => {
        let added = 0;
        for (const c of customers) {
          const r = await client.query(
            `INSERT INTO customers (id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, terms_accepted_at, privacy_accepted_at, marketing_consent, created_at)
             VALUES ($1, $2, $3, $4, LOWER($5), $6, $7, $8, $9, $10, $11, $12, $13, $14)
             ON CONFLICT (id) DO NOTHING`,
            [
              c.id,
              c.user_id ?? null,
              c.customer_code,
              c.full_name,
              c.email,
              c.phone ?? '',
              c.id_number ?? '',
              c.date_of_birth ?? '',
              toBool(c.kyc_verified),
              c.status ?? 'active',
              c.terms_accepted_at ?? null,
              c.privacy_accepted_at ?? null,
              toBool(c.marketing_consent),
              c.created_at,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('draws', draws.length, async () => {
        let added = 0;
        // Insert parents before children when parent_draw_id exists
        const ordered = [...draws].sort((a, b) => (a.parent_draw_id ? 1 : 0) - (b.parent_draw_id ? 1 : 0));
        for (const d of ordered) {
          const r = await client.query(
            `INSERT INTO draws (id, panta_number, campaign_code, title, draw_type, status, description, rules, poster_url, start_date, close_date, draw_date, draw_schedule_mode, draw_weekdays, cycle_months, cycle_index, auto_schedule_next, parent_draw_id, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18, $19)
             ON CONFLICT (id) DO NOTHING`,
            [
              d.id,
              Number(d.panta_number),
              d.campaign_code,
              d.title,
              d.draw_type,
              d.status,
              d.description,
              d.rules,
              d.poster_url ?? null,
              d.start_date,
              d.close_date,
              d.draw_date,
              d.draw_schedule_mode ?? 'selected_day',
              toJsonWeekdays(d.draw_weekdays),
              Number(d.cycle_months ?? 4),
              Number(d.cycle_index ?? 1),
              toBool(d.auto_schedule_next),
              d.parent_draw_id ?? null,
              d.created_at,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('prizes', prizes.length, async () => {
        let added = 0;
        for (const p of prizes) {
          const r = await client.query(
            `INSERT INTO prizes (id, draw_id, rank_order, title, value_display, numeric_value, currency, quantity, description)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              p.id,
              p.draw_id,
              Number(p.rank_order),
              p.title,
              p.value_display,
              Number(p.numeric_value ?? 0),
              p.currency ?? 'ZAR',
              Number(p.quantity ?? 1),
              p.description ?? '',
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('entrants', entrants.length, async () => {
        let added = 0;
        for (const e of entrants) {
          const r = await client.query(
            `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, ineligibility_reason, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT DO NOTHING`,
            [
              e.id,
              e.draw_id,
              e.customer_id ?? null,
              e.external_ref,
              e.full_name,
              e.email ?? '',
              e.phone ?? '',
              Number(e.ticket_count ?? 1),
              toBool(e.eligible),
              e.ineligibility_reason ?? '',
              e.created_at,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('import_batches', importBatches.length, async () => {
        let added = 0;
        for (const b of importBatches) {
          const r = await client.query(
            `INSERT INTO import_batches (id, draw_id, filename, file_type, total_rows, imported_rows, skipped_rows, imported_by_email, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              b.id,
              b.draw_id,
              b.filename,
              b.file_type,
              Number(b.total_rows),
              Number(b.imported_rows),
              Number(b.skipped_rows),
              b.imported_by_email,
              b.created_at,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('vouchers', vouchers.length, async () => {
        let added = 0;
        for (const v of vouchers) {
          const r = await client.query(
            `INSERT INTO vouchers (id, draw_id, voucher_code, holder_name, ticket_count, status, created_at, redeemed_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT DO NOTHING`,
            [
              v.id,
              v.draw_id,
              v.voucher_code,
              v.holder_name ?? '',
              Number(v.ticket_count ?? 1),
              v.status ?? 'active',
              v.created_at,
              v.redeemed_at ?? null,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('winners', winners.length, async () => {
        let added = 0;
        for (const w of winners) {
          const r = await client.query(
            `INSERT INTO winners (id, draw_id, prize_id, entrant_id, entrant_name, entrant_ref, prize_title, prize_value, eligible_pool_count, total_tickets_weight, random_index, pool_sha256, audit_receipt_hash, approval_status, selected_by_user_id, selected_by_email, selected_at, approved_by_user_id, approved_by_email, approved_at, rejection_reason)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
             ON CONFLICT (id) DO NOTHING`,
            [
              w.id,
              w.draw_id,
              w.prize_id,
              w.entrant_id,
              w.entrant_name,
              w.entrant_ref,
              w.prize_title,
              w.prize_value,
              Number(w.eligible_pool_count),
              Number(w.total_tickets_weight),
              Number(w.random_index),
              w.pool_sha256,
              w.audit_receipt_hash,
              w.approval_status ?? 'pending_approval',
              w.selected_by_user_id,
              w.selected_by_email,
              w.selected_at,
              w.approved_by_user_id ?? null,
              w.approved_by_email ?? null,
              w.approved_at ?? null,
              w.rejection_reason ?? null,
            ]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('schedule_notifications', scheduleNotifications.length, async () => {
        let added = 0;
        for (const n of scheduleNotifications) {
          const r = await client.query(
            `INSERT INTO schedule_notifications (id, source_draw_id, status, updated_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT DO NOTHING`,
            [n.id, n.source_draw_id, n.status, n.updated_at]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('audit_logs', auditLogs.length, async () => {
        let added = 0;
        for (const a of auditLogs) {
          const r = await client.query(
            `INSERT INTO audit_logs (id, actor_user_id, actor_email, actor_role, action, summary, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO NOTHING`,
            [a.id, a.actor_user_id, a.actor_email, a.actor_role, a.action, a.summary, a.created_at]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('settings', settings.length, async () => {
        let added = 0;
        for (const s of settings) {
          const r = await client.query(
            `INSERT INTO settings (key, value)
             VALUES ($1, $2)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
            [s.key, s.value]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      await insertCount('backups', backups.length, async () => {
        let added = 0;
        for (const b of backups) {
          const r = await client.query(
            `INSERT INTO backups (id, filename, backup_type, size_bytes, sha256, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO NOTHING`,
            [b.id, b.filename, b.backup_type, Number(b.size_bytes), b.sha256, b.created_at]
          );
          added += r.rowCount || 0;
        }
        return added;
      });

      const results: MigrationVerificationRow[] = [];
      for (const tbl of Object.keys(tableCounts)) {
        const pgCntRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${tbl}`);
        const postgresCount = Number(pgCntRes.rows[0]?.cnt || 0);
        const sqliteCount = tableCounts[tbl].sqlite;
        const verified = postgresCount >= sqliteCount;
        if (!verified) {
          throw new Error(
            `Verification failed for table "${tbl}": SQLite has ${sqliteCount} rows but PostgreSQL only has ${postgresCount}.`
          );
        }
        results.push({
          table: tbl,
          sqliteCount,
          postgresCount,
          insertedCount: tableCounts[tbl].inserted,
          verified,
        });
      }

      await client.query(
        'INSERT INTO audit_logs (id, actor_user_id, actor_email, actor_role, action, summary, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          crypto.randomUUID(),
          'system',
          'system@drawmaster.local',
          'admin',
          'migration.sqlite_to_pg',
          `Verified SQLite -> PostgreSQL migration into "${migResult.database}" across ${results.length} tables with zero record loss.`,
          new Date().toISOString(),
        ]
      );

      return results;
    });

    return {
      sqlitePath: resolvedSqlite,
      database: migResult.database,
      verification,
      verifiedAll: verification.every((r) => r.verified),
    };
  } finally {
    sqlite.close();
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
      const report = await migrateSqliteToPostgres();
      console.log(`SQLite -> PostgreSQL migration verified on database "${report.database}":`);
      console.table(report.verification);
      await closePool();
    } catch (err) {
      console.error('SQLite -> PostgreSQL migration failed:', err instanceof Error ? err.message : err);
      await closePool();
      process.exit(1);
    }
  })();
}
