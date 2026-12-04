import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

type TableName =
  | 'schema_migrations'
  | 'users'
  | 'sessions'
  | 'password_reset_tokens'
  | 'customers'
  | 'draws'
  | 'prizes'
  | 'entrants'
  | 'import_batches'
  | 'vouchers'
  | 'winners'
  | 'schedule_notifications'
  | 'audit_logs'
  | 'settings'
  | 'backups';

type Row = Record<string, unknown>;
type Store = Record<TableName, Row[]>;

const TABLE_NAMES: TableName[] = [
  'schema_migrations',
  'users',
  'sessions',
  'password_reset_tokens',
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
  'backups',
];

const OFFICIAL_SEED_DRAWS: Row[] = [
  {
    id: '11111111-1111-4111-8111-000000000001',
    panta_number: 1001,
    campaign_code: 'BL-DLD-001',
    title: 'Daily Lucky Draw',
    draw_type: 'Prize Draw',
    status: 'draft',
    description:
      'Every qualifying bet placed earns the customer an entry into the Daily Lucky Draw for a chance to win exciting prizes.',
    rules:
      'Customers must meet the campaign entry requirements. Entries must be recorded and verified. Winners are selected through an approved random draw.',
    poster_url: '/assets/aistudio/f0d35944-f61d-43eb-bca9-8a6fc6e5ae15_01389c84.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [1, 2, 3, 4, 5, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:09:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000002',
    panta_number: 1002,
    campaign_code: 'BL-MDC-002',
    title: 'Match Day Challenge',
    draw_type: 'Sports Promotion',
    status: 'draft',
    description: 'Customers predict the correct football match score for a chance to win prizes.',
    rules:
      'Predictions must be submitted before the match starts. Correct predictions qualify according to the approved scoring and prize rules.',
    poster_url: '/assets/aistudio/8f676e0f-550b-4187-a3a0-d5e1aa43c75d_d4945665.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [3, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:08:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000003',
    panta_number: 1003,
    campaign_code: 'BL-DPD-003',
    title: 'Double Points Day',
    draw_type: 'Sports Promotion',
    status: 'draft',
    description:
      'Customers earn double loyalty points on qualifying bets placed during selected promotional days.',
    rules:
      'Double points apply only to eligible bets during the advertised promotion period. Points must be calculated and credited automatically.',
    poster_url: '/assets/aistudio/1b8a2282-48a4-4afe-8336-33331dacd398_7e800e44.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T18:00:00.000Z',
    draw_schedule_mode: 'selected_day',
    draw_weekdays: [1, 2, 3, 4, 5, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:07:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000004',
    panta_number: 1004,
    campaign_code: 'BL-HHS-004',
    title: 'Happy Hour Specials',
    draw_type: 'Sports Promotion',
    status: 'draft',
    description: 'Special drink promotions available Monday to Friday between 16:00 and 18:00.',
    rules: 'Promotions are valid only during the advertised hours and subject to approved venue terms.',
    poster_url: '/assets/aistudio/bf322e08-240b-4601-8738-c36f42e1976e_ca81b77e.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [1, 2, 3, 4, 5],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:06:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000005',
    panta_number: 1005,
    campaign_code: 'BL-RPC-005',
    title: 'The Regular Punters Club',
    draw_type: 'VIP Cash Draw',
    status: 'draft',
    description: 'Reward regular customers with loyalty points, exclusive offers and bigger rewards.',
    rules:
      'Customers qualify according to approved membership and participation requirements. Rewards must be recorded against customer accounts.',
    poster_url: '/assets/aistudio/118cd321-af33-4edb-80f2-3e429ddf071a_3fc019bb.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [1, 2, 3, 4, 5, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:05:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000006',
    panta_number: 1006,
    campaign_code: 'BL-WEC-006',
    title: 'Weekend Challenge',
    draw_type: 'Sports Promotion',
    status: 'draft',
    description: 'Customers participate in free football predictions for a chance to win weekly prizes.',
    rules:
      'Predictions must be submitted before the relevant matches begin. Winners are determined using the approved prediction scoring system.',
    poster_url: '/assets/aistudio/6293a988-4325-45fc-84dc-3b91afe1c6ef_fad2c7cf.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:04:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000007',
    panta_number: 1007,
    campaign_code: 'BL-LCP-007',
    title: 'Lucky Customer',
    draw_type: 'Prize Draw',
    status: 'draft',
    description: 'One lucky qualifying customer wins a special prize every day.',
    rules:
      'Eligible customers are entered into the daily selection process. Winners must be verified before prizes are awarded.',
    poster_url: '/assets/aistudio/9fe3a703-3858-4238-b86f-59d5e8511abf_22260c04.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [1, 2, 3, 4, 5, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:03:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000008',
    panta_number: 1008,
    campaign_code: 'BL-FF-008',
    title: 'Football Fever',
    draw_type: 'Sports Promotion',
    status: 'draft',
    description:
      'A football promotion celebrating major matches, encouraging customers to watch, bet and participate.',
    rules:
      'Participation is subject to approved promotional terms, qualifying matches and eligibility requirements.',
    poster_url: '/assets/aistudio/2c0ae774-621e-45ab-9057-wdwed_d86c95e6.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [3, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:02:00.000Z',
  },
  {
    id: '11111111-1111-4111-8111-000000000009',
    panta_number: 1009,
    campaign_code: 'BL-LR-009',
    title: 'Loyalty Rewards',
    draw_type: 'VIP Cash Draw',
    status: 'draft',
    description:
      'Customers collect loyalty points through qualifying activity and redeem them for approved rewards.',
    rules:
      'Points are awarded according to the approved loyalty programme. Customers can redeem points for available rewards under the programme terms.',
    poster_url: '/assets/aistudio/7f954c73-f4f6-422f-844b-zxas_e52a1c5a.png',
    start_date: '2026-12-01T00:00:00.000Z',
    close_date: '2026-12-31T23:59:59.000Z',
    draw_date: '2026-12-31T23:59:59.000Z',
    draw_schedule_mode: 'every_day',
    draw_weekdays: [1, 2, 3, 4, 5, 6, 7],
    cycle_months: 1,
    cycle_index: 1,
    auto_schedule_next: true,
    parent_draw_id: null,
    created_at: '2026-12-01T00:01:00.000Z',
  },
];

const OFFICIAL_SEED_PRIZES: Row[] = [
  {
    id: '22222222-2222-4222-8222-000000000001',
    draw_id: '11111111-1111-4111-8111-000000000001',
    rank_order: 1,
    title: 'Daily Prizes',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Daily prizes – amount and quantity to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000002',
    draw_id: '11111111-1111-4111-8111-000000000002',
    rank_order: 1,
    title: 'Match Prediction Prizes',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Match prediction prizes – to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000003',
    draw_id: '11111111-1111-4111-8111-000000000003',
    rank_order: 1,
    title: 'Loyalty Points Campaign',
    value_display: '2x Loyalty Points',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Not applicable – loyalty points campaign.',
  },
  {
    id: '22222222-2222-4222-8222-000000000004',
    draw_id: '11111111-1111-4111-8111-000000000004',
    rank_order: 1,
    title: 'Venue Promotion (16:00–18:00)',
    value_display: 'Venue Drink Specials',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Not applicable – venue promotion.',
  },
  {
    id: '22222222-2222-4222-8222-000000000005',
    draw_id: '11111111-1111-4111-8111-000000000005',
    rank_order: 1,
    title: 'VIP Rewards',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'VIP rewards – to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000006',
    draw_id: '11111111-1111-4111-8111-000000000006',
    rank_order: 1,
    title: 'Weekly Prediction Prize',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Weekly prize – amount and quantity to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000007',
    draw_id: '11111111-1111-4111-8111-000000000007',
    rank_order: 1,
    title: 'One Daily Special Prize',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'One daily prize – amount and type to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000008',
    draw_id: '11111111-1111-4111-8111-000000000008',
    rank_order: 1,
    title: 'Football Promotional Prizes',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Football promotional prizes – to be confirmed.',
  },
  {
    id: '22222222-2222-4222-8222-000000000009',
    draw_id: '11111111-1111-4111-8111-000000000009',
    rank_order: 1,
    title: 'Loyalty Rewards',
    value_display: 'To be confirmed',
    numeric_value: 0,
    currency: 'ZAR',
    quantity: 1,
    description: 'Loyalty rewards – types and values to be confirmed.',
  },
];

function createEmptyStore(): Store {
  return {
    schema_migrations: [],
    users: [],
    sessions: [],
    password_reset_tokens: [],
    customers: [],
    draws: [],
    prizes: [],
    entrants: [],
    import_batches: [],
    vouchers: [],
    winners: [],
    schedule_notifications: [],
    audit_logs: [],
    settings: [],
    backups: [],
  };
}

function cloneStore(store: Store): Store {
  return JSON.parse(JSON.stringify(store)) as Store;
}

function toIsoStr(v: unknown): string {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function cmpDesc(a: unknown, b: unknown): number {
  const sa = toIsoStr(a);
  const sb = toIsoStr(b);
  return sb.localeCompare(sa);
}

function cmpAsc(a: unknown, b: unknown): number {
  const sa = toIsoStr(a);
  const sb = toIsoStr(b);
  return sa.localeCompare(sb);
}

function createPgError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function seedDefaults(store: Store) {
  if (store.schema_migrations.length === 0) {
    const now = new Date().toISOString();
    store.schema_migrations.push(
      { version: '001', name: '001_initial_schema.sql', checksum: 'mock', applied_at: now },
      { version: '002', name: '002_indexes_and_uniqueness.sql', checksum: 'mock', applied_at: now },
      { version: '003', name: '003_official_betlink_campaigns.sql', checksum: 'mock', applied_at: now },
      { version: '004', name: '004_sadmin_role.sql', checksum: 'mock', applied_at: now }
    );
  }
  if (store.settings.length === 0) {
    store.settings.push(
      { key: 'requireDualApproval', value: 'false' },
      { key: 'cycleReminderDays', value: '14' }
    );
  }
  if (store.draws.length === 0) {
    store.draws.push(...(JSON.parse(JSON.stringify(OFFICIAL_SEED_DRAWS)) as Row[]));
    store.prizes.push(...(JSON.parse(JSON.stringify(OFFICIAL_SEED_PRIZES)) as Row[]));
  } else {
    const campaignPosterMap = new Map<string, string>([
      ['BL-DLD-001', '/assets/aistudio/f0d35944-f61d-43eb-bca9-8a6fc6e5ae15_01389c84.png'],
      ['BL-MDC-002', '/assets/aistudio/8f676e0f-550b-4187-a3a0-d5e1aa43c75d_d4945665.png'],
      ['BL-DPD-003', '/assets/aistudio/1b8a2282-48a4-4afe-8336-33331dacd398_7e800e44.png'],
      ['BL-HHS-004', '/assets/aistudio/bf322e08-240b-4601-8738-c36f42e1976e_ca81b77e.png'],
      ['BL-RPC-005', '/assets/aistudio/118cd321-af33-4edb-80f2-3e429ddf071a_3fc019bb.png'],
      ['BL-WEC-006', '/assets/aistudio/6293a988-4325-45fc-84dc-3b91afe1c6ef_fad2c7cf.png'],
      ['BL-LCP-007', '/assets/aistudio/9fe3a703-3858-4238-b86f-59d5e8511abf_22260c04.png'],
      ['BL-FF-008', '/assets/aistudio/2c0ae774-621e-45ab-9057-wdwed_d86c95e6.png'],
      ['BL-LR-009', '/assets/aistudio/7f954c73-f4f6-422f-844b-zxas_e52a1c5a.png'],
    ]);
    for (const d of store.draws) {
      const code = typeof d.campaign_code === 'string' ? d.campaign_code : '';
      const mapped = campaignPosterMap.get(code);
      if (mapped) {
        d.poster_url = mapped;
      }
    }
  }
}

function loadMirrorIfValid(mirrorPath: string): Store | null {
  try {
    if (!fs.existsSync(mirrorPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(mirrorPath, 'utf8')) as {
      sha256?: string;
      version?: number;
      engine?: string;
      createdAt?: string;
      tables?: Record<string, Row[]>;
    };
    if (!parsed?.tables || !parsed.sha256) return null;
    const payloadCandidate = {
      version: parsed.version,
      engine: parsed.engine,
      createdAt: parsed.createdAt,
      tables: parsed.tables,
    };
    const computed = crypto
      .createHash('sha256')
      .update(JSON.stringify(payloadCandidate, null, 2))
      .digest('hex');
    if (computed !== parsed.sha256) return null;

    const store = createEmptyStore();
    for (const tbl of TABLE_NAMES) {
      const rows = parsed.tables[tbl];
      if (Array.isArray(rows)) {
        store[tbl] = rows.map((r) => ({ ...r }));
      }
    }
    seedDefaults(store);
    return store;
  } catch {
    return null;
  }
}

function result<T extends QueryResultRow>(rows: Row[], rowCount?: number): QueryResult<T> {
  return {
    rows: rows as T[],
    rowCount: rowCount ?? rows.length,
    command: 'SELECT',
    oid: 0,
    fields: [],
  };
}

function parseInsertColumns(sql: string): { table: TableName; cols: string[] } | null {
  const m = sql.match(/^INSERT\s+INTO\s+([a-z_]+)\s*\(([^)]+)\)\s*VALUES/i);
  if (!m) return null;
  const table = m[1].toLowerCase() as TableName;
  const cols = m[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  return { table, cols };
}

function normalizeJsonWeekdays(val: unknown): number[] {
  if (Array.isArray(val)) return val.map(Number);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map(Number);
    } catch {
      // ignore
    }
  }
  return [1, 2, 3, 4, 5, 6, 7];
}

const STATUS_ORDER: Record<string, number> = {
  active: 0,
  upcoming: 1,
  draft: 2,
  paused: 3,
  completed: 4,
};

export function createMockPool(dataDir: string): Pool {
  const mirrorPath = path.join(dataDir, '.pg_state.json');
  let store: Store = loadMirrorIfValid(mirrorPath) ?? createEmptyStore();
  seedDefaults(store);

  function executeSql<T extends QueryResultRow = QueryResultRow>(
    activeStore: Store,
    rawSql: string,
    params: unknown[] = []
  ): QueryResult<T> {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const low = sql.toLowerCase();

    // No-op / health / advisory locks / schema checks
    if (
      low === 'select 1' ||
      low.startsWith('select pg_advisory_') ||
      low === 'begin' ||
      low === 'commit' ||
      low === 'rollback' ||
      low === 'checkpoint'
    ) {
      return result<T>(low === 'select 1' ? [{ '?column?': 1 }] : [], 1);
    }

    if (low.includes('from information_schema.tables')) {
      return result<T>([{ cnt: '1' }]);
    }
    if (low === 'select count(*)::text as cnt from schema_migrations') {
      return result<T>([{ cnt: String(activeStore.schema_migrations.length) }]);
    }

    // ==================== USERS ====================
    if (low === "select count(*)::text as cnt from users where role in ('sadmin', 'admin') and is_active = true") {
      const cnt = activeStore.users.filter((u) => (u.role === 'sadmin' || u.role === 'admin') && Boolean(u.is_active)).length;
      return result<T>([{ cnt: String(cnt) }]);
    }
    if (low === "select count(*)::text as cnt from users where role in ('sadmin', 'admin')") {
      const cnt = activeStore.users.filter((u) => u.role === 'sadmin' || u.role === 'admin').length;
      return result<T>([{ cnt: String(cnt) }]);
    }
    if (low === "select count(*)::text as cnt from users where role = 'sadmin' and is_active = true") {
      const cnt = activeStore.users.filter((u) => u.role === 'sadmin' && Boolean(u.is_active)).length;
      return result<T>([{ cnt: String(cnt) }]);
    }
    if (low.includes('from users where lower(email) = lower($1)')) {
      const target = String(params[0] ?? '').trim().toLowerCase();
      const rows = activeStore.users.filter((u) => String(u.email).toLowerCase() === target).map((u) => ({ ...u }));
      return result<T>(rows);
    }
    if (low.includes('from users where id = $1')) {
      const target = String(params[0] ?? '');
      const rows = activeStore.users.filter((u) => u.id === target).map((u) => ({ ...u }));
      return result<T>(rows);
    }
    if (low.includes("from users where role != 'customer'")) {
      const rows = activeStore.users
        .filter((u) => u.role !== 'customer')
        .sort((a, b) => cmpAsc(a.created_at, b.created_at))
        .map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          role: u.role,
          is_active: u.is_active,
          created_at: u.created_at,
        }));
      return result<T>(rows);
    }
    if (low === 'select * from users') {
      return result<T>(activeStore.users.map((u) => ({ ...u })));
    }
    if (low.startsWith('insert into users (id, full_name, email, password_hash, role, is_active, created_at) values')) {
      const id = String(params[0]);
      const full_name = String(params[1]);
      const email = String(params[2]).toLowerCase();
      const password_hash = String(params[3]);
      const role = String(params[4]);
      const created_at = String(params[5]);
      const dup = activeStore.users.find((u) => String(u.email).toLowerCase() === email);
      if (dup) {
        if (low.includes('on conflict')) return result<T>([], 0);
        throw createPgError('23505', 'Duplicate user email');
      }
      activeStore.users.push({ id, full_name, email, password_hash, role, is_active: true, created_at });
      return result<T>([], 1);
    }
    if (low === 'update users set full_name = $1 where id = $2') {
      const row = activeStore.users.find((u) => u.id === params[1]);
      if (row) row.full_name = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update users set password_hash = $1 where id = $2') {
      const row = activeStore.users.find((u) => u.id === params[1]);
      if (row) row.password_hash = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update users set role = $1 where id = $2') {
      const row = activeStore.users.find((u) => u.id === params[1]);
      if (row) row.role = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update users set is_active = $1 where id = $2') {
      const row = activeStore.users.find((u) => u.id === params[1]);
      if (row) row.is_active = Boolean(params[0]);
      return result<T>([], row ? 1 : 0);
    }

    // ==================== SESSIONS ====================
    if (low.includes('from sessions s join users u on u.id = s.user_id where s.token = $1')) {
      const token = String(params[0] ?? '');
      const s = activeStore.sessions.find((x) => x.token === token);
      if (!s) return result<T>([]);
      const u = activeStore.users.find((x) => x.id === s.user_id);
      if (!u) return result<T>([]);
      return result<T>([
        {
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          role: u.role,
          is_active: u.is_active,
          expires_at: s.expires_at,
        },
      ]);
    }
    if (low === 'select token, user_id, created_at, expires_at from sessions where token = $1') {
      const rows = activeStore.sessions.filter((s) => s.token === params[0]).map((s) => ({ ...s }));
      return result<T>(rows);
    }
    if (low === 'select * from sessions where expires_at > now()') {
      const now = Date.now();
      const rows = activeStore.sessions.filter((s) => Date.parse(toIsoStr(s.expires_at)) > now).map((s) => ({ ...s }));
      return result<T>(rows);
    }
    if (low.startsWith('insert into sessions (token, user_id, created_at, expires_at)')) {
      const [token, user_id, created_at, expires_at] = params;
      const dup = activeStore.sessions.find((s) => s.token === token);
      if (dup) {
        if (low.includes('on conflict')) return result<T>([], 0);
        throw createPgError('23505', 'Duplicate session token');
      }
      activeStore.sessions.push({ token, user_id, created_at, expires_at });
      return result<T>([], 1);
    }
    if (low === 'delete from sessions where token = $1') {
      const before = activeStore.sessions.length;
      activeStore.sessions = activeStore.sessions.filter((s) => s.token !== params[0]);
      return result<T>([], before - activeStore.sessions.length);
    }
    if (low === 'delete from sessions where user_id = $1') {
      const before = activeStore.sessions.length;
      activeStore.sessions = activeStore.sessions.filter((s) => s.user_id !== params[0]);
      return result<T>([], before - activeStore.sessions.length);
    }

    // ==================== PASSWORD RESET TOKENS ====================
    if (low.includes('from password_reset_tokens where user_id = $1 and token_hash = $2')) {
      const rows = activeStore.password_reset_tokens
        .filter((t) => t.user_id === params[0] && t.token_hash === params[1])
        .map((t) => ({ ...t }));
      return result<T>(rows);
    }
    if (low === 'update password_reset_tokens set used_at = $1 where user_id = $2 and used_at is null') {
      let count = 0;
      for (const t of activeStore.password_reset_tokens) {
        if (t.user_id === params[1] && !t.used_at) {
          t.used_at = params[0];
          count += 1;
        }
      }
      return result<T>([], count);
    }
    if (low === 'update password_reset_tokens set used_at = $1 where id = $2') {
      const row = activeStore.password_reset_tokens.find((t) => t.id === params[1]);
      if (row) row.used_at = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low.startsWith('insert into password_reset_tokens')) {
      const [id, user_id, token_hash, expires_at, created_at] = params;
      activeStore.password_reset_tokens.push({ id, user_id, token_hash, expires_at, used_at: null, created_at });
      return result<T>([], 1);
    }

    // ==================== CUSTOMERS ====================
    if (low === 'select count(*)::text as cnt from customers') {
      return result<T>([{ cnt: String(activeStore.customers.length) }]);
    }
    if (low.includes('as totalcustomers') && low.includes('from customers')) {
      const verified = activeStore.customers.filter((c) => Boolean(c.kyc_verified)).length;
      return result<T>([
        { totalcustomers: String(activeStore.customers.length), verifiedcustomers: String(verified) },
      ]);
    }
    if (low.includes('from customers where lower(email) = lower($1)')) {
      const target = String(params[0] ?? '').trim().toLowerCase();
      const rows = activeStore.customers.filter((c) => String(c.email).toLowerCase() === target).map((c) => ({ ...c }));
      return result<T>(rows);
    }
    if (low === 'select 1 from customers where customer_code = $1') {
      const rows = activeStore.customers.filter((c) => c.customer_code === params[0]).map(() => ({ '?column?': 1 }));
      return result<T>(rows);
    }
    if (low.includes('from customers where user_id = $1')) {
      const rows = activeStore.customers.filter((c) => c.user_id === params[0]).map((c) => ({ ...c }));
      return result<T>(rows);
    }
    if (low.includes('from customers where id = $1')) {
      const rows = activeStore.customers.filter((c) => c.id === params[0]).map((c) => ({ ...c }));
      return result<T>(rows);
    }
    if (low.includes('as entry_count from customers c')) {
      const rows = [...activeStore.customers]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((c) => ({
          ...c,
          entry_count: String(activeStore.entrants.filter((e) => e.customer_id === c.id).length),
        }));
      return result<T>(rows);
    }
    if (low === 'select * from customers order by created_at desc') {
      const rows = [...activeStore.customers]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((c) => ({ ...c }));
      return result<T>(rows);
    }
    if (low === 'select * from customers') {
      return result<T>(activeStore.customers.map((c) => ({ ...c })));
    }
    if (low.startsWith('insert into customers (')) {
      if (low.includes('terms_accepted_at')) {
        const [
          id,
          user_id,
          customer_code,
          full_name,
          email,
          phone,
          id_number,
          date_of_birth,
          terms_accepted_at,
          privacy_accepted_at,
          marketing_consent,
          created_at,
        ] = params;
        const lowerEmail = String(email).toLowerCase();
        if (activeStore.customers.some((c) => String(c.email).toLowerCase() === lowerEmail)) {
          throw createPgError('23505', 'Duplicate customer email');
        }
        activeStore.customers.push({
          id,
          user_id,
          customer_code,
          full_name,
          email: lowerEmail,
          phone: phone ?? '',
          id_number: id_number ?? '',
          date_of_birth: date_of_birth ?? '',
          kyc_verified: false,
          status: 'active',
          terms_accepted_at,
          privacy_accepted_at,
          marketing_consent: Boolean(marketing_consent),
          created_at,
        });
        return result<T>([], 1);
      }
      if (low.includes('user_id')) {
        const [id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, created_at] =
          params;
        const lowerEmail = String(email).toLowerCase();
        if (activeStore.customers.some((c) => String(c.email).toLowerCase() === lowerEmail)) {
          throw createPgError('23505', 'Duplicate customer email');
        }
        activeStore.customers.push({
          id,
          user_id,
          customer_code,
          full_name,
          email: lowerEmail,
          phone: phone ?? '',
          id_number: id_number ?? '',
          date_of_birth: date_of_birth ?? '',
          kyc_verified: Boolean(kyc_verified),
          status: 'active',
          terms_accepted_at: null,
          privacy_accepted_at: null,
          marketing_consent: false,
          created_at,
        });
        return result<T>([], 1);
      }
      if (low.includes("on conflict (email) do nothing")) {
        const [id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, created_at] = params;
        const lowerEmail = String(email).toLowerCase();
        if (activeStore.customers.some((c) => String(c.email).toLowerCase() === lowerEmail)) {
          return result<T>([], 0);
        }
        activeStore.customers.push({
          id,
          user_id: null,
          customer_code,
          full_name,
          email: lowerEmail,
          phone: phone ?? '',
          id_number: id_number ?? '',
          date_of_birth: date_of_birth ?? '',
          kyc_verified: Boolean(kyc_verified),
          status: 'active',
          terms_accepted_at: null,
          privacy_accepted_at: null,
          marketing_consent: false,
          created_at,
        });
        return result<T>([], 1);
      }
    }
    if (low === 'update customers set full_name = $1 where id = $2') {
      const row = activeStore.customers.find((c) => c.id === params[1]);
      if (row) row.full_name = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update customers set phone = $1 where id = $2') {
      const row = activeStore.customers.find((c) => c.id === params[1]);
      if (row) row.phone = params[0];
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update customers set kyc_verified = $1, status = $2 where id = $3') {
      const row = activeStore.customers.find((c) => c.id === params[2]);
      if (row) {
        row.kyc_verified = Boolean(params[0]);
        row.status = params[1];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update customers set phone = $1, marketing_consent = $2 where id = $3') {
      const row = activeStore.customers.find((c) => c.id === params[2]);
      if (row) {
        row.phone = params[0];
        row.marketing_consent = Boolean(params[1]);
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update customers set user_id = $1 where id = $2') {
      const row = activeStore.customers.find((c) => c.id === params[1]);
      if (row) row.user_id = params[0];
      return result<T>([], row ? 1 : 0);
    }

    // ==================== DRAWS ====================
    if (low === 'select max(panta_number) as mx from draws') {
      const mx = activeStore.draws.reduce((m, d) => Math.max(m, Number(d.panta_number || 0)), 1000);
      return result<T>([{ mx: activeStore.draws.length > 0 ? mx : null }]);
    }
    if (low === 'select count(*)::text as cnt from draws') {
      return result<T>([{ cnt: String(activeStore.draws.length) }]);
    }
    if (low.includes('from draws where status != \'archived\' order by case status')) {
      const rows = activeStore.draws
        .filter((d) => d.status !== 'archived')
        .sort((a, b) => {
          const sa = STATUS_ORDER[String(a.status)] ?? 5;
          const sb = STATUS_ORDER[String(b.status)] ?? 5;
          if (sa !== sb) return sa - sb;
          return cmpDesc(a.created_at, b.created_at);
        })
        .map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low === "select * from draws where auto_schedule_next = true and status != 'archived' order by created_at desc") {
      const rows = activeStore.draws
        .filter((d) => Boolean(d.auto_schedule_next) && d.status !== 'archived')
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low === "select * from draws where status in ('completed', 'archived') order by draw_date desc") {
      const rows = activeStore.draws
        .filter((d) => d.status === 'completed' || d.status === 'archived')
        .sort((a, b) => cmpDesc(a.draw_date, b.draw_date))
        .map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low === 'select * from draws order by created_at desc') {
      const rows = [...activeStore.draws]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low === 'select * from draws') {
      return result<T>(activeStore.draws.map((d) => ({ ...d })));
    }
    if (low.includes('from draws where id = $1')) {
      const excludeArchived = low.includes("status != 'archived'");
      const rows = activeStore.draws
        .filter((d) => d.id === params[0] && (!excludeArchived || d.status !== 'archived'))
        .map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low.includes('from draws where campaign_code = $1')) {
      const rows = activeStore.draws.filter((d) => d.campaign_code === params[0]).map((d) => ({ ...d }));
      return result<T>(rows);
    }
    if (low.includes('from draws where parent_draw_id = $1')) {
      const rows = activeStore.draws.filter((d) => d.parent_draw_id === params[0]).map((d) => ({ ...d }));
      return result<T>(low.includes('limit 1') ? rows.slice(0, 1) : rows);
    }
    if (low.startsWith('insert into draws (id, panta_number, campaign_code')) {
      if (params.length === 17) {
        const [
          id,
          panta_number,
          campaign_code,
          title,
          draw_type,
          status,
          description,
          rules,
          poster_url,
          start_date,
          close_date,
          draw_date,
          draw_schedule_mode,
          draw_weekdays,
          cycle_months,
          auto_schedule_next,
          created_at,
        ] = params;
        if (activeStore.draws.some((d) => d.campaign_code === campaign_code)) {
          throw createPgError('23505', 'Duplicate campaign_code');
        }
        activeStore.draws.push({
          id,
          panta_number,
          campaign_code,
          title,
          draw_type,
          status,
          description,
          rules,
          poster_url,
          start_date,
          close_date,
          draw_date,
          draw_schedule_mode,
          draw_weekdays: normalizeJsonWeekdays(draw_weekdays),
          cycle_months,
          cycle_index: 1,
          auto_schedule_next: Boolean(auto_schedule_next),
          parent_draw_id: null,
          created_at,
        });
        return result<T>([], 1);
      }
      if (params.length === 19) {
        const [
          id,
          panta_number,
          campaign_code,
          title,
          draw_type,
          status,
          description,
          rules,
          poster_url,
          start_date,
          close_date,
          draw_date,
          draw_schedule_mode,
          draw_weekdays,
          cycle_months,
          cycle_index,
          auto_schedule_next,
          parent_draw_id,
          created_at,
        ] = params;
        if (activeStore.draws.some((d) => d.campaign_code === campaign_code)) {
          throw createPgError('23505', 'Duplicate campaign_code');
        }
        activeStore.draws.push({
          id,
          panta_number,
          campaign_code,
          title,
          draw_type,
          status,
          description,
          rules,
          poster_url,
          start_date,
          close_date,
          draw_date,
          draw_schedule_mode,
          draw_weekdays: normalizeJsonWeekdays(draw_weekdays),
          cycle_months,
          cycle_index,
          auto_schedule_next: Boolean(auto_schedule_next),
          parent_draw_id,
          created_at,
        });
        return result<T>([], 1);
      }
    }
    if (low.startsWith('update draws set title = $1, draw_type = $2')) {
      const row = activeStore.draws.find((d) => d.id === params[12]);
      if (row) {
        row.title = params[0];
        row.draw_type = params[1];
        row.description = params[2];
        row.rules = params[3];
        row.poster_url = params[4];
        row.start_date = params[5];
        row.close_date = params[6];
        row.draw_date = params[7];
        row.draw_schedule_mode = params[8];
        row.draw_weekdays = normalizeJsonWeekdays(params[9]);
        row.cycle_months = params[10];
        row.auto_schedule_next = Boolean(params[11]);
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update draws set status = $1 where id = $2') {
      const row = activeStore.draws.find((d) => d.id === params[1]);
      if (row) row.status = params[0];
      return result<T>([], row ? 1 : 0);
    }

    // ==================== PRIZES ====================
    if (low === 'select * from prizes where draw_id = $1 order by rank_order asc') {
      const rows = activeStore.prizes
        .filter((p) => p.draw_id === params[0])
        .sort((a, b) => Number(a.rank_order) - Number(b.rank_order))
        .map((p) => ({ ...p }));
      return result<T>(rows);
    }
    if (low === 'select * from prizes where id = $1 and draw_id = $2') {
      const rows = activeStore.prizes
        .filter((p) => p.id === params[0] && p.draw_id === params[1])
        .map((p) => ({ ...p }));
      return result<T>(rows);
    }
    if (low === 'select * from prizes') {
      return result<T>(activeStore.prizes.map((p) => ({ ...p })));
    }
    if (low.startsWith('insert into prizes (id, draw_id, rank_order')) {
      const [id, draw_id, rank_order, title, value_display, numeric_value, currency, quantity, description] = params;
      activeStore.prizes.push({
        id,
        draw_id,
        rank_order,
        title,
        value_display,
        numeric_value,
        currency,
        quantity,
        description,
      });
      return result<T>([], 1);
    }
    if (low === 'delete from prizes where draw_id = $1') {
      const before = activeStore.prizes.length;
      activeStore.prizes = activeStore.prizes.filter((p) => p.draw_id !== params[0]);
      return result<T>([], before - activeStore.prizes.length);
    }

    // ==================== ENTRANTS ====================
    if (low.includes('as totalentrants') && low.includes('from entrants where draw_id = $1')) {
      const rows = activeStore.entrants.filter((e) => e.draw_id === params[0]);
      const eligibleRows = rows.filter((e) => Boolean(e.eligible));
      const eligibletickets = eligibleRows.reduce((s, e) => s + Number(e.ticket_count || 0), 0);
      return result<T>([
        {
          totalentrants: String(rows.length),
          eligibleentrants: String(eligibleRows.length),
          eligibletickets: String(eligibletickets),
        },
      ]);
    }
    if (low.includes('as totalentrants') && low.includes('from entrants')) {
      const rows = activeStore.entrants;
      const eligibleRows = rows.filter((e) => Boolean(e.eligible));
      return result<T>([
        {
          totalentrants: String(rows.length),
          eligibleentrants: String(eligibleRows.length),
        },
      ]);
    }
    if (low.includes('from entrants e join draws d on d.id = e.draw_id where upper(e.external_ref) = $1')) {
      const code = String(params[0] ?? '').toUpperCase();
      const e = activeStore.entrants.find((x) => String(x.external_ref).toUpperCase() === code);
      if (!e) return result<T>([]);
      const d = activeStore.draws.find((x) => x.id === e.draw_id);
      if (!d) return result<T>([]);
      return result<T>([
        {
          ...e,
          draw_title: d.title,
          campaign_code: d.campaign_code,
          draw_status: d.status,
          draw_date: d.draw_date,
          draw_schedule_mode: d.draw_schedule_mode,
          draw_weekdays: d.draw_weekdays,
        },
      ]);
    }
    if (low.includes('from entrants e join draws d on d.id = e.draw_id where e.customer_id = $1')) {
      const rows = activeStore.entrants
        .filter((e) => e.customer_id === params[0])
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .flatMap((e) => {
          const d = activeStore.draws.find((x) => x.id === e.draw_id);
          if (!d) return [];
          return [
            {
              ...e,
              draw_title: d.title,
              campaign_code: d.campaign_code,
              start_date: d.start_date,
              close_date: d.close_date,
              draw_date: d.draw_date,
              draw_status: d.status,
            },
          ];
        });
      return result<T>(rows);
    }
    if (/^select .+ from entrants where draw_id = \$1 order by created_at (asc|desc)( limit \d+)?$/.test(low)) {
      const isDesc = low.includes('order by created_at desc');
      const limitMatch = low.match(/limit (\d+)$/);
      const limit = limitMatch ? Number(limitMatch[1]) : null;
      const sorted = activeStore.entrants
        .filter((e) => e.draw_id === params[0])
        .sort((a, b) => (isDesc ? cmpDesc(a.created_at, b.created_at) : cmpAsc(a.created_at, b.created_at)))
        .map((e) => ({ ...e }));
      return result<T>(limit !== null ? sorted.slice(0, limit) : sorted);
    }
    if (low === 'select * from entrants where draw_id = $1 and eligible = true order by id asc') {
      const rows = activeStore.entrants
        .filter((e) => e.draw_id === params[0] && Boolean(e.eligible))
        .sort((a, b) => cmpAsc(a.id, b.id))
        .map((e) => ({ ...e }));
      return result<T>(rows);
    }
    if (low === 'select id, customer_id, email, eligible, ineligibility_reason from entrants where draw_id = $1 for update') {
      const rows = activeStore.entrants.filter((e) => e.draw_id === params[0]).map((e) => ({ ...e }));
      return result<T>(rows);
    }
    if (low === 'select customer_id from entrants where draw_id = $1 and customer_id is not null') {
      const rows = activeStore.entrants
        .filter((e) => e.draw_id === params[0] && e.customer_id)
        .map((e) => ({ customer_id: e.customer_id }));
      return result<T>(rows);
    }
    if (low.includes('from entrants where draw_id = $1 and customer_id = $2')) {
      const rows = activeStore.entrants
        .filter((e) => e.draw_id === params[0] && e.customer_id === params[1])
        .map((e) => ({ ...e }));
      return result<T>(rows);
    }
    if (low.includes('from entrants where draw_id = $1 and upper(external_ref) = upper($2)')) {
      const refUpper = String(params[1] ?? '').toUpperCase();
      const rows = activeStore.entrants
        .filter((e) => e.draw_id === params[0] && String(e.external_ref).toUpperCase() === refUpper)
        .map((e) => ({ id: e.id, customer_id: e.customer_id }));
      return result<T>(rows);
    }
    if (low === 'select * from entrants where id = $1 for update') {
      const rows = activeStore.entrants.filter((e) => e.id === params[0]).map((e) => ({ ...e }));
      return result<T>(rows);
    }
    if (low === 'select * from entrants where customer_id = $1') {
      const rows = activeStore.entrants.filter((e) => e.customer_id === params[0]).map((e) => ({ ...e }));
      return result<T>(rows);
    }
    if (low === 'select * from entrants') {
      return result<T>(activeStore.entrants.map((e) => ({ ...e })));
    }
    if (low.startsWith('insert into entrants (')) {
      const insertMatch = sql.match(/^INSERT\s+INTO\s+entrants\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
      const parsed: Row = {};
      if (insertMatch) {
        const cols = insertMatch[1].split(',').map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase());
        const vals = insertMatch[2].split(',').map((v) => v.trim());
        cols.forEach((col, i) => {
          const expr = vals[i] ?? '';
          const paramMatch = expr.match(/^\$(\d+)$/);
          if (paramMatch) {
            parsed[col] = params[Number(paramMatch[1]) - 1];
          } else if (/^true$/i.test(expr)) {
            parsed[col] = true;
          } else if (/^false$/i.test(expr)) {
            parsed[col] = false;
          } else if (/^null$/i.test(expr)) {
            parsed[col] = null;
          } else if (/^'(.*)'$/.test(expr)) {
            parsed[col] = expr.slice(1, -1);
          }
        });
      }
      const row: Row = {
        id: parsed.id,
        draw_id: parsed.draw_id,
        customer_id: parsed.customer_id ?? null,
        external_ref: parsed.external_ref,
        full_name: parsed.full_name,
        email: parsed.email ?? '',
        phone: parsed.phone ?? '',
        ticket_count: Number(parsed.ticket_count || 1),
        eligible: parsed.eligible === undefined ? true : Boolean(parsed.eligible),
        ineligibility_reason: parsed.ineligibility_reason ?? '',
        created_at: parsed.created_at || new Date().toISOString(),
      };
      const dupRef = activeStore.entrants.some(
        (e) => e.draw_id === row.draw_id && e.external_ref === row.external_ref
      );
      const dupCust =
        row.customer_id !== null &&
        activeStore.entrants.some((e) => e.draw_id === row.draw_id && e.customer_id === row.customer_id);
      if (dupRef || dupCust) {
        if (low.includes('on conflict')) return result<T>([], 0);
        throw createPgError('23505', 'Duplicate entrant');
      }
      activeStore.entrants.push(row);
      return result<T>([], 1);
    }
    if (low === 'update entrants set ticket_count = $1 where id = $2') {
      const row = activeStore.entrants.find((e) => e.id === params[1]);
      if (row) {
        row.ticket_count = Number(params[0] || 1);
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update entrants set ticket_count = ticket_count + $1 where id = $2') {
      const row = activeStore.entrants.find((e) => e.id === params[1]);
      if (row) {
        row.ticket_count = Number(row.ticket_count || 0) + Number(params[0] || 0);
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update entrants set customer_id = $1, eligible = $2, ineligibility_reason = $3 where id = $4') {
      const row = activeStore.entrants.find((e) => e.id === params[3]);
      if (row) {
        row.customer_id = params[0];
        row.eligible = Boolean(params[1]);
        row.ineligibility_reason = params[2];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'update entrants set eligible = $1, ineligibility_reason = $2 where id = $3') {
      const row = activeStore.entrants.find((e) => e.id === params[2]);
      if (row) {
        row.eligible = Boolean(params[0]);
        row.ineligibility_reason = params[1];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === 'delete from entrants where draw_id = $1 and id = any($2::text[])') {
      const ids = new Set(Array.isArray(params[1]) ? params[1].map(String) : []);
      const before = activeStore.entrants.length;
      activeStore.entrants = activeStore.entrants.filter((e) => !(e.draw_id === params[0] && ids.has(String(e.id))));
      return result<T>([], before - activeStore.entrants.length);
    }

    // ==================== IMPORT BATCHES ====================
    if (low === 'select * from import_batches where draw_id = $1 order by created_at desc') {
      const rows = activeStore.import_batches
        .filter((b) => b.draw_id === params[0])
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((b) => ({ ...b }));
      return result<T>(rows);
    }
    if (low === 'select * from import_batches') {
      return result<T>(activeStore.import_batches.map((b) => ({ ...b })));
    }
    if (low.startsWith('insert into import_batches')) {
      const [id, draw_id, filename, file_type, total_rows, imported_rows, skipped_rows, imported_by_email, created_at] =
        params;
      activeStore.import_batches.push({
        id,
        draw_id,
        filename,
        file_type,
        total_rows,
        imported_rows,
        skipped_rows,
        imported_by_email,
        created_at,
      });
      return result<T>([], 1);
    }

    // ==================== VOUCHERS ====================
    if (low.includes('from vouchers v join draws d on d.id = v.draw_id where upper(v.voucher_code) = $1')) {
      const code = String(params[0] ?? '').toUpperCase();
      const v = activeStore.vouchers.find((x) => String(x.voucher_code).toUpperCase() === code);
      if (!v) return result<T>([]);
      const d = activeStore.draws.find((x) => x.id === v.draw_id);
      if (!d) return result<T>([]);
      return result<T>([
        {
          ...v,
          draw_title: d.title,
          campaign_code: d.campaign_code,
          draw_status: d.status,
          draw_date: d.draw_date,
          draw_schedule_mode: d.draw_schedule_mode,
          draw_weekdays: d.draw_weekdays,
        },
      ]);
    }
    if (/^select .+ from vouchers where draw_id = \$1 order by created_at desc( limit \d+)?$/.test(low)) {
      const limitMatch = low.match(/limit (\d+)$/);
      const limit = limitMatch ? Number(limitMatch[1]) : null;
      const rows = activeStore.vouchers
        .filter((v) => v.draw_id === params[0])
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((v) => ({ ...v }));
      return result<T>(limit !== null ? rows.slice(0, limit) : rows);
    }
    if (low.includes('from vouchers where draw_id = $1 and voucher_code = $2')) {
      const rows = activeStore.vouchers
        .filter((v) => v.draw_id === params[0] && v.voucher_code === params[1])
        .map((v) => ({ ...v }));
      return result<T>(rows);
    }
    if (low === 'select * from vouchers where id = $1 for update') {
      const rows = activeStore.vouchers.filter((v) => v.id === params[0]).map((v) => ({ ...v }));
      return result<T>(rows);
    }
    if (low === 'select * from vouchers') {
      return result<T>(activeStore.vouchers.map((v) => ({ ...v })));
    }
    if (low.startsWith('insert into vouchers (')) {
      const [id, draw_id, voucher_code, holder_name, ticket_count, created_at] = params;
      if (activeStore.vouchers.some((v) => v.draw_id === draw_id && v.voucher_code === voucher_code)) {
        if (low.includes('on conflict')) return result<T>([], 0);
        throw createPgError('23505', 'Duplicate voucher code');
      }
      activeStore.vouchers.push({
        id,
        draw_id,
        voucher_code,
        holder_name: holder_name ?? '',
        ticket_count: Number(ticket_count || 1),
        status: 'active',
        created_at,
        redeemed_at: null,
      });
      return result<T>([], 1);
    }
    if (low === "update vouchers set status = 'redeemed', redeemed_at = $1 where id = $2") {
      const row = activeStore.vouchers.find((v) => v.id === params[1]);
      if (row) {
        row.status = 'redeemed';
        row.redeemed_at = params[0];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === "update vouchers set status = 'void' where id = $1") {
      const row = activeStore.vouchers.find((v) => v.id === params[0]);
      if (row) row.status = 'void';
      return result<T>([], row ? 1 : 0);
    }

    // ==================== WINNERS ====================
    if (low.includes('as approvedwinnerscount') && low.includes('from winners where draw_id = $1')) {
      const rows = activeStore.winners.filter((w) => w.draw_id === params[0]);
      const approved = rows.filter((w) => w.approval_status === 'approved').length;
      const pending = rows.filter((w) => w.approval_status === 'pending_approval').length;
      return result<T>([{ approvedwinnerscount: String(approved), pendingwinnerscount: String(pending) }]);
    }
    if (low.includes('as winnersrecorded') && low.includes('from winners')) {
      const approved = activeStore.winners.filter((w) => w.approval_status === 'approved').length;
      const pending = activeStore.winners.filter((w) => w.approval_status === 'pending_approval').length;
      return result<T>([{ winnersrecorded: String(approved), pendingapprovals: String(pending) }]);
    }
    if (low.includes('as finalizedwinners') && low.includes('from winners')) {
      const approved = activeStore.winners.filter((w) => w.approval_status === 'approved').length;
      const pending = activeStore.winners.filter((w) => w.approval_status === 'pending_approval').length;
      return result<T>([{ finalizedwinners: String(approved), pendingwinners: String(pending) }]);
    }
    if (low.includes("from winners w join draws d on d.id = w.draw_id where w.approval_status = 'approved'")) {
      const limitMatch = low.match(/limit (\d+)/);
      const limit = limitMatch ? Number(limitMatch[1]) : 50;
      const rows = activeStore.winners
        .filter((w) => w.approval_status === 'approved')
        .sort((a, b) => cmpDesc(a.approved_at, b.approved_at))
        .slice(0, limit)
        .flatMap((w) => {
          const d = activeStore.draws.find((x) => x.id === w.draw_id);
          if (!d) return [];
          return [
            {
              ...w,
              draw_title: d.title,
              campaign_code: d.campaign_code,
              start_date: d.start_date,
              close_date: d.close_date,
            },
          ];
        });
      return result<T>(rows);
    }
    if (low === 'select w.*, d.title as draw_title, d.campaign_code from winners w join draws d on d.id = w.draw_id order by w.selected_at desc') {
      const rows = [...activeStore.winners]
        .sort((a, b) => cmpDesc(a.selected_at, b.selected_at))
        .flatMap((w) => {
          const d = activeStore.draws.find((x) => x.id === w.draw_id);
          if (!d) return [];
          return [{ ...w, draw_title: d.title, campaign_code: d.campaign_code }];
        });
      return result<T>(rows);
    }
    if (low === 'select w.*, d.title as draw_title, d.campaign_code from winners w join draws d on d.id = w.draw_id where w.id = $1') {
      const w = activeStore.winners.find((x) => x.id === params[0]);
      if (!w) return result<T>([]);
      const d = activeStore.draws.find((x) => x.id === w.draw_id);
      if (!d) return result<T>([]);
      return result<T>([{ ...w, draw_title: d.title, campaign_code: d.campaign_code }]);
    }
    if (low === 'select * from winners where draw_id = $1 order by selected_at desc') {
      const rows = activeStore.winners
        .filter((w) => w.draw_id === params[0])
        .sort((a, b) => cmpDesc(a.selected_at, b.selected_at))
        .map((w) => ({ ...w }));
      return result<T>(rows);
    }
    if (/^select .+ from winners where draw_id = \$1 and approval_status = 'approved' order by approved_at desc( limit \d+)?$/.test(low)) {
      const limitMatch = low.match(/limit (\d+)$/);
      const limit = limitMatch ? Number(limitMatch[1]) : null;
      const rows = activeStore.winners
        .filter((w) => w.draw_id === params[0] && w.approval_status === 'approved')
        .sort((a, b) => cmpDesc(a.approved_at, b.approved_at))
        .map((w) => ({ ...w }));
      return result<T>(limit !== null ? rows.slice(0, limit) : rows);
    }
    if (low === 'select * from winners where id = $1 for update') {
      const rows = activeStore.winners.filter((w) => w.id === params[0]).map((w) => ({ ...w }));
      return result<T>(rows);
    }
    if (low === "select count(*)::text as cnt from winners where draw_id = $1 and prize_id = $2 and approval_status != 'rejected'") {
      const cnt = activeStore.winners.filter(
        (w) => w.draw_id === params[0] && w.prize_id === params[1] && w.approval_status !== 'rejected'
      ).length;
      return result<T>([{ cnt: String(cnt) }]);
    }
    if (low === "select count(*)::text as cnt from winners where draw_id = $1 and approval_status = 'pending_approval'") {
      const cnt = activeStore.winners.filter(
        (w) => w.draw_id === params[0] && w.approval_status === 'pending_approval'
      ).length;
      return result<T>([{ cnt: String(cnt) }]);
    }
    if (low === "select entrant_id from winners where draw_id = $1 and approval_status != 'rejected'") {
      const rows = activeStore.winners
        .filter((w) => w.draw_id === params[0] && w.approval_status !== 'rejected')
        .map((w) => ({ entrant_id: w.entrant_id }));
      return result<T>(rows);
    }
    if (low === "select distinct entrant_id from winners where approval_status = 'approved' and entrant_id = any($1::text[])") {
      const ids = new Set(Array.isArray(params[0]) ? params[0].map(String) : []);
      const seen = new Set<string>();
      for (const w of activeStore.winners) {
        if (w.approval_status === 'approved' && ids.has(String(w.entrant_id))) {
          seen.add(String(w.entrant_id));
        }
      }
      return result<T>(Array.from(seen).map((entrant_id) => ({ entrant_id })));
    }
    if (low === 'select * from winners') {
      return result<T>(activeStore.winners.map((w) => ({ ...w })));
    }
    if (low.startsWith('insert into winners (id, draw_id, prize_id')) {
      const [
        id,
        draw_id,
        prize_id,
        entrant_id,
        entrant_name,
        entrant_ref,
        prize_title,
        prize_value,
        eligible_pool_count,
        total_tickets_weight,
        random_index,
        pool_sha256,
        audit_receipt_hash,
        selected_by_user_id,
        selected_by_email,
        selected_at,
      ] = params;
      activeStore.winners.push({
        id,
        draw_id,
        prize_id,
        entrant_id,
        entrant_name,
        entrant_ref,
        prize_title,
        prize_value,
        eligible_pool_count,
        total_tickets_weight,
        random_index,
        pool_sha256,
        audit_receipt_hash,
        approval_status: 'pending_approval',
        selected_by_user_id,
        selected_by_email,
        selected_at,
        approved_by_user_id: null,
        approved_by_email: null,
        approved_at: null,
        rejection_reason: null,
      });
      return result<T>([], 1);
    }
    if (low === "update winners set approval_status = 'approved', approved_by_user_id = $1, approved_by_email = $2, approved_at = $3 where id = $4") {
      const row = activeStore.winners.find((w) => w.id === params[3]);
      if (row) {
        row.approval_status = 'approved';
        row.approved_by_user_id = params[0];
        row.approved_by_email = params[1];
        row.approved_at = params[2];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === "update winners set approval_status = 'rejected', rejection_reason = $1 where id = $2") {
      const row = activeStore.winners.find((w) => w.id === params[1]);
      if (row) {
        row.approval_status = 'rejected';
        row.rejection_reason = params[0];
      }
      return result<T>([], row ? 1 : 0);
    }

    // ==================== SCHEDULE NOTIFICATIONS ====================
    if (low === 'select id, status from schedule_notifications where source_draw_id = $1') {
      const rows = activeStore.schedule_notifications
        .filter((n) => n.source_draw_id === params[0])
        .map((n) => ({ id: n.id, status: n.status }));
      return result<T>(rows);
    }
    if (low === 'select * from schedule_notifications') {
      return result<T>(activeStore.schedule_notifications.map((n) => ({ ...n })));
    }
    if (low.startsWith('insert into schedule_notifications (id, source_draw_id, status, updated_at)')) {
      const [id, source_draw_id, status, updated_at] = params;
      if (activeStore.schedule_notifications.some((n) => n.source_draw_id === source_draw_id)) {
        return result<T>([], 0);
      }
      activeStore.schedule_notifications.push({ id, source_draw_id, status, updated_at });
      return result<T>([], 1);
    }
    if (low === "update schedule_notifications set status = 'dismissed', updated_at = $1 where id = $2") {
      const row = activeStore.schedule_notifications.find((n) => n.id === params[1]);
      if (row) {
        row.status = 'dismissed';
        row.updated_at = params[0];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === "update schedule_notifications set status = 'previewed', updated_at = $1 where source_draw_id = $2 and status = 'due'") {
      let count = 0;
      for (const n of activeStore.schedule_notifications) {
        if (n.source_draw_id === params[1] && n.status === 'due') {
          n.status = 'previewed';
          n.updated_at = params[0];
          count += 1;
        }
      }
      return result<T>([], count);
    }
    if (low === "update schedule_notifications set status = 'scheduled', updated_at = $1 where source_draw_id = $2") {
      let count = 0;
      for (const n of activeStore.schedule_notifications) {
        if (n.source_draw_id === params[1]) {
          n.status = 'scheduled';
          n.updated_at = params[0];
          count += 1;
        }
      }
      return result<T>([], count);
    }
    if (low === "update schedule_notifications set status = 'scheduled', updated_at = $1 where id = $2") {
      const row = activeStore.schedule_notifications.find((n) => n.id === params[1]);
      if (row) {
        row.status = 'scheduled';
        row.updated_at = params[0];
      }
      return result<T>([], row ? 1 : 0);
    }
    if (low === "update schedule_notifications set status = 'due', updated_at = $1 where id = $2") {
      const row = activeStore.schedule_notifications.find((n) => n.id === params[1]);
      if (row) {
        row.status = 'due';
        row.updated_at = params[0];
      }
      return result<T>([], row ? 1 : 0);
    }

    // ==================== AUDIT LOGS ====================
    if (low === 'select * from audit_logs where action = $1 order by created_at desc limit $2') {
      const rows = activeStore.audit_logs
        .filter((l) => l.action === params[0])
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .slice(0, Number(params[1] || 150))
        .map((l) => ({ ...l }));
      return result<T>(rows);
    }
    if (low === 'select * from audit_logs order by created_at desc limit $1') {
      const rows = [...activeStore.audit_logs]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .slice(0, Number(params[0] || 150))
        .map((l) => ({ ...l }));
      return result<T>(rows);
    }
    if (low === 'select * from audit_logs order by created_at desc') {
      const rows = [...activeStore.audit_logs]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((l) => ({ ...l }));
      return result<T>(rows);
    }
    if (low === 'select * from audit_logs') {
      return result<T>(activeStore.audit_logs.map((l) => ({ ...l })));
    }
    if (low.startsWith('insert into audit_logs')) {
      const [id, actor_user_id, actor_email, actor_role, action, summary, created_at] = params;
      activeStore.audit_logs.push({ id, actor_user_id, actor_email, actor_role, action, summary, created_at });
      return result<T>([], 1);
    }

    // ==================== SETTINGS ====================
    if (low === 'select key, value from settings' || low === 'select * from settings') {
      return result<T>(activeStore.settings.map((s) => ({ ...s })));
    }
    if (low.startsWith("insert into settings (key, value) values ('requiredualapproval'")) {
      const val = params.length > 0 ? String(params[0]) : low.includes("'true'") ? 'true' : 'false';
      const existing = activeStore.settings.find((s) => s.key === 'requireDualApproval');
      if (!existing) {
        activeStore.settings.push({ key: 'requireDualApproval', value: val });
      } else if (low.includes('do update')) {
        existing.value = val;
      }
      return result<T>([], 1);
    }
    if (low.startsWith("insert into settings (key, value) values ('cyclereminderdays'")) {
      const val = params.length > 0 ? String(params[0]) : '14';
      const existing = activeStore.settings.find((s) => s.key === 'cycleReminderDays');
      if (!existing) {
        activeStore.settings.push({ key: 'cycleReminderDays', value: val });
      } else if (low.includes('do update')) {
        existing.value = val;
      }
      return result<T>([], 1);
    }

    // ==================== BACKUPS ====================
    if (low === 'select id, filename, backup_type, size_bytes, sha256, created_at from backups order by created_at desc limit 1') {
      const rows = [...activeStore.backups]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .slice(0, 1)
        .map((b) => ({ ...b }));
      return result<T>(rows);
    }
    if (low === 'select * from backups order by created_at desc') {
      const rows = [...activeStore.backups]
        .sort((a, b) => cmpDesc(a.created_at, b.created_at))
        .map((b) => ({ ...b }));
      return result<T>(rows);
    }
    if (low === 'select * from backups where id = $1') {
      const rows = activeStore.backups.filter((b) => b.id === params[0]).map((b) => ({ ...b }));
      return result<T>(rows);
    }
    if (low.startsWith('insert into backups')) {
      const [id, filename, backup_type, size_bytes, sha256, created_at] = params;
      activeStore.backups.push({ id, filename, backup_type, size_bytes, sha256, created_at });
      return result<T>([], 1);
    }

    // ==================== GENERIC RESTORE DELETE / INSERT ====================
    const delMatch = low.match(/^delete from ([a-z_]+)$/);
    if (delMatch) {
      const tbl = delMatch[1] as TableName;
      if (tbl in activeStore) {
        const count = activeStore[tbl].length;
        activeStore[tbl] = [];
        return result<T>([], count);
      }
    }

    const ins = parseInsertColumns(sql);
    if (ins && ins.table in activeStore) {
      const row: Row = {};
      ins.cols.forEach((col, idx) => {
        const val = params[idx];
        row[col] = col === 'draw_weekdays' ? normalizeJsonWeekdays(val) : val;
      });
      activeStore[ins.table].push(row);
      return result<T>([], 1);
    }

    console.warn('[Mock PG] Unhandled SQL query:', sql);
    return result<T>([]);
  }

  const mockPool = {
    totalCount: 1,
    idleCount: 1,
    waitingCount: 0,
    on() {
      return mockPool;
    },
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params: unknown[] = []
    ): Promise<QueryResult<T>> {
      return executeSql<T>(store, text, params);
    },
    async connect(): Promise<PoolClient> {
      let txStore: Store | null = null;
      const client = {
        async query<T extends QueryResultRow = QueryResultRow>(
          text: string,
          params: unknown[] = []
        ): Promise<QueryResult<T>> {
          const low = text.replace(/\s+/g, ' ').trim().toLowerCase();
          if (low === 'begin') {
            txStore = cloneStore(store);
            return result<T>([], 0);
          }
          if (low === 'commit') {
            if (txStore) {
              store = txStore;
              txStore = null;
            }
            return result<T>([], 0);
          }
          if (low === 'rollback') {
            txStore = null;
            return result<T>([], 0);
          }
          return executeSql<T>(txStore ?? store, text, params);
        },
        release() {
          txStore = null;
        },
      };
      return client as unknown as PoolClient;
    },
    async end() {
      // no-op
    },
  };

  return mockPool as unknown as Pool;
}
