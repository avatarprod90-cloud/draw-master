-- 002_indexes_and_uniqueness.sql
-- Adds performance indexes, case-insensitive uniqueness protection, and default settings.

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users (role, is_active);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_email_lower ON customers (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_customers_created_at ON customers (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_draws_status_draw_date ON draws (status, draw_date);
CREATE INDEX IF NOT EXISTS idx_draws_parent_draw_id ON draws (parent_draw_id) WHERE parent_draw_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_draws_created_at ON draws (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_prizes_draw_rank ON prizes (draw_id, rank_order);

CREATE INDEX IF NOT EXISTS idx_entrants_draw_created ON entrants (draw_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_entrants_draw_eligible ON entrants (draw_id, eligible);
CREATE INDEX IF NOT EXISTS idx_entrants_customer_id ON entrants (customer_id) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_entrants_draw_customer ON entrants (draw_id, customer_id) WHERE customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_import_batches_draw_created ON import_batches (draw_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vouchers_draw_created ON vouchers (draw_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vouchers_draw_status ON vouchers (draw_id, status);

CREATE INDEX IF NOT EXISTS idx_winners_draw_selected ON winners (draw_id, selected_at DESC);
CREATE INDEX IF NOT EXISTS idx_winners_approval_approved ON winners (approval_status, approved_at DESC);
CREATE INDEX IF NOT EXISTS idx_winners_entrant_approval ON winners (entrant_id, approval_status);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created ON audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_backups_created_at ON backups (created_at DESC);

INSERT INTO settings (key, value) VALUES ('requireDualApproval', 'false') ON CONFLICT (key) DO NOTHING;
INSERT INTO settings (key, value) VALUES ('cycleReminderDays', '14') ON CONFLICT (key) DO NOTHING;
