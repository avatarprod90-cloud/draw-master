-- 001_initial_schema.sql
-- Preserves all existing DRAWMASTER tables, columns, check constraints, and foreign key relationships.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer', 'customer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  customer_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  id_number TEXT NOT NULL DEFAULT '',
  date_of_birth TEXT NOT NULL DEFAULT '',
  kyc_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  terms_accepted_at TIMESTAMPTZ,
  privacy_accepted_at TIMESTAMPTZ,
  marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS draws (
  id TEXT PRIMARY KEY,
  panta_number INTEGER NOT NULL UNIQUE,
  campaign_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  draw_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'upcoming', 'active', 'paused', 'completed', 'archived')),
  description TEXT NOT NULL,
  rules TEXT NOT NULL,
  poster_url TEXT,
  start_date TIMESTAMPTZ NOT NULL,
  close_date TIMESTAMPTZ NOT NULL,
  draw_date TIMESTAMPTZ NOT NULL,
  draw_schedule_mode TEXT NOT NULL DEFAULT 'selected_day' CHECK (draw_schedule_mode IN ('selected_day', 'every_day')),
  draw_weekdays JSONB NOT NULL DEFAULT '[1,2,3,4,5,6,7]'::jsonb,
  cycle_months INTEGER NOT NULL DEFAULT 4 CHECK (cycle_months >= 1 AND cycle_months <= 24),
  cycle_index INTEGER NOT NULL DEFAULT 1 CHECK (cycle_index >= 1),
  auto_schedule_next BOOLEAN NOT NULL DEFAULT TRUE,
  parent_draw_id TEXT REFERENCES draws(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prizes (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  rank_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  value_display TEXT NOT NULL,
  numeric_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'ZAR',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS entrants (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  external_ref TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  ticket_count INTEGER NOT NULL DEFAULT 1 CHECK (ticket_count >= 1),
  eligible BOOLEAN NOT NULL DEFAULT TRUE,
  ineligibility_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_entrants_draw_external_ref UNIQUE (draw_id, external_ref)
);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  file_type TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  imported_rows INTEGER NOT NULL,
  skipped_rows INTEGER NOT NULL,
  imported_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vouchers (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  voucher_code TEXT NOT NULL,
  holder_name TEXT NOT NULL DEFAULT '',
  ticket_count INTEGER NOT NULL DEFAULT 1 CHECK (ticket_count >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  redeemed_at TIMESTAMPTZ,
  CONSTRAINT uq_vouchers_draw_code UNIQUE (draw_id, voucher_code)
);

CREATE TABLE IF NOT EXISTS winners (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id) ON DELETE CASCADE,
  prize_id TEXT NOT NULL,
  entrant_id TEXT NOT NULL,
  entrant_name TEXT NOT NULL,
  entrant_ref TEXT NOT NULL,
  prize_title TEXT NOT NULL,
  prize_value TEXT NOT NULL,
  eligible_pool_count INTEGER NOT NULL,
  total_tickets_weight INTEGER NOT NULL,
  random_index INTEGER NOT NULL,
  pool_sha256 TEXT NOT NULL,
  audit_receipt_hash TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (approval_status IN ('pending_approval', 'approved', 'rejected')),
  selected_by_user_id TEXT NOT NULL,
  selected_by_email TEXT NOT NULL,
  selected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_by_user_id TEXT,
  approved_by_email TEXT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT
);

CREATE TABLE IF NOT EXISTS schedule_notifications (
  id TEXT PRIMARY KEY,
  source_draw_id TEXT NOT NULL UNIQUE REFERENCES draws(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'due', 'previewed', 'scheduled', 'dismissed')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL UNIQUE,
  backup_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
