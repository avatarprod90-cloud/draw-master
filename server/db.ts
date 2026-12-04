import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';
import { createMockPool } from './mock-pg.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

export { DATA_DIR, UPLOADS_DIR, BACKUPS_DIR };

export type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

export class DatabaseError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'DB_ERROR', cause?: unknown) {
    super(message, cause ? { cause } : undefined);
    this.name = 'DatabaseError';
    this.status = status;
    this.code = code;
  }
}

export interface PostgresConnectionSettings {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  sslMode: string;
  maxPoolSize: number;
  configured: boolean;
}

const FORBIDDEN_DB_NAME_PATTERN = /red[\s_-]*hot/i;

export function assertSafeDatabaseName(databaseName: string, allowMaintenance = false): string {
  const trimmed = databaseName.trim();
  if (!trimmed) {
    throw new DatabaseError(
      503,
      'PostgreSQL database name is not configured. Set PGDATABASE=drawmaster.',
      'DB_MISCONFIGURED'
    );
  }
  if (FORBIDDEN_DB_NAME_PATTERN.test(trimmed)) {
    throw new DatabaseError(
      503,
      'Safety guard blocked connection: DRAWMASTER must use its own separate database and never target Red Hot Games.',
      'DB_SAFETY_BLOCKED'
    );
  }
  if (['template0', 'template1'].includes(trimmed.toLowerCase())) {
    throw new DatabaseError(
      503,
      'Safety guard blocked connection to a PostgreSQL template database.',
      'DB_SAFETY_BLOCKED'
    );
  }
  if (!allowMaintenance && trimmed.toLowerCase() === 'postgres') {
    throw new DatabaseError(
      503,
      'Safety guard blocked application writes to maintenance database "postgres". Point PGDATABASE to "drawmaster".',
      'DB_SAFETY_BLOCKED'
    );
  }
  return trimmed;
}

export function resolvePostgresSettings(): PostgresConnectionSettings {
  const databaseUrl = process.env.DATABASE_URL?.trim() || '';
  if (databaseUrl) {
    let parsed: URL;
    try {
      parsed = new URL(databaseUrl);
    } catch (err) {
      throw new DatabaseError(503, 'Invalid DATABASE_URL environment variable.', 'DB_MISCONFIGURED', err);
    }
    const dbName = assertSafeDatabaseName(decodeURIComponent(parsed.pathname.replace(/^\/+/, '')));
    const sslMode =
      parsed.searchParams.get('sslmode') ||
      process.env.PGSSLMODE?.trim() ||
      'disable';
    return {
      host: parsed.hostname || 'localhost',
      port: Number(parsed.port || 5432),
      user: decodeURIComponent(parsed.username || process.env.PGUSER || 'postgres'),
      password: decodeURIComponent(parsed.password || process.env.PGPASSWORD || ''),
      database: dbName,
      sslMode,
      maxPoolSize: Math.max(2, Math.min(100, Number(process.env.PGPOOL_MAX || 20) || 20)),
      configured: true,
    };
  }

  const host = process.env.PGHOST?.trim() || 'localhost';
  const port = Number(process.env.PGPORT || 5432) || 5432;
  const user = process.env.PGUSER?.trim() || 'postgres';
  const password = process.env.PGPASSWORD ?? '';
  const database = assertSafeDatabaseName(process.env.PGDATABASE?.trim() || 'drawmaster');
  const sslMode = process.env.PGSSLMODE?.trim() || 'disable';
  const maxPoolSize = Math.max(2, Math.min(100, Number(process.env.PGPOOL_MAX || 20) || 20));

  const configured = Boolean(
    process.env.PGHOST?.trim() ||
      process.env.PGDATABASE?.trim() ||
      process.env.PGUSER?.trim() ||
      process.env.PGPASSWORD
  );

  return {
    host,
    port,
    user,
    password,
    database,
    sslMode,
    maxPoolSize,
    configured,
  };
}

function buildSslOption(sslMode: string): PoolConfig['ssl'] {
  const normalized = sslMode.toLowerCase();
  if (!normalized || normalized === 'disable' || normalized === 'false') {
    return false;
  }
  if (normalized === 'verify-full' || normalized === 'verify-ca') {
    return { rejectUnauthorized: true };
  }
  return { rejectUnauthorized: false };
}

export function buildPoolConfig(overrideDatabase?: string, allowMaintenance = false): PoolConfig {
  const settings = resolvePostgresSettings();
  const database = overrideDatabase
    ? assertSafeDatabaseName(overrideDatabase, allowMaintenance)
    : settings.database;

  return {
    host: settings.host,
    port: settings.port,
    user: settings.user,
    password: settings.password,
    database,
    ssl: buildSslOption(settings.sslMode),
    max: settings.maxPoolSize,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    application_name: 'drawmaster',
  };
}

export interface DatabaseMonitorSnapshot {
  status: 'connected' | 'degraded' | 'disconnected' | 'unconfigured';
  databaseName: string;
  configured: boolean;
  connected: boolean;
  lastCheckedAt: string | null;
  lastHealthyAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  consecutiveFailures: number;
  totalQueries: number;
  failedQueries: number;
  migrationsApplied: number;
  pool: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
}

const monitorState: DatabaseMonitorSnapshot = {
  status: 'disconnected',
  databaseName: 'drawmaster',
  configured: false,
  connected: false,
  lastCheckedAt: null,
  lastHealthyAt: null,
  lastLatencyMs: null,
  lastError: null,
  consecutiveFailures: 0,
  totalQueries: 0,
  failedQueries: 0,
  migrationsApplied: 0,
  pool: { totalCount: 0, idleCount: 0, waitingCount: 0 },
};

declare global {
  var _drawmasterPgPool: Pool | undefined;
  var _drawmasterUsingMockPool: boolean | undefined;
  var _drawmasterMonitorTimer: NodeJS.Timeout | undefined;
}

export function sanitizePgErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Database error');
  const code = (err as { code?: string })?.code;
  if (code === 'DB_SAFETY_BLOCKED' || code === 'DB_MISCONFIGURED') {
    return raw;
  }
  if (code === 'ECONNREFUSED' || raw.includes('ECONNREFUSED')) {
    return 'PostgreSQL server refused connection. Verify PGHOST/PGPORT and ensure PostgreSQL is running.';
  }
  if (code === 'ENOTFOUND' || raw.includes('ENOTFOUND')) {
    return 'PostgreSQL host could not be resolved.';
  }
  if (code === '3D000') {
    return 'Target DRAWMASTER PostgreSQL database does not exist yet. Run migrations or migrations/000_create_database.sql.';
  }
  if (code === '28P01' || code === '28000') {
    return 'PostgreSQL authentication failed. Verify PGUSER and PGPASSWORD environment variables.';
  }
  if (code === '57P01' || code === '57P03' || code === '08001' || code === '08006') {
    return 'PostgreSQL connection was interrupted or the server is starting up.';
  }
  return 'PostgreSQL database is temporarily unavailable.';
}

export function isDatabaseConnectionError(err: unknown): boolean {
  if (err instanceof DatabaseError) {
    return err.status === 503;
  }
  const code = String((err as { code?: string })?.code || '');
  const message = err instanceof Error ? err.message : '';
  return (
    ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', '57P01', '57P02', '57P03', '08000', '08001', '08003', '08006', '28P01', '28000', '3D000'].includes(code) ||
    /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|Connection terminated unexpectedly/i.test(message)
  );
}

export function translateDbError(err: unknown): DatabaseError {
  if (err instanceof DatabaseError) return err;
  if (isDatabaseConnectionError(err)) {
    return new DatabaseError(503, sanitizePgErrorMessage(err), 'DB_UNAVAILABLE', err);
  }
  const code = String((err as { code?: string })?.code || '');
  if (code === '23505') {
    return new DatabaseError(409, 'A duplicate record already exists for this unique key.', 'PG_UNIQUE_VIOLATION', err);
  }
  if (code === '23503') {
    return new DatabaseError(400, 'Referenced parent record does not exist or cannot be removed.', 'PG_FOREIGN_KEY_VIOLATION', err);
  }
  if (code === '23514') {
    return new DatabaseError(400, 'Input violated database integrity constraints.', 'PG_CHECK_VIOLATION', err);
  }
  if (code === '40001' || code === '40P01') {
    return new DatabaseError(409, 'Concurrent update conflict detected. Please retry.', 'PG_SERIALIZATION_FAILURE', err);
  }
  return new DatabaseError(500, 'Database operation failed safely.', 'DB_QUERY_FAILED', err);
}

export function isUsingMockPool(): boolean {
  return Boolean(global._drawmasterUsingMockPool);
}

export function activateMockPool(): Pool {
  if (global._drawmasterPgPool && !global._drawmasterUsingMockPool) {
    const oldPool = global._drawmasterPgPool;
    global._drawmasterPgPool = undefined;
    void oldPool.end().catch(() => {});
  }
  if (!global._drawmasterPgPool) {
    console.warn('[AI Studio] PostgreSQL not connected — using in-memory mock database');
    global._drawmasterPgPool = createMockPool(DATA_DIR);
    global._drawmasterUsingMockPool = true;
    monitorState.databaseName = 'drawmaster (in-memory)';
    monitorState.configured = true;
    monitorState.connected = true;
    monitorState.status = 'connected';
    monitorState.consecutiveFailures = 0;
    monitorState.lastError = null;
  }
  return global._drawmasterPgPool;
}

export function getPool(): Pool {
  if (!global._drawmasterPgPool) {
    const settings = resolvePostgresSettings();
    monitorState.databaseName = settings.database;
    monitorState.configured = settings.configured;
    const pool = new Pool(buildPoolConfig());

    pool.on('error', (err) => {
      monitorState.connected = false;
      monitorState.status = monitorState.configured ? 'disconnected' : 'unconfigured';
      monitorState.consecutiveFailures += 1;
      monitorState.lastError = sanitizePgErrorMessage(err);
      console.error('[PostgreSQL Monitor] Idle client error:', monitorState.lastError);
    });

    pool.on('connect', () => {
      monitorState.connected = true;
      monitorState.status = 'connected';
      monitorState.consecutiveFailures = 0;
      monitorState.lastError = null;
    });

    global._drawmasterPgPool = pool;
    global._drawmasterUsingMockPool = false;
  }
  return global._drawmasterPgPool;
}

export function getMonitorSnapshot(): DatabaseMonitorSnapshot {
  const pool = global._drawmasterPgPool;
  return {
    ...monitorState,
    pool: pool
      ? {
          totalCount: pool.totalCount,
          idleCount: pool.idleCount,
          waitingCount: pool.waitingCount,
        }
      : { totalCount: 0, idleCount: 0, waitingCount: 0 },
  };
}

export function setMigrationsAppliedCount(count: number) {
  monitorState.migrationsApplied = count;
}

export async function checkDatabaseHealth(): Promise<DatabaseMonitorSnapshot> {
  const startedAt = Date.now();
  try {
    const settings = resolvePostgresSettings();
    monitorState.databaseName = isUsingMockPool() ? 'drawmaster (in-memory)' : settings.database;
    monitorState.configured = isUsingMockPool() ? true : settings.configured;
    const pool = getPool();
    await pool.query('SELECT 1');
    const latency = Date.now() - startedAt;
    const nowIso = new Date().toISOString();
    monitorState.connected = true;
    monitorState.status = 'connected';
    monitorState.lastCheckedAt = nowIso;
    monitorState.lastHealthyAt = nowIso;
    monitorState.lastLatencyMs = latency;
    monitorState.lastError = null;
    monitorState.consecutiveFailures = 0;

    try {
      const migRes = await pool.query<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations'"
      );
      if (Number(migRes.rows[0]?.cnt || 0) > 0) {
        const applied = await pool.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM schema_migrations');
        monitorState.migrationsApplied = Number(applied.rows[0]?.cnt || 0);
      }
    } catch {
      // non-fatal during initial schema inspection
    }
  } catch (err) {
    monitorState.connected = false;
    monitorState.lastCheckedAt = new Date().toISOString();
    monitorState.lastLatencyMs = Date.now() - startedAt;
    monitorState.consecutiveFailures += 1;
    monitorState.lastError = sanitizePgErrorMessage(err);
    monitorState.status = monitorState.configured ? 'disconnected' : 'unconfigured';
  }
  return getMonitorSnapshot();
}

export function startDatabaseMonitor(intervalMs = 30000) {
  if (global._drawmasterMonitorTimer) return;
  global._drawmasterMonitorTimer = setInterval(() => {
    void checkDatabaseHealth();
  }, intervalMs);
  global._drawmasterMonitorTimer.unref();
}

export function stopDatabaseMonitor() {
  if (global._drawmasterMonitorTimer) {
    clearInterval(global._drawmasterMonitorTimer);
    global._drawmasterMonitorTimer = undefined;
  }
}

export async function closePool() {
  stopDatabaseMonitor();
  if (global._drawmasterPgPool) {
    const pool = global._drawmasterPgPool;
    global._drawmasterPgPool = undefined;
    await pool.end();
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: Queryable
): Promise<QueryResult<T>> {
  monitorState.totalQueries += 1;
  try {
    const target = client || getPool();
    const res = await target.query<T>(text, params);
    monitorState.connected = true;
    monitorState.status = 'connected';
    monitorState.lastError = null;
    return res;
  } catch (err) {
    monitorState.failedQueries += 1;
    if (isDatabaseConnectionError(err)) {
      monitorState.connected = false;
      monitorState.consecutiveFailures += 1;
      monitorState.lastError = sanitizePgErrorMessage(err);
      monitorState.status = monitorState.configured ? 'disconnected' : 'unconfigured';
    }
    throw translateDbError(err);
  }
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client?: Queryable
): Promise<T | undefined> {
  const res = await query<T>(text, params, client);
  return res.rows[0];
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient;
  try {
    client = await getPool().connect();
  } catch (err) {
    monitorState.failedQueries += 1;
    monitorState.connected = false;
    monitorState.consecutiveFailures += 1;
    monitorState.lastError = sanitizePgErrorMessage(err);
    monitorState.status = monitorState.configured ? 'disconnected' : 'unconfigured';
    throw translateDbError(err);
  }

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    monitorState.connected = true;
    monitorState.status = 'connected';
    monitorState.lastError = null;
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[PostgreSQL Transaction] Rollback failed:', sanitizePgErrorMessage(rollbackErr));
    }
    throw translateDbError(err);
  } finally {
    client.release();
  }
}

export function toIso(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function toNullableIso(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export async function ensureDefaultSettings(client?: Queryable) {
  await query(
    "INSERT INTO settings (key, value) VALUES ('requireDualApproval', 'false') ON CONFLICT (key) DO NOTHING",
    [],
    client
  );
  await query(
    "INSERT INTO settings (key, value) VALUES ('cycleReminderDays', '14') ON CONFLICT (key) DO NOTHING",
    [],
    client
  );
}

export async function getSettings(
  client?: Queryable
): Promise<{ requireDualApproval: boolean; cycleReminderDays: number }> {
  const res = await query<{ key: string; value: string }>('SELECT key, value FROM settings', [], client);
  const map = new Map(res.rows.map((r) => [r.key, r.value]));
  return {
    requireDualApproval: map.get('requireDualApproval') === 'true',
    cycleReminderDays: Math.max(1, Math.min(90, Number(map.get('cycleReminderDays') || '14') || 14)),
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function addMonthsIso(isoDate: string, months: number, endOfDay = false, hourUtc = 18): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const lastDayOfOrigMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const isEndOfMonth = day === lastDayOfOrigMonth;
  const totalMonths = year * 12 + month + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const targetLastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = isEndOfMonth ? targetLastDay : Math.min(day, targetLastDay);
  if (endOfDay) {
    return new Date(Date.UTC(targetYear, targetMonth, targetDay, 23, 59, 59, 0)).toISOString();
  }
  return new Date(Date.UTC(targetYear, targetMonth, targetDay, hourUtc, 0, 0, 0)).toISOString();
}

export function formatCycleLabel(startIso: string, closeIso: string): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  };
  return `${fmt(startIso)} – ${fmt(closeIso)}`;
}

export async function recordAudit(
  actor: { id: string; email: string; role: string },
  action: string,
  summary: string,
  client?: Queryable
) {
  await query(
    'INSERT INTO audit_logs (id, actor_user_id, actor_email, actor_role, action, summary, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [crypto.randomUUID(), actor.id, actor.email, actor.role, action, summary, new Date().toISOString()],
    client
  );
}

export async function nextCustomerCode(client: Queryable): Promise<string> {
  await query('SELECT pg_advisory_xact_lock(710001)', [], client);
  const row = await queryOne<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM customers', [], client);
  let n = Number(row?.cnt ?? 0) + 1001;
  while (await queryOne('SELECT 1 FROM customers WHERE customer_code = $1', [`BLC-${n}`], client)) {
    n += 1;
  }
  return `BLC-${n}`;
}

export async function nextPantaNumber(client: Queryable): Promise<number> {
  await query('SELECT pg_advisory_xact_lock(710002)', [], client);
  const row = await queryOne<{ mx: number | null }>('SELECT MAX(panta_number) AS mx FROM draws', [], client);
  return Number(row?.mx ?? 1000) + 1;
}

export async function nextCampaignCode(client: Queryable): Promise<string> {
  await query('SELECT pg_advisory_xact_lock(710003)', [], client);
  const year = new Date().getUTCFullYear();
  const row = await queryOne<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM draws', [], client);
  let n = Number(row?.cnt ?? 0) + 1;
  let code = `BL-${year}-${String(n).padStart(2, '0')}`;
  while (await queryOne('SELECT 1 FROM draws WHERE campaign_code = $1', [code], client)) {
    n += 1;
    code = `BL-${year}-${String(n).padStart(2, '0')}`;
  }
  return code;
}

export async function buildDrawDto(drawRow: Record<string, unknown>, client?: Queryable) {
  const id = String(drawRow.id);

  const [prizesRes, entrantStats, winnerStats, childRow] = await Promise.all([
    query<Record<string, unknown>>(
      'SELECT * FROM prizes WHERE draw_id = $1 ORDER BY rank_order ASC',
      [id],
      client
    ),
    queryOne<{ totalentrants: string; eligibleentrants: string; eligibletickets: string }>(
      `SELECT
         COUNT(*)::text AS totalentrants,
         COALESCE(SUM(CASE WHEN eligible THEN 1 ELSE 0 END), 0)::text AS eligibleentrants,
         COALESCE(SUM(CASE WHEN eligible THEN ticket_count ELSE 0 END), 0)::text AS eligibletickets
       FROM entrants WHERE draw_id = $1`,
      [id],
      client
    ),
    queryOne<{ approvedwinnerscount: string; pendingwinnerscount: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END), 0)::text AS approvedwinnerscount,
         COALESCE(SUM(CASE WHEN approval_status = 'pending_approval' THEN 1 ELSE 0 END), 0)::text AS pendingwinnerscount
       FROM winners WHERE draw_id = $1`,
      [id],
      client
    ),
    queryOne<Record<string, unknown>>(
      'SELECT id, title, campaign_code, cycle_index, start_date, close_date, draw_date FROM draws WHERE parent_draw_id = $1 LIMIT 1',
      [id],
      client
    ),
  ]);

  const prizes = prizesRes.rows.map((p) => ({
    id: String(p.id),
    drawId: String(p.draw_id),
    rankOrder: Number(p.rank_order),
    title: String(p.title),
    valueDisplay: String(p.value_display),
    numericValue: Number(p.numeric_value),
    currency: String(p.currency),
    quantity: Number(p.quantity),
    description: String(p.description || ''),
  }));

  const cycleMonths = Number(drawRow.cycle_months || 4);
  const startDate = toIso(drawRow.start_date);
  const closeDate = toIso(drawRow.close_date);
  const drawDate = toIso(drawRow.draw_date);
  const nextStart = addMonthsIso(startDate, cycleMonths, false, 0);
  const nextClose = addMonthsIso(closeDate, cycleMonths, true, 23);
  const nextDraw = addMonthsIso(drawDate, cycleMonths, false, 18);

  let weekdays: number[] = [1, 2, 3, 4, 5, 6, 7];
  if (Array.isArray(drawRow.draw_weekdays)) {
    weekdays = drawRow.draw_weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  } else if (typeof drawRow.draw_weekdays === 'string') {
    try {
      const parsed = JSON.parse(drawRow.draw_weekdays);
      if (Array.isArray(parsed)) {
        weekdays = parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  if (weekdays.length === 0) weekdays = [1, 2, 3, 4, 5, 6, 7];

  return {
    id,
    pantaNumber: Number(drawRow.panta_number),
    campaignCode: String(drawRow.campaign_code),
    title: String(drawRow.title),
    drawType: String(drawRow.draw_type),
    status: String(drawRow.status),
    description: String(drawRow.description),
    rules: String(drawRow.rules),
    posterUrl: drawRow.poster_url ? String(drawRow.poster_url) : null,
    startDate,
    closeDate,
    drawDate,
    drawScheduleMode: String(drawRow.draw_schedule_mode || 'selected_day'),
    drawWeekdays: weekdays,
    cycleMonths,
    cycleIndex: Number(drawRow.cycle_index || 1),
    cycleLabel: formatCycleLabel(startDate, closeDate),
    autoScheduleNext: Boolean(drawRow.auto_schedule_next),
    parentDrawId: drawRow.parent_draw_id ? String(drawRow.parent_draw_id) : null,
    nextCycleDraw: childRow
      ? {
          id: String(childRow.id),
          title: String(childRow.title),
          campaignCode: String(childRow.campaign_code),
          cycleIndex: Number(childRow.cycle_index),
          cycleLabel: formatCycleLabel(toIso(childRow.start_date), toIso(childRow.close_date)),
        }
      : null,
    projectedNextCycle: {
      startDate: nextStart,
      closeDate: nextClose,
      drawDate: nextDraw,
      cycleLabel: formatCycleLabel(nextStart, nextClose),
    },
    prizes,
    totalEntrants: Number(entrantStats?.totalentrants ?? 0),
    eligibleEntrants: Number(entrantStats?.eligibleentrants ?? 0),
    eligibleTickets: Number(entrantStats?.eligibletickets ?? 0),
    approvedWinnersCount: Number(winnerStats?.approvedwinnerscount ?? 0),
    pendingWinnersCount: Number(winnerStats?.pendingwinnerscount ?? 0),
    createdAt: toIso(drawRow.created_at),
  };
}

export async function syncAndGetNotifications() {
  const settings = await getSettings();
  const leadMs = settings.cycleReminderDays * 86400 * 1000;
  const now = Date.now();
  const drawsRes = await query<Record<string, unknown>>(
    "SELECT * FROM draws WHERE auto_schedule_next = TRUE AND status != 'archived' ORDER BY created_at DESC"
  );

  const results: Array<{
    id: string;
    sourceDrawId: string;
    sourceCampaignCode: string;
    sourceDrawTitle: string;
    nextCycleLabel: string;
    nextCycleStart: string;
    nextCycleClose: string;
    nextCycleDraw: string;
    status: string;
  }> = [];

  for (const d of drawsRes.rows) {
    const drawId = String(d.id);
    const hasChild = await queryOne('SELECT 1 FROM draws WHERE parent_draw_id = $1', [drawId]);
    let notif = await queryOne<{ id: string; status: string }>(
      'SELECT id, status FROM schedule_notifications WHERE source_draw_id = $1',
      [drawId]
    );

    if (hasChild) {
      if (notif && notif.status !== 'scheduled') {
        await query(
          "UPDATE schedule_notifications SET status = 'scheduled', updated_at = $1 WHERE id = $2",
          [new Date().toISOString(), notif.id]
        );
      }
      continue;
    }

    const drawIso = toIso(d.draw_date);
    const closeIso = toIso(d.close_date);
    const startIso = toIso(d.start_date);
    const drawMs = Date.parse(drawIso);
    const closeMs = Date.parse(closeIso);
    const triggerMs = Math.min(Number.isNaN(drawMs) ? Infinity : drawMs, Number.isNaN(closeMs) ? Infinity : closeMs);
    const isDue = triggerMs - now <= leadMs;

    if (!notif) {
      const id = crypto.randomUUID();
      const status = isDue ? 'due' : 'upcoming';
      await query(
        `INSERT INTO schedule_notifications (id, source_draw_id, status, updated_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (source_draw_id) DO NOTHING`,
        [id, drawId, status, new Date().toISOString()]
      );
      const inserted = await queryOne<{ id: string; status: string }>(
        'SELECT id, status FROM schedule_notifications WHERE source_draw_id = $1',
        [drawId]
      );
      notif = inserted || { id, status };
    } else if (notif.status === 'upcoming' && isDue) {
      await query(
        "UPDATE schedule_notifications SET status = 'due', updated_at = $1 WHERE id = $2",
        [new Date().toISOString(), notif.id]
      );
      notif.status = 'due';
    }

    if (notif.status === 'dismissed' || notif.status === 'scheduled') continue;

    const cycleMonths = Number(d.cycle_months || 4);
    const nextStart = addMonthsIso(startIso, cycleMonths, false, 0);
    const nextClose = addMonthsIso(closeIso, cycleMonths, true, 23);
    const nextDraw = addMonthsIso(drawIso, cycleMonths, false, 18);

    results.push({
      id: notif.id,
      sourceDrawId: drawId,
      sourceCampaignCode: String(d.campaign_code),
      sourceDrawTitle: String(d.title),
      nextCycleLabel: formatCycleLabel(nextStart, nextClose),
      nextCycleStart: nextStart,
      nextCycleClose: nextClose,
      nextCycleDraw: nextDraw,
      status: notif.status,
    });
  }

  return results;
}

export async function createDatabaseBackup(backupType: 'manual' | 'pre-restore'): Promise<{
  id: string;
  filename: string;
  backupType: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
}> {
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const filename = `drawmaster_backup_${backupType}_${stamp}.json`;

  const snapshotData = await withTransaction(async (client) => {
    const [
      users,
      customers,
      draws,
      prizes,
      entrants,
      import_batches,
      vouchers,
      winners,
      schedule_notifications,
      audit_logs,
      settings,
    ] = await Promise.all([
      query('SELECT * FROM users', [], client),
      query('SELECT * FROM customers', [], client),
      query('SELECT * FROM draws', [], client),
      query('SELECT * FROM prizes', [], client),
      query('SELECT * FROM entrants', [], client),
      query('SELECT * FROM import_batches', [], client),
      query('SELECT * FROM vouchers', [], client),
      query('SELECT * FROM winners', [], client),
      query('SELECT * FROM schedule_notifications', [], client),
      query('SELECT * FROM audit_logs', [], client),
      query('SELECT * FROM settings', [], client),
    ]);

    return {
      version: 2,
      engine: 'postgresql',
      createdAt: now.toISOString(),
      backupType,
      tables: {
        users: users.rows,
        customers: customers.rows,
        draws: draws.rows,
        prizes: prizes.rows,
        entrants: entrants.rows,
        import_batches: import_batches.rows,
        vouchers: vouchers.rows,
        winners: winners.rows,
        schedule_notifications: schedule_notifications.rows,
        audit_logs: audit_logs.rows,
        settings: settings.rows,
      },
    };
  });

  const payload = JSON.stringify(snapshotData, null, 2);
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const envelope = JSON.stringify({ sha256, ...snapshotData }, null, 2);
  const filePath = path.join(BACKUPS_DIR, filename);
  fs.writeFileSync(filePath, envelope, 'utf8');
  const sizeBytes = Buffer.byteLength(envelope, 'utf8');

  const id = crypto.randomUUID();
  await query(
    'INSERT INTO backups (id, filename, backup_type, size_bytes, sha256, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
    [id, filename, backupType, sizeBytes, sha256, now.toISOString()]
  );

  return { id, filename, backupType, sizeBytes, sha256, createdAt: now.toISOString() };
}

export const ALLOWED_RESTORE_TABLES = [
  'users',
  'customers',
  'draws',
  'prizes',
  'entrants',
  'import_batches',
  'vouchers',
  'winners',
  'schedule_notifications',
  'audit_logs',
  'settings',
] as const;

export const ALLOWED_RESTORE_COLS: Record<(typeof ALLOWED_RESTORE_TABLES)[number], Set<string>> = {
  users: new Set(['id', 'full_name', 'email', 'password_hash', 'role', 'is_active', 'created_at']),
  customers: new Set([
    'id',
    'user_id',
    'customer_code',
    'full_name',
    'email',
    'phone',
    'id_number',
    'date_of_birth',
    'kyc_verified',
    'status',
    'terms_accepted_at',
    'privacy_accepted_at',
    'marketing_consent',
    'created_at',
  ]),
  draws: new Set([
    'id',
    'panta_number',
    'campaign_code',
    'title',
    'draw_type',
    'status',
    'description',
    'rules',
    'poster_url',
    'start_date',
    'close_date',
    'draw_date',
    'draw_schedule_mode',
    'draw_weekdays',
    'cycle_months',
    'cycle_index',
    'auto_schedule_next',
    'parent_draw_id',
    'created_at',
  ]),
  prizes: new Set([
    'id',
    'draw_id',
    'rank_order',
    'title',
    'value_display',
    'numeric_value',
    'currency',
    'quantity',
    'description',
  ]),
  entrants: new Set([
    'id',
    'draw_id',
    'customer_id',
    'external_ref',
    'full_name',
    'email',
    'phone',
    'ticket_count',
    'eligible',
    'ineligibility_reason',
    'created_at',
  ]),
  import_batches: new Set([
    'id',
    'draw_id',
    'filename',
    'file_type',
    'total_rows',
    'imported_rows',
    'skipped_rows',
    'imported_by_email',
    'created_at',
  ]),
  vouchers: new Set([
    'id',
    'draw_id',
    'voucher_code',
    'holder_name',
    'ticket_count',
    'status',
    'created_at',
    'redeemed_at',
  ]),
  winners: new Set([
    'id',
    'draw_id',
    'prize_id',
    'entrant_id',
    'entrant_name',
    'entrant_ref',
    'prize_title',
    'prize_value',
    'eligible_pool_count',
    'total_tickets_weight',
    'random_index',
    'pool_sha256',
    'audit_receipt_hash',
    'approval_status',
    'selected_by_user_id',
    'selected_by_email',
    'selected_at',
    'approved_by_user_id',
    'approved_by_email',
    'approved_at',
    'rejection_reason',
  ]),
  schedule_notifications: new Set(['id', 'source_draw_id', 'status', 'updated_at']),
  audit_logs: new Set(['id', 'actor_user_id', 'actor_email', 'actor_role', 'action', 'summary', 'created_at']),
  settings: new Set(['key', 'value']),
};

const BOOLEAN_COLS = new Set(['is_active', 'kyc_verified', 'marketing_consent', 'auto_schedule_next', 'eligible']);

export function normalizeRestoreCell(col: string, val: unknown): unknown {
  if (val === undefined || val === null) return null;
  if (BOOLEAN_COLS.has(col)) {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    const s = String(val).trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'yes';
  }
  if (col === 'draw_weekdays') {
    if (Array.isArray(val)) return JSON.stringify(val);
    if (typeof val === 'string') return val;
    return '[1,2,3,4,5,6,7]';
  }
  return val;
}

const LOCAL_STATE_MIRROR_PATH = path.join(DATA_DIR, '.pg_state.json');
let mirrorTimer: NodeJS.Timeout | null = null;
let mirrorWritePromise: Promise<void> = Promise.resolve();

async function writeLocalStateMirrorNow(): Promise<void> {
  const snapshotData = await withTransaction(async (client) => {
    const [
      users,
      sessions,
      customers,
      draws,
      prizes,
      entrants,
      import_batches,
      vouchers,
      winners,
      schedule_notifications,
      audit_logs,
      settings,
    ] = await Promise.all([
      query('SELECT * FROM users', [], client),
      query('SELECT * FROM sessions WHERE expires_at > NOW()', [], client),
      query('SELECT * FROM customers', [], client),
      query('SELECT * FROM draws', [], client),
      query('SELECT * FROM prizes', [], client),
      query('SELECT * FROM entrants', [], client),
      query('SELECT * FROM import_batches', [], client),
      query('SELECT * FROM vouchers', [], client),
      query('SELECT * FROM winners', [], client),
      query('SELECT * FROM schedule_notifications', [], client),
      query('SELECT * FROM audit_logs', [], client),
      query('SELECT * FROM settings', [], client),
    ]);

    return {
      version: 2,
      engine: 'postgresql',
      createdAt: new Date().toISOString(),
      tables: {
        users: users.rows,
        sessions: sessions.rows,
        customers: customers.rows,
        draws: draws.rows,
        prizes: prizes.rows,
        entrants: entrants.rows,
        import_batches: import_batches.rows,
        vouchers: vouchers.rows,
        winners: winners.rows,
        schedule_notifications: schedule_notifications.rows,
        audit_logs: audit_logs.rows,
        settings: settings.rows,
      },
    };
  });

  const payload = JSON.stringify(snapshotData, null, 2);
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const envelope = JSON.stringify({ sha256, ...snapshotData }, null, 2);
  const tmpPath = `${LOCAL_STATE_MIRROR_PATH}.tmp`;
  fs.writeFileSync(tmpPath, envelope, 'utf8');
  fs.renameSync(tmpPath, LOCAL_STATE_MIRROR_PATH);
}

export function scheduleLocalStateMirrorSave(delayMs = 200) {
  if (mirrorTimer) {
    clearTimeout(mirrorTimer);
  }
  mirrorTimer = setTimeout(() => {
    mirrorTimer = null;
    mirrorWritePromise = mirrorWritePromise
      .then(() => writeLocalStateMirrorNow())
      .catch(() => {
        // non-fatal background mirror error
      });
  }, delayMs);
  mirrorTimer.unref();
}

export async function flushLocalStateMirror(): Promise<void> {
  if (mirrorTimer) {
    clearTimeout(mirrorTimer);
    mirrorTimer = null;
    mirrorWritePromise = mirrorWritePromise
      .then(() => writeLocalStateMirrorNow())
      .catch(() => {});
  }
  await mirrorWritePromise;
}

export async function restoreLocalStateMirrorIfFresh(): Promise<boolean> {
  if (!fs.existsSync(LOCAL_STATE_MIRROR_PATH)) return false;

  let parsed: {
    sha256?: string;
    version?: number;
    engine?: string;
    createdAt?: string;
    tables?: Record<string, Array<Record<string, unknown>>>;
  };
  try {
    parsed = JSON.parse(fs.readFileSync(LOCAL_STATE_MIRROR_PATH, 'utf8'));
  } catch {
    return false;
  }

  if (!parsed?.tables || !parsed.sha256) return false;
  const payloadCandidate = {
    version: parsed.version,
    engine: parsed.engine,
    createdAt: parsed.createdAt,
    tables: parsed.tables,
  };
  const computed = crypto.createHash('sha256').update(JSON.stringify(payloadCandidate, null, 2)).digest('hex');
  if (computed !== parsed.sha256) {
    return false;
  }

  const mirrorHasCustomData =
    (parsed.tables.users?.length || 0) > 0 ||
    (parsed.tables.customers?.length || 0) > 0 ||
    (parsed.tables.audit_logs?.length || 0) > 0;
  if (!mirrorHasCustomData) {
    return false;
  }

  await withTransaction(async (client) => {
    for (const tbl of [...ALLOWED_RESTORE_TABLES].reverse()) {
      await client.query(`DELETE FROM ${tbl}`);
    }
    for (const tbl of ALLOWED_RESTORE_TABLES) {
      const rows = parsed.tables?.[tbl] || [];
      if (rows.length === 0) continue;

      const orderedRows =
        tbl === 'draws'
          ? [...rows].sort((a, b) => (a.parent_draw_id ? 1 : 0) - (b.parent_draw_id ? 1 : 0))
          : rows;

      const allowedCols = ALLOWED_RESTORE_COLS[tbl];
      const cols = Object.keys(orderedRows[0]).filter((c) => allowedCols.has(c));
      if (cols.length === 0) continue;
      const colList = cols.map((c) => `"${c}"`).join(', ');
      const placeholders = cols
        .map((c, idx) => (c === 'draw_weekdays' ? `$${idx + 1}::jsonb` : `$${idx + 1}`))
        .join(', ');
      const sqlText = `INSERT INTO ${tbl} (${colList}) VALUES (${placeholders})`;

      for (const r of orderedRows) {
        await client.query(
          sqlText,
          cols.map((c) => normalizeRestoreCell(c, r[c]))
        );
      }
    }

    const sessionCols = new Set(['token', 'user_id', 'created_at', 'expires_at']);
    for (const s of parsed.tables?.sessions || []) {
      const cols = Object.keys(s).filter((c) => sessionCols.has(c));
      if (cols.length < 4) continue;
      await client.query(
        'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4) ON CONFLICT (token) DO NOTHING',
        [s.token, s.user_id, s.created_at, s.expires_at]
      );
    }

    await ensureDefaultSettings(client);
  });

  console.log('[PostgreSQL Local] Restored saved DRAWMASTER state into freshly initialized cluster.');
  return true;
}
