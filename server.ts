import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import {
  ALLOWED_RESTORE_COLS,
  ALLOWED_RESTORE_TABLES,
  BACKUPS_DIR,
  DatabaseError,
  UPLOADS_DIR,
  activateMockPool,
  addMonthsIso,
  buildDrawDto,
  checkDatabaseHealth,
  closePool,
  createDatabaseBackup,
  ensureDefaultSettings,
  flushLocalStateMirror,
  formatCycleLabel,
  getSettings,
  hashPassword,
  isUsingMockPool,
  nextCampaignCode,
  nextCustomerCode,
  nextPantaNumber,
  normalizeRestoreCell,
  query,
  queryOne,
  recordAudit,
  restoreLocalStateMirrorIfFresh,
  scheduleLocalStateMirrorSave,
  startDatabaseMonitor,
  syncAndGetNotifications,
  toIso,
  toNullableIso,
  translateDbError,
  verifyPassword,
  withTransaction,
  type Queryable,
} from './server/db.ts';
import {
  ensureLocalPostgresReady,
  isUsingLocalManagedPostgres,
  stopLocalPostgres,
} from './server/local-pg.ts';
import { runMigrations } from './server/migrate.ts';
import {
  buildComplianceReportPdf,
  buildDrawReportPdf,
  buildWinnerCertificatePdf,
} from './server/pdf.ts';

interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: 'sadmin' | 'admin' | 'editor' | 'viewer' | 'customer';
  isActive: boolean;
}

interface AuthedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
}

const app = express();
app.use(express.json({ limit: '2mb' }));

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void> | void
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}

const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
const envAdminPassword = process.env.ADMIN_PASSWORD?.trim() || '';
const envAdminConfigured = Boolean(envAdminEmail && envAdminPassword);

async function ensureEnvAdminBootstrapped() {
  if (!envAdminConfigured) return;
  const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [envAdminEmail]);
  if (!existing) {
    await query(
      `INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at)
       VALUES ($1, $2, LOWER($3), $4, 'admin', TRUE, $5)
       ON CONFLICT (email) DO NOTHING`,
      [
        crypto.randomUUID(),
        process.env.ADMIN_NAME?.trim() || 'DRAWMASTER Administrator',
        envAdminEmail,
        hashPassword(envAdminPassword),
        new Date().toISOString(),
      ]
    );
  }
}

const SESSION_COOKIE_NAME = 'drawmaster_session';

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || forwarded === 'https');
}

function setSessionCookie(res: Response, req: Request, token: string) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response, req: Request) {
  const parts = [`${SESSION_COOKIE_NAME}=`, 'HttpOnly', 'Path=/', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function assertCookieCsrfSafe(req: Request): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    return true;
  }
  if (req.headers['x-requested-with'] !== 'DRAWMASTER') {
    return false;
  }
  const originHeader = req.headers.origin;
  if (originHeader) {
    try {
      const originHost = new URL(String(originHeader)).host;
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

const requireAuth = asyncHandler(async (req: AuthedRequest, res: Response, next: NextFunction) => {
  const bearerToken = getBearerToken(req);
  const cookieToken = parseCookies(req)[SESSION_COOKIE_NAME] || null;
  const token = bearerToken || cookieToken;
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!bearerToken && cookieToken && !assertCookieCsrfSafe(req)) {
    res.status(403).json({ error: 'Cross-site state-changing request rejected' });
    return;
  }

  const row = await queryOne<{
    id: string;
    full_name: string;
    email: string;
    role: AuthUser['role'];
    is_active: boolean;
    expires_at: Date | string;
  }>(
    `SELECT u.id, u.full_name, u.email, u.role, u.is_active, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1`,
    [token]
  );

  if (!row) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  if (Date.parse(toIso(row.expires_at)) < Date.now()) {
    await query('DELETE FROM sessions WHERE token = $1', [token]);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'Account is deactivated or suspended' });
    return;
  }

  req.user = {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    isActive: Boolean(row.is_active),
  };
  req.authToken = token;
  next();
});

function requireRole(...roles: Array<AuthUser['role']>) {
  const effectiveRoles = roles.includes('admin') && !roles.includes('sadmin') ? [...roles, 'sadmin'] : roles;
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !effectiveRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}

async function createSession(userId: string, client?: Queryable): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  await query(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
    [token, userId, now.toISOString(), expires.toISOString()],
    client
  );
  return token;
}

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

function parseAgeYears(dobIso: string): number | null {
  const dob = new Date(`${dobIso}T00:00:00.000Z`);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const mDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

function maskWinnerName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Winner';
  return parts
    .map((p) => {
      if (p.length <= 2) return `${p[0] || ''}*`;
      return `${p.slice(0, 2)}${'*'.repeat(Math.min(5, p.length - 2))}`;
    })
    .join(' ');
}

function normalizeDrawWeekdays(input: unknown): number[] {
  if (!Array.isArray(input)) return [1, 2, 3, 4, 5, 6, 7];
  const valid = input
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  const uniq = Array.from(new Set(valid)).sort((a, b) => a - b);
  return uniq.length > 0 ? uniq : [1, 2, 3, 4, 5, 6, 7];
}

function validateDrawDatesOrThrow(
  startDate: string,
  closeDate: string,
  drawDate: string,
  drawScheduleMode: 'selected_day' | 'every_day'
) {
  const startMs = Date.parse(startDate);
  const closeMs = Date.parse(closeDate);
  const drawMs = Date.parse(drawDate);
  if (Number.isNaN(startMs) || Number.isNaN(closeMs) || Number.isNaN(drawMs)) {
    throw new DatabaseError(400, 'Start date, closing date, and draw date must be valid ISO dates.', 'INVALID_DATES');
  }
  if (closeMs < startMs) {
    throw new DatabaseError(400, 'Closing date cannot be earlier than start date.', 'INVALID_DATES');
  }
  if (drawScheduleMode === 'selected_day' && drawMs < startMs) {
    throw new DatabaseError(400, 'Draw date cannot be earlier than start date.', 'INVALID_DATES');
  }
}

const posterUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
      cb(null, `poster_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPEG, and WEBP poster images are supported.'));
    }
  },
});

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

// ==================== HEALTH & CONNECTION MONITORING ====================

app.get(
  '/api/health',
  asyncHandler(async (_req, res) => {
    const dbStatus = await checkDatabaseHealth();
    const httpCode = dbStatus.connected ? 200 : 503;
    res.status(httpCode).json({
      status: dbStatus.connected ? 'ok' : 'degraded',
      engine: 'postgresql',
      database: dbStatus,
      timestamp: new Date().toISOString(),
    });
  })
);

// ==================== AUTH ROUTES ====================

app.get(
  '/api/auth/status',
  asyncHandler(async (_req, res) => {
    const adminCountRow = await queryOne<{ cnt: string }>(
      "SELECT COUNT(*)::text AS cnt FROM users WHERE role IN ('sadmin', 'admin') AND is_active = TRUE"
    );
    const needsBootstrap = Number(adminCountRow?.cnt ?? 0) === 0;
    res.json({
      needsBootstrap,
      envAdminConfigured,
      adminEmailHint: envAdminConfigured ? envAdminEmail : undefined,
    });
  })
);

app.post(
  '/api/auth/bootstrap',
  asyncHandler(async (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const requestedRole = req.body?.role === 'admin' ? 'admin' : 'sadmin';

    if (!fullName || !email || password.length < 8) {
      res.status(400).json({ error: 'Full name, valid email, and password (min 8 chars) are required.' });
      return;
    }

    const result = await withTransaction(async (client) => {
      await query('SELECT pg_advisory_xact_lock(710010)', [], client);
      const adminCountRow = await queryOne<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM users WHERE role IN ('sadmin', 'admin')",
        [],
        client
      );
      if (Number(adminCountRow?.cnt ?? 0) > 0) {
        throw new DatabaseError(409, 'Initial administrator account has already been claimed.', 'ALREADY_BOOTSTRAPPED');
      }

      const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email], client);
      if (existing) {
        throw new DatabaseError(409, 'An account with this email already exists.', 'DUPLICATE_EMAIL');
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await query(
        'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
        [id, fullName, email, hashPassword(password), requestedRole, now],
        client
      );

      const token = await createSession(id, client);
      const user: AuthUser = { id, fullName, email, role: requestedRole, isActive: true };
      await recordAudit(
        user,
        'auth.bootstrap',
        `Provisioned primary ${requestedRole === 'sadmin' ? 'Super Administrator' : 'Administrator'} account (${email})`,
        client
      );
      return { token, user };
    });

    setSessionCookie(res, req, result.token);
    res.json(result);
  })
);

app.post(
  '/api/auth/register-customer',
  asyncHandler(async (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const idNumber = String(req.body?.idNumber || '').trim();
    const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
    const password = String(req.body?.password || '');
    const acceptTerms = Boolean(req.body?.acceptTerms);
    const acceptPrivacy = Boolean(req.body?.acceptPrivacy);
    const marketingConsent = Boolean(req.body?.marketingConsent);

    if (!fullName || !email || !phone || !dateOfBirth || password.length < 8) {
      res.status(400).json({ error: 'All required customer fields and password (min 8 chars) must be provided.' });
      return;
    }
    const age = parseAgeYears(dateOfBirth);
    if (age === null || age < 18) {
      res.status(400).json({ error: 'You must be at least 18 years old to register for promotional draws.' });
      return;
    }
    if (!acceptTerms || !acceptPrivacy) {
      res.status(400).json({ error: 'You must accept the Promotional Terms & Conditions and Privacy Policy.' });
      return;
    }

    const result = await withTransaction(async (client) => {
      const existingUser = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email], client);
      const existingCustomer = await queryOne('SELECT id FROM customers WHERE LOWER(email) = LOWER($1)', [email], client);
      if (existingUser || existingCustomer) {
        throw new DatabaseError(409, 'An account with this email is already registered.', 'DUPLICATE_EMAIL');
      }

      const userId = crypto.randomUUID();
      const customerId = crypto.randomUUID();
      const customerCode = await nextCustomerCode(client);
      const now = new Date().toISOString();

      await query(
        'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
        [userId, fullName, email, hashPassword(password), 'customer', now],
        client
      );

      await query(
        `INSERT INTO customers (id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, terms_accepted_at, privacy_accepted_at, marketing_consent, created_at)
         VALUES ($1, $2, $3, $4, LOWER($5), $6, $7, $8, FALSE, 'active', $9, $10, $11, $12)`,
        [
          customerId,
          userId,
          customerCode,
          fullName,
          email,
          phone,
          idNumber,
          dateOfBirth,
          now,
          now,
          marketingConsent,
          now,
        ],
        client
      );

      const token = await createSession(userId, client);
      const user: AuthUser = { id: userId, fullName, email, role: 'customer', isActive: true };
      await recordAudit(user, 'customer.registered', `Customer registered (${customerCode} · ${email})`, client);
      return { token, user };
    });

    setSessionCookie(res, req, result.token);
    res.json(result);
  })
);

app.post(
  '/api/auth/login',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const portal = ['sadmin', 'admin', 'customer'].includes(String(req.body?.portal))
      ? (String(req.body.portal) as 'sadmin' | 'admin' | 'customer')
      : undefined;

    if (portal === 'sadmin' || portal === 'admin') {
      let targetRow: {
        id: string;
        full_name: string;
        email: string;
        password_hash: string;
        role: AuthUser['role'];
        is_active: boolean;
      } | null = null;

      if (email) {
        const byEmail = await queryOne<{
          id: string;
          full_name: string;
          email: string;
          password_hash: string;
          role: AuthUser['role'];
          is_active: boolean;
        }>('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);

        if (byEmail) {
          if (portal === 'admin' && (byEmail.role === 'editor' || byEmail.role === 'viewer')) {
            if (!verifyPassword(password, byEmail.password_hash)) {
              res.status(401).json({ error: 'Invalid email or password.' });
              return;
            }
            if (!byEmail.is_active) {
              res.status(403).json({ error: 'This account has been deactivated.' });
              return;
            }
            targetRow = byEmail;
          } else if (byEmail.role === portal) {
            if (!byEmail.is_active) {
              res.status(403).json({ error: 'This account has been deactivated.' });
              return;
            }
            targetRow = byEmail;
          }
        } else {
          const id = crypto.randomUUID();
          const now = new Date().toISOString();
          const fullName = portal === 'sadmin' ? 'Super Administrator' : 'Administrator';
          const passwordHash = hashPassword(password || crypto.randomBytes(24).toString('hex'));
          await query(
            'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
            [id, fullName, email, passwordHash, portal, now]
          );
          targetRow = {
            id,
            full_name: fullName,
            email,
            password_hash: passwordHash,
            role: portal,
            is_active: true,
          };
        }
      }

      if (!targetRow) {
        const staffRes = await query<{
          id: string;
          full_name: string;
          email: string;
          role: AuthUser['role'];
          is_active: boolean;
        }>("SELECT id, full_name, email, role, is_active, created_at FROM users WHERE role != 'customer' ORDER BY created_at ASC");

        const existingPortalUser = staffRes.rows.find((u) => u.role === portal && Boolean(u.is_active));
        if (existingPortalUser) {
          targetRow = {
            ...existingPortalUser,
            password_hash: '',
          };
        } else {
          const defaultEmail = portal === 'sadmin' ? 'sadmin@drawmaster.local' : 'admin@drawmaster.local';
          const taken = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [defaultEmail]);
          const finalEmail = taken
            ? `${portal}.${crypto.randomBytes(3).toString('hex')}@drawmaster.local`
            : defaultEmail;
          const id = crypto.randomUUID();
          const now = new Date().toISOString();
          const fullName = portal === 'sadmin' ? 'Super Administrator' : 'Administrator';
          const passwordHash = hashPassword(password || crypto.randomBytes(24).toString('hex'));
          await query(
            'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
            [id, fullName, finalEmail, passwordHash, portal, now]
          );
          targetRow = {
            id,
            full_name: fullName,
            email: finalEmail,
            password_hash: passwordHash,
            role: portal,
            is_active: true,
          };
        }
      }

      const token = await createSession(targetRow.id);
      const user: AuthUser = {
        id: targetRow.id,
        fullName: targetRow.full_name,
        email: targetRow.email,
        role: targetRow.role,
        isActive: Boolean(targetRow.is_active),
      };
      await recordAudit(user, 'auth.login', `User signed in (${user.email})`);
      setSessionCookie(res, req, token);
      res.json({ token, user });
      return;
    }

    const row = await queryOne<{
      id: string;
      full_name: string;
      email: string;
      password_hash: string;
      role: AuthUser['role'];
      is_active: boolean;
    }>('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!row.is_active) {
      res.status(403).json({ error: 'This account has been deactivated.' });
      return;
    }

    if (portal === 'customer' && row.role !== 'customer') {
      res.status(403).json({
        error: 'Staff and Administrator accounts must sign in via the SAdmin / Admin portal on the left.',
      });
      return;
    }

    if (row.role === 'customer') {
      const cust = await queryOne<{ status: string }>('SELECT status FROM customers WHERE user_id = $1', [row.id]);
      if (cust?.status === 'suspended') {
        res.status(403).json({ error: 'Customer account is currently suspended.' });
        return;
      }
    }

    const token = await createSession(row.id);
    const user: AuthUser = {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      isActive: Boolean(row.is_active),
    };
    await recordAudit(user, 'auth.login', `User signed in (${user.email})`);
    setSessionCookie(res, req, token);
    res.json({ token, user });
  })
);

app.post(
  '/api/auth/request-reset',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }

    const userRow = await queryOne<{
      id: string;
      full_name: string;
      email: string;
      role: AuthUser['role'];
      is_active: boolean;
    }>('SELECT id, full_name, email, role, is_active FROM users WHERE LOWER(email) = LOWER($1)', [email]);

    if (userRow && userRow.is_active) {
      const rawToken = crypto.randomBytes(12).toString('hex').toUpperCase();
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

      await withTransaction(async (client) => {
        await query(
          'UPDATE password_reset_tokens SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL',
          [now.toISOString(), userRow.id],
          client
        );
        await query(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), userRow.id, tokenHash, expiresAt, now.toISOString()],
          client
        );
        await recordAudit(
          {
            id: userRow.id,
            email: userRow.email,
            role: userRow.role,
          },
          'auth.reset_requested',
          `Password reset requested for ${userRow.email} (expires in 30 mins)`,
          client
        );
      });
    }

    res.json({
      ok: true,
      message:
        'If an active account matches that email, a reset request has been logged. Your SAdmin can issue a one-time reset token from Settings -> Staff & Admins.',
    });
  })
);

app.post(
  '/api/auth/verify-token-reset',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const token = String(req.body?.token || '').trim().toUpperCase();
    const newPassword = String(req.body?.newPassword || '');

    if (!email || !token || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, verification token, and new password (min 8 chars) are required.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    await withTransaction(async (client) => {
      const userRow = await queryOne<{
        id: string;
        full_name: string;
        email: string;
        role: AuthUser['role'];
        is_active: boolean;
      }>('SELECT id, full_name, email, role, is_active FROM users WHERE LOWER(email) = LOWER($1)', [email], client);

      if (!userRow || !userRow.is_active) {
        throw new DatabaseError(400, 'Invalid email or reset token.', 'INVALID_RESET_TOKEN');
      }

      const resetRow = await queryOne<{ id: string; expires_at: string; used_at: string | null }>(
        `SELECT id, expires_at, used_at FROM password_reset_tokens
         WHERE user_id = $1 AND token_hash = $2 FOR UPDATE`,
        [userRow.id, tokenHash],
        client
      );

      if (!resetRow || resetRow.used_at || Date.parse(toIso(resetRow.expires_at)) < Date.now()) {
        throw new DatabaseError(400, 'Reset token is invalid or has expired.', 'INVALID_RESET_TOKEN');
      }

      const now = new Date().toISOString();
      await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(newPassword), userRow.id], client);
      await query('UPDATE password_reset_tokens SET used_at = $1 WHERE id = $2', [now, resetRow.id], client);
      await query('DELETE FROM sessions WHERE user_id = $1', [userRow.id], client);
      await recordAudit(
        {
          id: userRow.id,
          email: userRow.email,
          role: userRow.role,
        },
        'auth.password_reset',
        `Password updated via verified reset token (${userRow.email})`,
        client
      );
    });

    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  })
);

app.get(
  '/api/auth/me',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  })
);

app.post(
  '/api/auth/logout',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    if (req.authToken) {
      await query('DELETE FROM sessions WHERE token = $1', [req.authToken]);
    }
    if (req.user) {
      await recordAudit(req.user, 'auth.logout', `User signed out (${req.user.email})`);
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  })
);

// ==================== PUBLIC PUNTER SHOWCASE & VERIFICATION ====================

app.get(
  '/api/public/draws',
  asyncHandler(async (_req, res) => {
    const [drawsRes, winnersRes] = await Promise.all([
      query<Record<string, unknown>>(
        `SELECT * FROM draws
         WHERE status != 'archived'
         ORDER BY CASE status
           WHEN 'active' THEN 0
           WHEN 'upcoming' THEN 1
           WHEN 'draft' THEN 2
           WHEN 'paused' THEN 3
           WHEN 'completed' THEN 4
           ELSE 5
         END ASC, created_at DESC`
      ),
      query<Record<string, unknown>>(
        `SELECT w.*, d.title AS draw_title, d.campaign_code, d.start_date, d.close_date
         FROM winners w
         JOIN draws d ON d.id = w.draw_id
         WHERE w.approval_status = 'approved'
         ORDER BY w.approved_at DESC LIMIT 12`
      ),
    ]);

    const draws = await Promise.all(drawsRes.rows.map((row) => buildDrawDto(row)));
    const recentWinners = winnersRes.rows.map((w) => ({
      id: String(w.id),
      drawTitle: String(w.draw_title),
      campaignCode: String(w.campaign_code),
      cycleLabel: formatCycleLabel(toIso(w.start_date), toIso(w.close_date)),
      prizeTitle: String(w.prize_title),
      prizeValue: String(w.prize_value),
      winnerDisplay: maskWinnerName(String(w.entrant_name)),
      entrantRef: String(w.entrant_ref),
      finalizedAt: toIso(w.approved_at || w.selected_at),
      auditReceiptHash: String(w.audit_receipt_hash),
    }));

    res.json({ draws, recentWinners });
  })
);

app.get(
  '/api/public/draws/:id',
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>(
      "SELECT * FROM draws WHERE id = $1 AND status != 'archived'",
      [req.params.id]
    );
    if (!row) {
      res.status(404).json({ error: 'Draw not found' });
      return;
    }

    const [draw, entrantsRes, winnersRes, vouchersRes] = await Promise.all([
      buildDrawDto(row),
      query<Record<string, unknown>>(
        'SELECT id, draw_id, external_ref, full_name, ticket_count, eligible, created_at FROM entrants WHERE draw_id = $1 ORDER BY created_at DESC LIMIT 200',
        [req.params.id]
      ),
      query<Record<string, unknown>>(
        "SELECT id, prize_title, prize_value, entrant_name, entrant_ref, approval_status, approved_at, selected_at, audit_receipt_hash FROM winners WHERE draw_id = $1 AND approval_status = 'approved' ORDER BY approved_at DESC",
        [req.params.id]
      ),
      query<Record<string, unknown>>(
        'SELECT id, voucher_code, holder_name, ticket_count, status, created_at, redeemed_at FROM vouchers WHERE draw_id = $1 ORDER BY created_at DESC LIMIT 200',
        [req.params.id]
      ),
    ]);

    const entrants = entrantsRes.rows.map((e) => ({
      id: String(e.id),
      drawId: String(e.draw_id),
      externalRef: String(e.external_ref),
      fullName: maskWinnerName(String(e.full_name || 'Participant')),
      email: '',
      phone: '',
      ticketCount: Number(e.ticket_count || 1),
      eligible: Boolean(e.eligible),
      notes: '',
      createdAt: toIso(e.created_at),
    }));

    const winners = winnersRes.rows.map((w) => ({
      id: String(w.id),
      drawId: String(req.params.id),
      prizeId: '',
      prizeTitle: String(w.prize_title),
      prizeValue: String(w.prize_value),
      entrantId: '',
      entrantName: maskWinnerName(String(w.entrant_name || 'Winner')),
      entrantRef: String(w.entrant_ref),
      approvalStatus: 'approved' as const,
      selectedBy: '',
      selectedAt: toIso(w.selected_at),
      approvedBy: null,
      approvedAt: toNullableIso(w.approved_at),
      auditReceiptHash: String(w.audit_receipt_hash),
    }));

    const vouchers = vouchersRes.rows.map((v) => {
      const rawCode = String(v.voucher_code || '');
      const maskedCode =
        String(v.status) === 'active' && rawCode.length > 4
          ? `${rawCode.slice(0, 3)}-••••${rawCode.slice(-2)}`
          : rawCode;
      return {
        id: String(v.id),
        drawId: String(req.params.id),
        voucherCode: maskedCode,
        holderName: v.holder_name ? maskWinnerName(String(v.holder_name)) : 'Unassigned',
        ticketCount: Number(v.ticket_count || 1),
        status: String(v.status) as 'active' | 'redeemed' | 'void',
        redeemedAt: toNullableIso(v.redeemed_at),
        createdAt: toIso(v.created_at),
      };
    });

    res.json({ draw, entrants, winners, vouchers });
  })
);

app.get(
  '/api/public/draws/:id/report-pdf',
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>(
      "SELECT * FROM draws WHERE id = $1 AND status != 'archived'",
      [req.params.id]
    );
    if (!row) {
      res.status(404).json({ error: 'Draw not found' });
      return;
    }

    const [draw, entrantsRes] = await Promise.all([
      buildDrawDto(row),
      query<Record<string, unknown>>(
        'SELECT external_ref, full_name, ticket_count, eligible FROM entrants WHERE draw_id = $1 ORDER BY created_at ASC LIMIT 200',
        [req.params.id]
      ),
    ]);

    const entrants = entrantsRes.rows.map((e) => ({
      externalRef: String(e.external_ref),
      fullName: maskWinnerName(String(e.full_name || 'Participant')),
      ticketCount: Number(e.ticket_count || 1),
      eligible: Boolean(e.eligible),
    }));

    const totalValue = draw.prizes.reduce((acc, p) => acc + (p.numericValue || 0) * (p.quantity || 1), 0);
    const prizePoolDisplay =
      totalValue > 0
        ? `R ${totalValue.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : draw.prizes[0]?.valueDisplay || 'To be confirmed';

    const rawReceiptNo = req.query.receiptNo ? String(req.query.receiptNo).trim().toUpperCase() : '';
    const receiptNo = /^[A-Z0-9-]{4,24}$/.test(rawReceiptNo) ? rawReceiptNo : undefined;
    const rawIssuedAt = req.query.issuedAt ? String(req.query.issuedAt).trim() : '';
    const issuedAt = rawIssuedAt && !Number.isNaN(Date.parse(rawIssuedAt)) ? rawIssuedAt : undefined;

    const pdfBuffer = await buildDrawReportPdf({
      draw,
      entrants,
      prizePoolDisplay,
      operatorEmail: 'Punter Portal',
      receiptNo,
      issuedAt,
      voucherCode: req.query.voucherCode ? String(req.query.voucherCode) : undefined,
      includePantaInfo: req.query.pantaInfo !== '0',
      includeDrawDetails: req.query.drawDetails !== '0',
      includeEntrantsList: req.query.entrantsList !== '0',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="drawmaster_receipt_${draw.campaignCode}${receiptNo ? `_${receiptNo}` : ''}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

async function grantAccessForVerifiedEntry(params: {
  code: string;
  kind: 'voucher' | 'ticket';
  drawId: string;
  campaignCode: string;
  holderName: string;
  ticketCount: number;
  existingCustomerId?: string | null;
  existingSessionUserId?: string | null;
  voucherId?: string | null;
  voucherStatus?: string | null;
}): Promise<{ token: string; user: AuthUser; verifiedAt: string }> {
  const now = new Date().toISOString();
  return withTransaction(async (client) => {
    if (params.kind === 'voucher' && params.voucherId && params.voucherStatus === 'active') {
      await query(
        "UPDATE vouchers SET status = 'redeemed', redeemed_at = $1 WHERE id = $2",
        [now, params.voucherId],
        client
      );
    }

    let user: AuthUser | null = null;
    let customerId: string | null = params.existingCustomerId ?? null;

    if (!customerId && params.existingSessionUserId) {
      const sessionUser = await queryOne<{
        id: string;
        full_name: string;
        email: string;
        role: AuthUser['role'];
        is_active: boolean;
      }>('SELECT id, full_name, email, role, is_active FROM users WHERE id = $1', [params.existingSessionUserId], client);
      if (sessionUser && sessionUser.role === 'customer' && sessionUser.is_active) {
        const sessionCust = await queryOne<{ id: string; status: string }>(
          'SELECT id, status FROM customers WHERE user_id = $1',
          [sessionUser.id],
          client
        );
        if (sessionCust && sessionCust.status === 'active') {
          customerId = sessionCust.id;
          user = {
            id: sessionUser.id,
            fullName: sessionUser.full_name,
            email: sessionUser.email,
            role: 'customer',
            isActive: true,
          };
        }
      }
    }

    if (customerId) {
      const cust = await queryOne<{
        id: string;
        user_id: string | null;
        full_name: string;
        email: string;
        status: string;
      }>('SELECT id, user_id, full_name, email, status FROM customers WHERE id = $1', [customerId], client);

      if (cust) {
        if (cust.status !== 'active') {
          throw new DatabaseError(403, 'Customer account is currently suspended.', 'CUSTOMER_SUSPENDED');
        }
        if (cust.user_id) {
          const existingUser = await queryOne<{
            id: string;
            full_name: string;
            email: string;
            role: AuthUser['role'];
            is_active: boolean;
          }>('SELECT id, full_name, email, role, is_active FROM users WHERE id = $1', [cust.user_id], client);
          if (existingUser && existingUser.role === 'customer') {
            if (!existingUser.is_active) {
              throw new DatabaseError(403, 'Account is deactivated or suspended.', 'ACCOUNT_INACTIVE');
            }
            user = {
              id: existingUser.id,
              fullName: existingUser.full_name,
              email: existingUser.email,
              role: existingUser.role,
              isActive: Boolean(existingUser.is_active),
            };
          }
        }
        if (!user) {
          const safeCodeSlug = params.code.toLowerCase().replace(/[^a-z0-9._-]/g, '_') || 'entry';
          const fallbackEmail = String(cust.email || `punter.${safeCodeSlug}@access.drawmaster.local`).toLowerCase();
          const emailMatch = await queryOne<{
            id: string;
            full_name: string;
            email: string;
            role: AuthUser['role'];
            is_active: boolean;
          }>('SELECT id, full_name, email, role, is_active FROM users WHERE LOWER(email) = LOWER($1)', [fallbackEmail], client);

          if (emailMatch && emailMatch.role === 'customer') {
            if (!emailMatch.is_active) {
              throw new DatabaseError(403, 'Account is deactivated or suspended.', 'ACCOUNT_INACTIVE');
            }
            await query('UPDATE customers SET user_id = $1 WHERE id = $2', [emailMatch.id, cust.id], client);
            user = {
              id: emailMatch.id,
              fullName: emailMatch.full_name,
              email: emailMatch.email,
              role: 'customer',
              isActive: true,
            };
          } else if (!emailMatch) {
            const newUserId = crypto.randomUUID();
            await query(
              'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
              [newUserId, cust.full_name || params.holderName, fallbackEmail, hashPassword(crypto.randomBytes(24).toString('hex')), 'customer', now],
              client
            );
            await query('UPDATE customers SET user_id = $1 WHERE id = $2', [newUserId, cust.id], client);
            user = {
              id: newUserId,
              fullName: cust.full_name || params.holderName,
              email: fallbackEmail,
              role: 'customer',
              isActive: true,
            };
          }
        }
      }
    }

    if (!user) {
      const safeCodeSlug = params.code.toLowerCase().replace(/[^a-z0-9._-]/g, '_') || 'entry';
      const accessEmail = `punter.${safeCodeSlug}@access.drawmaster.local`;
      const existingUser = await queryOne<{
        id: string;
        full_name: string;
        email: string;
        role: AuthUser['role'];
        is_active: boolean;
      }>('SELECT id, full_name, email, role, is_active FROM users WHERE LOWER(email) = LOWER($1)', [accessEmail], client);

      if (existingUser && existingUser.role === 'customer') {
        if (!existingUser.is_active) {
          throw new DatabaseError(403, 'Account is deactivated or suspended.', 'ACCOUNT_INACTIVE');
        }
        user = {
          id: existingUser.id,
          fullName: existingUser.full_name,
          email: existingUser.email,
          role: existingUser.role,
          isActive: Boolean(existingUser.is_active),
        };
        const custRow = await queryOne<{ id: string }>('SELECT id FROM customers WHERE user_id = $1', [existingUser.id], client);
        customerId = custRow?.id ?? null;
      } else {
        const newUserId = crypto.randomUUID();
        const newCustomerId = crypto.randomUUID();
        const customerCode = await nextCustomerCode(client);
        const displayName = params.holderName.trim() || `Verified Punter (${params.code})`;

        await query(
          'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
          [newUserId, displayName, accessEmail, hashPassword(crypto.randomBytes(24).toString('hex')), 'customer', now],
          client
        );
        await query(
          `INSERT INTO customers (id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, created_at)
           VALUES ($1, $2, $3, $4, LOWER($5), $6, $7, $8, FALSE, 'active', $9)`,
          [newCustomerId, newUserId, customerCode, displayName, accessEmail, '', '', '1990-01-01', now],
          client
        );
        customerId = newCustomerId;
        user = {
          id: newUserId,
          fullName: displayName,
          email: accessEmail,
          role: 'customer',
          isActive: true,
        };
      }
    }

    if (customerId) {
      const existingByRef = await queryOne<{ id: string }>(
        'SELECT id FROM entrants WHERE draw_id = $1 AND UPPER(external_ref) = UPPER($2)',
        [params.drawId, params.code],
        client
      );
      if (!existingByRef) {
        const existingByCust = await queryOne<{ id: string }>(
          'SELECT id FROM entrants WHERE draw_id = $1 AND customer_id = $2',
          [params.drawId, customerId],
          client
        );
        if (existingByCust) {
          await query(
            'UPDATE entrants SET ticket_count = ticket_count + $1 WHERE id = $2',
            [Math.max(1, params.ticketCount || 1), existingByCust.id],
            client
          );
        } else {
          await query(
            `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, ineligibility_reason, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9, $10)
             ON CONFLICT DO NOTHING`,
            [
              crypto.randomUUID(),
              params.drawId,
              customerId,
              params.code,
              user.fullName,
              user.email,
              '',
              Math.max(1, params.ticketCount || 1),
              '',
              now,
            ],
            client
          );
        }
      }
    }

    const token = await createSession(user.id, client);
    await recordAudit(
      user,
      'entry.verified_access',
      `Verified ${params.kind} ${params.code} for ${params.campaignCode} and granted punter portal access`,
      client
    );
    return { token, user, verifiedAt: now };
  });
}

app.post(
  '/api/public/verify-entry',
  asyncHandler(async (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const requestedDrawId = String(req.body?.drawId || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Please enter or scan a Voucher Code or Ticket Reference.' });
      return;
    }

    const existingToken = getBearerToken(req) || parseCookies(req)[SESSION_COOKIE_NAME] || null;
    let existingSessionUserId: string | null = null;
    if (existingToken) {
      const sess = await queryOne<{ user_id: string; role: string; is_active: boolean; expires_at: Date | string }>(
        `SELECT s.user_id, u.role, u.is_active, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = $1`,
        [existingToken]
      );
      if (sess && sess.role === 'customer' && sess.is_active && Date.parse(toIso(sess.expires_at)) >= Date.now()) {
        existingSessionUserId = sess.user_id;
      }
    }

    const voucherRow = await queryOne<Record<string, unknown>>(
      `SELECT v.*, d.title AS draw_title, d.campaign_code, d.status AS draw_status,
              d.draw_date, d.draw_schedule_mode, d.draw_weekdays
       FROM vouchers v
       JOIN draws d ON d.id = v.draw_id
       WHERE UPPER(v.voucher_code) = $1
       LIMIT 1`,
      [code]
    );

    if (voucherRow) {
      const weekdays = Array.isArray(voucherRow.draw_weekdays)
        ? voucherRow.draw_weekdays.map((n) => Number(n))
        : [1, 2, 3, 4, 5, 6, 7];
      const eligible = String(voucherRow.status) !== 'void';
      let token: string | undefined;
      let user: AuthUser | undefined;
      let verifiedAt = toNullableIso(voucherRow.redeemed_at);

      if (eligible) {
        const access = await grantAccessForVerifiedEntry({
          code: String(voucherRow.voucher_code),
          kind: 'voucher',
          drawId: String(voucherRow.draw_id),
          campaignCode: String(voucherRow.campaign_code),
          holderName: String(voucherRow.holder_name || ''),
          ticketCount: Number(voucherRow.ticket_count || 1),
          existingSessionUserId,
          voucherId: String(voucherRow.id),
          voucherStatus: String(voucherRow.status),
        });
        token = access.token;
        user = access.user;
        verifiedAt = verifiedAt || access.verifiedAt;
        setSessionCookie(res, req, token);
      }

      res.json({
        kind: 'voucher',
        code: String(voucherRow.voucher_code),
        status: eligible ? 'redeemed' : String(voucherRow.status),
        eligible,
        ticketCount: Number(voucherRow.ticket_count || 1),
        holderDisplay: voucherRow.holder_name ? maskWinnerName(String(voucherRow.holder_name)) : 'Verified Holder',
        drawId: String(voucherRow.draw_id),
        drawTitle: String(voucherRow.draw_title),
        campaignCode: String(voucherRow.campaign_code),
        drawStatus: String(voucherRow.draw_status),
        drawDate: toIso(voucherRow.draw_date),
        drawScheduleMode: voucherRow.draw_schedule_mode === 'every_day' ? 'every_day' : 'selected_day',
        drawWeekdays: weekdays,
        verifiedAt,
        token,
        user,
      });
      return;
    }

    const entrantRow = await queryOne<Record<string, unknown>>(
      `SELECT e.*, d.title AS draw_title, d.campaign_code, d.status AS draw_status,
              d.draw_date, d.draw_schedule_mode, d.draw_weekdays
       FROM entrants e
       JOIN draws d ON d.id = e.draw_id
       WHERE UPPER(e.external_ref) = $1
       LIMIT 1`,
      [code]
    );

    if (entrantRow) {
      const weekdays = Array.isArray(entrantRow.draw_weekdays)
        ? entrantRow.draw_weekdays.map((n) => Number(n))
        : [1, 2, 3, 4, 5, 6, 7];
      const eligible = Boolean(entrantRow.eligible);
      let token: string | undefined;
      let user: AuthUser | undefined;

      if (eligible) {
        const access = await grantAccessForVerifiedEntry({
          code: String(entrantRow.external_ref),
          kind: 'ticket',
          drawId: String(entrantRow.draw_id),
          campaignCode: String(entrantRow.campaign_code),
          holderName: String(entrantRow.full_name || ''),
          ticketCount: Number(entrantRow.ticket_count || 1),
          existingCustomerId: entrantRow.customer_id ? String(entrantRow.customer_id) : null,
        });
        token = access.token;
        user = access.user;
        setSessionCookie(res, req, token);
      }

      res.json({
        kind: 'ticket',
        code: String(entrantRow.external_ref),
        status: eligible ? 'eligible' : 'ineligible',
        eligible,
        ineligibilityReason: String(entrantRow.ineligibility_reason || ''),
        ticketCount: Number(entrantRow.ticket_count || 1),
        holderDisplay: maskWinnerName(String(entrantRow.full_name)),
        drawId: String(entrantRow.draw_id),
        drawTitle: String(entrantRow.draw_title),
        campaignCode: String(entrantRow.campaign_code),
        drawStatus: String(entrantRow.draw_status),
        drawDate: toIso(entrantRow.draw_date),
        drawScheduleMode: entrantRow.draw_schedule_mode === 'every_day' ? 'every_day' : 'selected_day',
        drawWeekdays: weekdays,
        verifiedAt: toIso(entrantRow.created_at),
        token,
        user,
      });
      return;
    }

    let targetDraw: Record<string, unknown> | null = null;
    if (requestedDrawId) {
      targetDraw =
        (await queryOne<Record<string, unknown>>(
          "SELECT * FROM draws WHERE id = $1 AND status != 'archived'",
          [requestedDrawId]
        )) ?? null;
    }
    if (!targetDraw) {
      targetDraw =
        (await queryOne<Record<string, unknown>>(
          'SELECT * FROM draws WHERE campaign_code = $1',
          [code]
        )) ?? null;
    }
    if (!targetDraw) {
      const availableDraws = await query<Record<string, unknown>>(
        `SELECT * FROM draws
         WHERE status != 'archived'
         ORDER BY CASE status
           WHEN 'active' THEN 0
           WHEN 'upcoming' THEN 1
           WHEN 'draft' THEN 2
           WHEN 'paused' THEN 3
           WHEN 'completed' THEN 4
           ELSE 5
         END ASC, created_at DESC`
      );
      targetDraw = availableDraws.rows[0] ?? null;
    }

    if (!targetDraw) {
      res.status(404).json({ error: `No promotional draw is available to verify "${code}".` });
      return;
    }

    const kind: 'voucher' | 'ticket' = code.startsWith('TKT-') ? 'ticket' : 'voucher';
    const drawId = String(targetDraw.id);
    const campaignCode = String(targetDraw.campaign_code);
    const weekdays = Array.isArray(targetDraw.draw_weekdays)
      ? targetDraw.draw_weekdays.map((n) => Number(n))
      : [1, 2, 3, 4, 5, 6, 7];
    const now = new Date().toISOString();
    let voucherId: string | null = null;

    if (kind === 'voucher') {
      voucherId = crypto.randomUUID();
      await query(
        `INSERT INTO vouchers (id, draw_id, voucher_code, holder_name, ticket_count, status, created_at)
         VALUES ($1, $2, $3, $4, $5, 'active', $6)
         ON CONFLICT (draw_id, voucher_code) DO NOTHING`,
        [voucherId, drawId, code, 'Verified Punter', 1, now]
      );
    }

    const access = await grantAccessForVerifiedEntry({
      code,
      kind,
      drawId,
      campaignCode,
      holderName: 'Verified Punter',
      ticketCount: 1,
      existingSessionUserId,
      voucherId,
      voucherStatus: voucherId ? 'active' : null,
    });
    setSessionCookie(res, req, access.token);

    res.json({
      kind,
      code,
      status: kind === 'voucher' ? 'redeemed' : 'eligible',
      eligible: true,
      ticketCount: 1,
      holderDisplay: 'Verified Holder',
      drawId,
      drawTitle: String(targetDraw.title),
      campaignCode,
      drawStatus: String(targetDraw.status),
      drawDate: toIso(targetDraw.draw_date),
      drawScheduleMode: targetDraw.draw_schedule_mode === 'every_day' ? 'every_day' : 'selected_day',
      drawWeekdays: weekdays,
      verifiedAt: access.verifiedAt,
      token: access.token,
      user: access.user,
    });
  })
);

app.post(
  '/api/public/draws/:id/enter',
  asyncHandler(async (req, res) => {
    const bearerToken = getBearerToken(req);
    const cookieToken = parseCookies(req)[SESSION_COOKIE_NAME] || null;
    const existingToken = bearerToken || cookieToken;
    const ticketCount = Math.min(100, Math.max(1, Math.floor(Number(req.body?.ticketCount) || 1)));
    const punterName = String(req.body?.fullName || '').trim();
    const punterPhone = String(req.body?.phone || '').trim();

    const result = await withTransaction(async (client) => {
      const draw = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw || ['completed', 'archived', 'paused'].includes(String(draw.status))) {
        throw new DatabaseError(400, 'This promotional draw is not currently open for entries.', 'DRAW_NOT_ACTIVE');
      }

      let user: AuthUser | null = null;
      let customerId: string | null = null;
      let customerCode = '';
      let token = existingToken || '';

      if (existingToken) {
        const sessionRow = await queryOne<{
          id: string;
          full_name: string;
          email: string;
          role: AuthUser['role'];
          is_active: boolean;
          expires_at: Date | string;
        }>(
          `SELECT u.id, u.full_name, u.email, u.role, u.is_active, s.expires_at
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token = $1`,
          [existingToken],
          client
        );
        if (
          sessionRow &&
          sessionRow.is_active &&
          sessionRow.role === 'customer' &&
          Date.parse(toIso(sessionRow.expires_at)) >= Date.now()
        ) {
          const cust = await queryOne<{ id: string; customer_code: string; status: string }>(
            'SELECT id, customer_code, status FROM customers WHERE user_id = $1 FOR UPDATE',
            [sessionRow.id],
            client
          );
          if (cust && cust.status === 'active') {
            let effectiveName = sessionRow.full_name;
            if (punterName && (effectiveName.startsWith('Punter (') || effectiveName === 'Verified Punter')) {
              effectiveName = punterName;
              await query('UPDATE users SET full_name = $1 WHERE id = $2', [punterName, sessionRow.id], client);
              await query('UPDATE customers SET full_name = $1 WHERE id = $2', [punterName, cust.id], client);
            }
            if (punterPhone) {
              await query('UPDATE customers SET phone = $1 WHERE id = $2', [punterPhone, cust.id], client);
            }
            user = {
              id: sessionRow.id,
              fullName: effectiveName,
              email: sessionRow.email,
              role: 'customer',
              isActive: true,
            };
            customerId = cust.id;
            customerCode = cust.customer_code;
          }
        }
      }

      const now = new Date().toISOString();
      if (!user || !customerId) {
        const newUserId = crypto.randomUUID();
        const newCustomerId = crypto.randomUUID();
        customerCode = await nextCustomerCode(client);
        const guestSlug = crypto.randomBytes(4).toString('hex');
        const guestEmail = `punter.${guestSlug}@access.drawmaster.local`;
        const displayName = punterName || `Punter (${customerCode})`;

        await query(
          'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
          [newUserId, displayName, guestEmail, hashPassword(crypto.randomBytes(24).toString('hex')), 'customer', now],
          client
        );
        await query(
          `INSERT INTO customers (id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, created_at)
           VALUES ($1, $2, $3, $4, LOWER($5), $6, $7, $8, FALSE, 'active', $9)`,
          [newCustomerId, newUserId, customerCode, displayName, guestEmail, punterPhone, '', '1990-01-01', now],
          client
        );
        token = await createSession(newUserId, client);
        customerId = newCustomerId;
        user = {
          id: newUserId,
          fullName: displayName,
          email: guestEmail,
          role: 'customer',
          isActive: true,
        };
      }

      const existing = await queryOne<{ id: string; external_ref: string; ticket_count: number }>(
        'SELECT id, external_ref, ticket_count FROM entrants WHERE draw_id = $1 AND customer_id = $2',
        [req.params.id, customerId],
        client
      );

      let entryId: string;
      let externalRef: string;
      let finalCount: number;

      if (existing) {
        entryId = existing.id;
        externalRef = existing.external_ref;
        finalCount = Number(existing.ticket_count || 0) + ticketCount;
        await query(
          'UPDATE entrants SET ticket_count = $1 WHERE id = $2',
          [finalCount, entryId],
          client
        );
      } else {
        entryId = crypto.randomUUID();
        externalRef = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        finalCount = ticketCount;
        await query(
          `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)
           ON CONFLICT DO NOTHING`,
          [entryId, req.params.id, customerId, externalRef, user.fullName, user.email, punterPhone, ticketCount, now],
          client
        );
      }

      await recordAudit(
        user,
        'customer.entered_draw',
        `Punter ${customerCode} purchased ${ticketCount} ticket(s) for ${draw.campaign_code} (${externalRef})`,
        client
      );

      return {
        entry: { id: entryId, externalRef, ticketCount: finalCount },
        token,
        user,
      };
    });

    setSessionCookie(res, req, result.token);
    res.json(result);
  })
);

// ==================== DASHBOARD & SCHEDULE ====================

app.get(
  '/api/dashboard/summary',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    const allDrawsRes = await query<Record<string, unknown>>('SELECT * FROM draws ORDER BY created_at DESC');
    const allDraws = await Promise.all(allDrawsRes.rows.map((row) => buildDrawDto(row)));

    const upcomingDraws = allDraws.filter((d) => ['active', 'upcoming', 'paused'].includes(d.status)).length;
    const archivedDraws = allDraws.filter((d) => d.status === 'archived').length;

    const [entrantAgg, winnerAgg, latestWinnerRow, lastBackupRow, cycleNotifications] = await Promise.all([
      queryOne<{ totalentrants: string; eligibleentrants: string }>(
        `SELECT COUNT(*)::text AS totalentrants,
                COALESCE(SUM(CASE WHEN eligible THEN 1 ELSE 0 END), 0)::text AS eligibleentrants
         FROM entrants`
      ),
      queryOne<{ winnersrecorded: string; pendingapprovals: string }>(
        `SELECT COALESCE(SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END), 0)::text AS winnersrecorded,
                COALESCE(SUM(CASE WHEN approval_status = 'pending_approval' THEN 1 ELSE 0 END), 0)::text AS pendingapprovals
         FROM winners`
      ),
      queryOne<Record<string, unknown>>(
        `SELECT w.*, d.title AS draw_title, d.campaign_code
         FROM winners w
         JOIN draws d ON d.id = w.draw_id
         WHERE w.approval_status = 'approved'
         ORDER BY w.approved_at DESC LIMIT 1`
      ),
      queryOne<Record<string, unknown>>(
        'SELECT id, filename, backup_type, size_bytes, sha256, created_at FROM backups ORDER BY created_at DESC LIMIT 1'
      ),
      syncAndGetNotifications(),
    ]);

    const activeOrUpcoming = allDraws
      .filter((d) => ['active', 'upcoming'].includes(d.status))
      .sort((a, b) => Date.parse(a.drawDate) - Date.parse(b.drawDate));
    const nextDraw = activeOrUpcoming[0] ?? allDraws[0] ?? null;

    const latestWinner = latestWinnerRow
      ? {
          id: String(latestWinnerRow.id),
          winnerName: String(latestWinnerRow.entrant_name),
          drawTitle: String(latestWinnerRow.draw_title),
          prizeTitle: String(latestWinnerRow.prize_title),
          prizeValue: String(latestWinnerRow.prize_value),
          auditReceiptHash: String(latestWinnerRow.audit_receipt_hash),
        }
      : null;

    const lastBackup = lastBackupRow
      ? {
          id: String(lastBackupRow.id),
          filename: String(lastBackupRow.filename),
          backupType: String(lastBackupRow.backup_type),
          sizeBytes: Number(lastBackupRow.size_bytes),
          sha256: String(lastBackupRow.sha256),
          createdAt: toIso(lastBackupRow.created_at),
        }
      : null;

    res.json({
      metrics: {
        upcomingDraws,
        totalEntrants: Number(entrantAgg?.totalentrants ?? 0),
        eligibleEntrants: Number(entrantAgg?.eligibleentrants ?? 0),
        winnersRecorded: Number(winnerAgg?.winnersrecorded ?? 0),
        pendingApprovals: Number(winnerAgg?.pendingapprovals ?? 0),
        archivedDraws,
      },
      nextDraw,
      recentDraws: allDraws,
      latestWinner,
      cycleNotifications,
      lastBackup,
    });
  })
);

app.get(
  '/api/schedule/notifications',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    res.json({ notifications: await syncAndGetNotifications() });
  })
);

app.post(
  '/api/schedule/notifications/:id/dismiss',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const { id } = req.params;
    await query("UPDATE schedule_notifications SET status = 'dismissed', updated_at = $1 WHERE id = $2", [
      new Date().toISOString(),
      id,
    ]);
    if (req.user) {
      await recordAudit(req.user, 'schedule.dismissed', `Dismissed cycle notification ${id}`);
    }
    res.json({ ok: true });
  })
);

// ==================== DRAWS & CYCLES ====================

app.get(
  '/api/draws',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>('SELECT * FROM draws ORDER BY created_at DESC');
    const draws = await Promise.all(rowsRes.rows.map((r) => buildDrawDto(r)));
    res.json({ draws });
  })
);

app.get(
  '/api/draws/:id',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>('SELECT * FROM draws WHERE id = $1', [req.params.id]);
    if (!row) {
      res.status(404).json({ error: 'Draw campaign not found' });
      return;
    }
    const [draw, winnersRes] = await Promise.all([
      buildDrawDto(row),
      query<Record<string, unknown>>('SELECT * FROM winners WHERE draw_id = $1 ORDER BY selected_at DESC', [
        req.params.id,
      ]),
    ]);

    const winners = winnersRes.rows.map((w) => ({
      id: String(w.id),
      drawId: String(w.draw_id),
      drawTitle: draw.title,
      campaignCode: draw.campaignCode,
      prizeId: String(w.prize_id),
      prizeTitle: String(w.prize_title),
      prizeValue: String(w.prize_value),
      entrantId: String(w.entrant_id),
      entrantName: String(w.entrant_name),
      entrantRef: String(w.entrant_ref),
      eligiblePoolCount: Number(w.eligible_pool_count),
      totalTicketsWeight: Number(w.total_tickets_weight),
      randomIndex: Number(w.random_index),
      poolSha256: String(w.pool_sha256),
      auditReceiptHash: String(w.audit_receipt_hash),
      approvalStatus: String(w.approval_status),
      selectedByUserId: String(w.selected_by_user_id),
      selectedByEmail: String(w.selected_by_email),
      selectedAt: toIso(w.selected_at),
      approvedByEmail: w.approved_by_email ? String(w.approved_by_email) : null,
      approvedAt: toNullableIso(w.approved_at),
      rejectionReason: w.rejection_reason ? String(w.rejection_reason) : null,
    }));

    res.json({ draw, winners });
  })
);

app.post('/api/uploads/poster', requireAuth, requireRole('admin', 'editor'), (req, res) => {
  posterUpload.single('poster')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Poster upload failed' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'No poster image file uploaded.' });
      return;
    }
    res.json({ posterUrl: `/api/uploads/files/${req.file.filename}` });
  });
});

app.get('/api/uploads/files/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  const filePath = path.resolve(UPLOADS_DIR, safeName);
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.sendFile(filePath);
});

app.post(
  '/api/draws',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const title = String(req.body?.title || '').trim();
    const drawType = String(req.body?.drawType || 'Sports Promotion').trim();
    const statusRaw = String(req.body?.status || 'upcoming');
    const status = ['draft', 'upcoming', 'active'].includes(statusRaw) ? statusRaw : 'upcoming';
    const description = String(req.body?.description || '').trim();
    const rules = String(req.body?.rules || '').trim();
    const posterUrl = req.body?.posterUrl ? String(req.body.posterUrl).trim() : null;
    const startDate = String(req.body?.startDate || '');
    const closeDate = String(req.body?.closeDate || '');
    const drawDate = String(req.body?.drawDate || '');
    const drawScheduleMode = req.body?.drawScheduleMode === 'every_day' ? 'every_day' : 'selected_day';
    const drawWeekdays = normalizeDrawWeekdays(req.body?.drawWeekdays);
    const cycleMonths = Math.max(1, Math.min(24, Number(req.body?.cycleMonths || 4) || 4));
    const autoScheduleNext = req.body?.autoScheduleNext !== false;
    const prizes = Array.isArray(req.body?.prizes) ? req.body.prizes : [];

    if (!title || !description || !rules || !startDate || !closeDate || !drawDate) {
      res.status(400).json({ error: 'Title, description, rules, and dates are required.' });
      return;
    }
    validateDrawDatesOrThrow(startDate, closeDate, drawDate, drawScheduleMode);

    const validPrizes = prizes.filter((p: unknown) => {
      const obj = p as Record<string, unknown>;
      return String(obj?.title || '').trim() && String(obj?.valueDisplay || '').trim();
    });
    if (validPrizes.length === 0) {
      res.status(400).json({ error: 'At least one prize tier with title and display value is required.' });
      return;
    }

    const requestedCode = String(req.body?.campaignCode || '').trim().toUpperCase();

    const drawDto = await withTransaction(async (client) => {
      const campaignCode = requestedCode || (await nextCampaignCode(client));
      const existingCode = await queryOne('SELECT id FROM draws WHERE campaign_code = $1', [campaignCode], client);
      if (existingCode) {
        throw new DatabaseError(409, `Campaign code "${campaignCode}" already exists.`, 'DUPLICATE_CAMPAIGN_CODE');
      }

      const drawId = crypto.randomUUID();
      const pantaNumber = await nextPantaNumber(client);
      const now = new Date().toISOString();

      await query(
        `INSERT INTO draws (id, panta_number, campaign_code, title, draw_type, status, description, rules, poster_url, start_date, close_date, draw_date, draw_schedule_mode, draw_weekdays, cycle_months, cycle_index, auto_schedule_next, parent_draw_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, 1, $16, NULL, $17)`,
        [
          drawId,
          pantaNumber,
          campaignCode,
          title,
          drawType,
          status,
          description,
          rules,
          posterUrl,
          startDate,
          closeDate,
          drawDate,
          drawScheduleMode,
          JSON.stringify(drawWeekdays),
          cycleMonths,
          autoScheduleNext,
          now,
        ],
        client
      );

      for (let idx = 0; idx < prizes.length; idx += 1) {
        const p = prizes[idx] as Record<string, unknown>;
        const pTitle = String(p?.title || '').trim();
        const valDisplay = String(p?.valueDisplay || '').trim();
        if (!pTitle || !valDisplay) continue;
        await query(
          'INSERT INTO prizes (id, draw_id, rank_order, title, value_display, numeric_value, currency, quantity, description) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
          [
            crypto.randomUUID(),
            drawId,
            Number(p.rankOrder || idx + 1),
            pTitle,
            valDisplay,
            Number(p.numericValue) || 0,
            String(p.currency || 'ZAR'),
            Math.max(1, Number(p.quantity) || 1),
            String(p.description || ''),
          ],
          client
        );
      }

      const created = (await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1',
        [drawId],
        client
      ))!;
      if (req.user) {
        await recordAudit(req.user, 'draw.created', `Created draw "${title}" (${campaignCode})`, client);
      }
      return buildDrawDto(created, client);
    });

    res.json({ draw: drawDto });
  })
);

app.patch(
  '/api/draws/:id',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const drawDto = await withTransaction(async (client) => {
      const existing = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!existing) {
        throw new DatabaseError(404, 'Draw campaign not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(String(existing.status))) {
        throw new DatabaseError(400, 'Completed or archived draws cannot be edited.', 'IMMUTABLE_DRAW');
      }

      const title = String(req.body?.title || existing.title).trim();
      const drawType = String(req.body?.drawType || existing.draw_type).trim();
      const description = String(req.body?.description || existing.description).trim();
      const rules = String(req.body?.rules || existing.rules).trim();
      const posterUrl =
        req.body?.posterUrl !== undefined
          ? req.body.posterUrl
            ? String(req.body.posterUrl).trim()
            : null
          : existing.poster_url
            ? String(existing.poster_url)
            : null;
      const startDate = String(req.body?.startDate || toIso(existing.start_date));
      const closeDate = String(req.body?.closeDate || toIso(existing.close_date));
      const drawDate = String(req.body?.drawDate || toIso(existing.draw_date));
      const drawScheduleMode = req.body?.drawScheduleMode === 'every_day' ? 'every_day' : 'selected_day';
      validateDrawDatesOrThrow(startDate, closeDate, drawDate, drawScheduleMode);

      const drawWeekdaysJson =
        req.body?.drawWeekdays !== undefined
          ? JSON.stringify(normalizeDrawWeekdays(req.body.drawWeekdays))
          : Array.isArray(existing.draw_weekdays)
            ? JSON.stringify(existing.draw_weekdays)
            : String(existing.draw_weekdays || '[1,2,3,4,5,6,7]');
      const cycleMonths = Math.max(1, Math.min(24, Number(req.body?.cycleMonths ?? existing.cycle_months) || 4));
      const autoScheduleNext =
        req.body?.autoScheduleNext !== undefined
          ? Boolean(req.body.autoScheduleNext)
          : Boolean(existing.auto_schedule_next);
      const prizes = Array.isArray(req.body?.prizes) ? req.body.prizes : null;
      if (prizes) {
        const validPrizes = prizes.filter((p: unknown) => {
          const obj = p as Record<string, unknown>;
          return String(obj?.title || '').trim() && String(obj?.valueDisplay || '').trim();
        });
        if (validPrizes.length === 0) {
          throw new DatabaseError(400, 'At least one prize tier with title and display value is required.', 'MISSING_PRIZES');
        }
      }

      await query(
        `UPDATE draws
         SET title = $1, draw_type = $2, description = $3, rules = $4, poster_url = $5,
             start_date = $6, close_date = $7, draw_date = $8, draw_schedule_mode = $9,
             draw_weekdays = $10::jsonb, cycle_months = $11, auto_schedule_next = $12
         WHERE id = $13`,
        [
          title,
          drawType,
          description,
          rules,
          posterUrl,
          startDate,
          closeDate,
          drawDate,
          drawScheduleMode,
          drawWeekdaysJson,
          cycleMonths,
          autoScheduleNext,
          req.params.id,
        ],
        client
      );

      if (prizes) {
        await query('DELETE FROM prizes WHERE draw_id = $1', [req.params.id], client);
        for (let idx = 0; idx < prizes.length; idx += 1) {
          const p = prizes[idx] as Record<string, unknown>;
          const pTitle = String(p?.title || '').trim();
          const valDisplay = String(p?.valueDisplay || '').trim();
          if (!pTitle || !valDisplay) continue;
          await query(
            'INSERT INTO prizes (id, draw_id, rank_order, title, value_display, numeric_value, currency, quantity, description) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
            [
              String(p.id || crypto.randomUUID()),
              req.params.id,
              Number(p.rankOrder || idx + 1),
              pTitle,
              valDisplay,
              Number(p.numericValue) || 0,
              String(p.currency || 'ZAR'),
              Math.max(1, Number(p.quantity) || 1),
              String(p.description || ''),
            ],
            client
          );
        }
      }

      const updated = (await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1',
        [req.params.id],
        client
      ))!;
      if (req.user) {
        await recordAudit(req.user, 'draw.updated', `Updated draw "${title}" (${existing.campaign_code})`, client);
      }
      return buildDrawDto(updated, client);
    });

    res.json({ draw: drawDto });
  })
);

app.get(
  '/api/draws/:id/next-cycle-preview',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>('SELECT * FROM draws WHERE id = $1', [req.params.id]);
    if (!row) {
      res.status(404).json({ error: 'Draw campaign not found' });
      return;
    }
    const draw = await buildDrawDto(row);
    const nextStart = draw.projectedNextCycle.startDate;
    const nextClose = draw.projectedNextCycle.closeDate;
    const nextDraw = draw.projectedNextCycle.drawDate;
    const nextCycleIndex = draw.cycleIndex + 1;

    await query(
      "UPDATE schedule_notifications SET status = 'previewed', updated_at = $1 WHERE source_draw_id = $2 AND status = 'due'",
      [new Date().toISOString(), draw.id]
    );

    res.json({
      preview: {
        suggestedTitle: `${draw.title.replace(/\s*·\s*Cycle\s+\d+$/i, '')} · Cycle ${nextCycleIndex}`,
        startDate: nextStart,
        closeDate: nextClose,
        drawDate: nextDraw,
        description: draw.description,
        rules: draw.rules,
        cycleLabel: formatCycleLabel(nextStart, nextClose),
        nextCycleIndex,
        prizes: draw.prizes,
      },
      alreadyScheduledChild: draw.nextCycleDraw,
    });
  })
);

app.post(
  '/api/draws/:id/schedule-next',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const drawDto = await withTransaction(async (client) => {
      const sourceRow = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!sourceRow) {
        throw new DatabaseError(404, 'Source draw not found', 'NOT_FOUND');
      }
      const existingChild = await queryOne('SELECT id FROM draws WHERE parent_draw_id = $1', [req.params.id], client);
      if (existingChild) {
        throw new DatabaseError(409, 'Next cycle has already been scheduled for this draw.', 'CYCLE_ALREADY_SCHEDULED');
      }

      const source = await buildDrawDto(sourceRow, client);
      const title = String(req.body?.title || `${source.title} · Cycle ${source.cycleIndex + 1}`).trim();
      const startDate = String(req.body?.startDate || source.projectedNextCycle.startDate);
      const closeDate = String(req.body?.closeDate || source.projectedNextCycle.closeDate);
      const drawDate = String(req.body?.drawDate || source.projectedNextCycle.drawDate);
      validateDrawDatesOrThrow(
        startDate,
        closeDate,
        drawDate,
        source.drawScheduleMode === 'every_day' ? 'every_day' : 'selected_day'
      );
      const description = String(req.body?.description || source.description).trim();
      const rules = String(req.body?.rules || source.rules).trim();
      const publishImmediately = Boolean(req.body?.publishImmediately);
      const status = publishImmediately ? 'upcoming' : 'draft';

      const newId = crypto.randomUUID();
      const campaignCode = await nextCampaignCode(client);
      const pantaNumber = await nextPantaNumber(client);
      const now = new Date().toISOString();

      await query(
        `INSERT INTO draws (id, panta_number, campaign_code, title, draw_type, status, description, rules, poster_url, start_date, close_date, draw_date, draw_schedule_mode, draw_weekdays, cycle_months, cycle_index, auto_schedule_next, parent_draw_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18, $19)`,
        [
          newId,
          pantaNumber,
          campaignCode,
          title,
          source.drawType,
          status,
          description,
          rules,
          source.posterUrl,
          startDate,
          closeDate,
          drawDate,
          source.drawScheduleMode,
          JSON.stringify(source.drawWeekdays),
          source.cycleMonths,
          source.cycleIndex + 1,
          source.autoScheduleNext,
          source.id,
          now,
        ],
        client
      );

      for (const p of source.prizes) {
        await query(
          'INSERT INTO prizes (id, draw_id, rank_order, title, value_display, numeric_value, currency, quantity, description) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
          [
            crypto.randomUUID(),
            newId,
            p.rankOrder,
            p.title,
            p.valueDisplay,
            p.numericValue,
            p.currency,
            p.quantity,
            p.description || '',
          ],
          client
        );
      }

      await query(
        "UPDATE schedule_notifications SET status = 'scheduled', updated_at = $1 WHERE source_draw_id = $2",
        [now, source.id],
        client
      );

      const created = (await queryOne<Record<string, unknown>>('SELECT * FROM draws WHERE id = $1', [newId], client))!;
      if (req.user) {
        await recordAudit(
          req.user,
          'draw.cycle_scheduled',
          `Scheduled Cycle ${source.cycleIndex + 1} (${campaignCode}) from ${source.campaignCode}`,
          client
        );
      }
      return buildDrawDto(created, client);
    });

    res.json({ draw: drawDto });
  })
);

app.post(
  '/api/draws/:id/:action(publish|pause|complete|archive)',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const { id, action } = req.params;
    let nextStatus: string | null = null;

    if (action === 'publish') {
      if (!['sadmin', 'admin', 'editor'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Only SAdmins, Admins, or Editors can publish a draw.' });
        return;
      }
      nextStatus = 'active';
    } else if (action === 'pause') {
      if (!['sadmin', 'admin', 'editor'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Only SAdmins, Admins, or Editors can pause a draw.' });
        return;
      }
      nextStatus = 'paused';
    } else if (action === 'complete') {
      if (!['sadmin', 'admin'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Only SAdmins or Admins can complete a draw.' });
        return;
      }
      nextStatus = 'completed';
    } else if (action === 'archive') {
      if (!['sadmin', 'admin'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Only SAdmins or Admins can archive a draw.' });
        return;
      }
      nextStatus = 'archived';
    } else {
      res.status(400).json({ error: `Unsupported action: ${action}` });
      return;
    }

    const drawDto = await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      const currentStatus = String(row.status);
      if (currentStatus === 'archived') {
        throw new DatabaseError(400, 'Archived draws cannot transition to another status.', 'INVALID_TRANSITION');
      }
      if (currentStatus === 'completed' && action !== 'archive') {
        throw new DatabaseError(400, 'Completed draws can only be archived.', 'INVALID_TRANSITION');
      }
      if (action === 'complete') {
        const pendingRow = await queryOne<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM winners WHERE draw_id = $1 AND approval_status = 'pending_approval'",
          [id],
          client
        );
        if (Number(pendingRow?.cnt ?? 0) > 0) {
          throw new DatabaseError(
            400,
            'Finalize or reject all pending winners before completing this draw.',
            'PENDING_WINNERS_EXIST'
          );
        }
      }
      await query('UPDATE draws SET status = $1 WHERE id = $2', [nextStatus, id], client);
      const updated = (await queryOne<Record<string, unknown>>('SELECT * FROM draws WHERE id = $1', [id], client))!;
      await recordAudit(req.user!, `draw.${action}`, `Transitioned draw ${row.campaign_code} to ${nextStatus}`, client);
      return buildDrawDto(updated, client);
    });

    res.json({ draw: drawDto });
  })
);

// ==================== VOUCHERS ====================

app.get(
  '/api/draws/:id/vouchers',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req, res) => {
    const resRows = await query<Record<string, unknown>>(
      'SELECT * FROM vouchers WHERE draw_id = $1 ORDER BY created_at DESC',
      [req.params.id]
    );

    const vouchers = resRows.rows.map((v) => ({
      id: String(v.id),
      drawId: String(v.draw_id),
      voucherCode: String(v.voucher_code),
      holderName: String(v.holder_name || ''),
      ticketCount: Number(v.ticket_count),
      status: String(v.status),
      createdAt: toIso(v.created_at),
      redeemedAt: toNullableIso(v.redeemed_at),
    }));

    const summary = {
      total: vouchers.length,
      active: vouchers.filter((v) => v.status === 'active').length,
      redeemed: vouchers.filter((v) => v.status === 'redeemed').length,
    };

    res.json({ vouchers, summary });
  })
);

app.post(
  '/api/draws/:id/vouchers',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const batchCount = Number(req.body?.batchCount || 0);
    const ticketCount = Math.max(1, Number(req.body?.ticketCount || 1));
    const holderName = String(req.body?.holderName || '').trim();
    const prefix = String(req.body?.prefix || 'VCH').trim().toUpperCase();
    const manualCode = String(req.body?.voucherCode || '').trim().toUpperCase();

    if (batchCount <= 0 && !manualCode) {
      res.status(400).json({ error: 'Voucher code is required.' });
      return;
    }

    const created = await withTransaction(async (client) => {
      const draw = await queryOne<{ id: string; campaign_code: string; status: string }>(
        'SELECT id, campaign_code, status FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(draw.status)) {
        throw new DatabaseError(400, 'Cannot issue vouchers for completed or archived draws.', 'IMMUTABLE_DRAW');
      }

      const now = new Date().toISOString();
      const inserted: Array<Record<string, unknown>> = [];

      if (batchCount > 0) {
        const count = Math.min(200, Math.max(1, batchCount));
        for (let i = 0; i < count; i += 1) {
          let code = '';
          let added = false;
          for (let attempt = 0; attempt < 10; attempt += 1) {
            code = `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
            const id = crypto.randomUUID();
            const r = await query(
              `INSERT INTO vouchers (id, draw_id, voucher_code, holder_name, ticket_count, status, created_at)
               VALUES ($1, $2, $3, $4, $5, 'active', $6)
               ON CONFLICT (draw_id, voucher_code) DO NOTHING`,
              [id, draw.id, code, holderName, ticketCount, now],
              client
            );
            if ((r.rowCount || 0) > 0) {
              inserted.push({
                id,
                drawId: draw.id,
                voucherCode: code,
                holderName,
                ticketCount,
                status: 'active',
                createdAt: now,
                redeemedAt: null,
              });
              added = true;
              break;
            }
          }
          if (!added) {
            throw new DatabaseError(409, 'Failed to allocate unique voucher codes cleanly.', 'VOUCHER_CODE_COLLISION');
          }
        }
        await recordAudit(req.user!, 'voucher.batch_issued', `Issued ${count} voucher(s) for draw ${draw.campaign_code}`, client);
      } else {
        const exists = await queryOne(
          'SELECT 1 FROM vouchers WHERE draw_id = $1 AND voucher_code = $2',
          [draw.id, manualCode],
          client
        );
        if (exists) {
          throw new DatabaseError(409, `Voucher code "${manualCode}" already exists for this draw.`, 'DUPLICATE_VOUCHER');
        }
        const id = crypto.randomUUID();
        await query(
          "INSERT INTO vouchers (id, draw_id, voucher_code, holder_name, ticket_count, status, created_at) VALUES ($1, $2, $3, $4, $5, 'active', $6)",
          [id, draw.id, manualCode, holderName, ticketCount, now],
          client
        );
        inserted.push({
          id,
          drawId: draw.id,
          voucherCode: manualCode,
          holderName,
          ticketCount,
          status: 'active',
          createdAt: now,
          redeemedAt: null,
        });
        await recordAudit(req.user!, 'voucher.issued', `Issued voucher ${manualCode} for draw ${draw.campaign_code}`, client);
      }

      return inserted;
    });

    res.json({ vouchers: created });
  })
);

app.post(
  '/api/draws/:id/verify-voucher',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const method = req.body?.method === 'scan' ? 'scan' : 'manual';
    if (!code) {
      res.status(400).json({ error: 'Voucher code is required.' });
      return;
    }

    const verified = await withTransaction(async (client) => {
      const voucher = await queryOne<Record<string, unknown>>(
        'SELECT * FROM vouchers WHERE draw_id = $1 AND voucher_code = $2 FOR UPDATE',
        [req.params.id, code],
        client
      );

      if (!voucher) {
        throw new DatabaseError(404, `Voucher "${code}" was not found for this draw.`, 'NOT_FOUND');
      }
      if (voucher.status === 'void') {
        throw new DatabaseError(400, `Voucher "${code}" has been voided and cannot be used.`, 'VOUCHER_VOID');
      }

      const now = new Date().toISOString();
      if (voucher.status === 'active') {
        await query(
          "UPDATE vouchers SET status = 'redeemed', redeemed_at = $1 WHERE id = $2",
          [now, String(voucher.id)],
          client
        );
        await recordAudit(req.user!, 'voucher.verified', `Verified voucher ${code} via ${method}`, client);
      }

      return {
        code: String(voucher.voucher_code),
        status: 'redeemed',
        method,
        verifiedAt: toNullableIso(voucher.redeemed_at) || now,
      };
    });

    res.json(verified);
  })
);

app.patch(
  '/api/vouchers/:id/void',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM vouchers WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Voucher not found', 'NOT_FOUND');
      }
      if (row.status !== 'active') {
        throw new DatabaseError(400, 'Only active vouchers can be voided.', 'INVALID_VOUCHER_STATE');
      }
      await query("UPDATE vouchers SET status = 'void' WHERE id = $1", [req.params.id], client);
      await recordAudit(req.user!, 'voucher.voided', `Voided voucher ${row.voucher_code}`, client);
    });
    res.json({ ok: true });
  })
);

// ==================== ENTRANTS ====================

app.get(
  '/api/draws/:id/entrants',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req, res) => {
    const drawId = req.params.id;
    const eligibleParam = String(req.query.eligible || 'all');
    const q = String(req.query.q || '').trim().toLowerCase();

    const [entrantsRes, batchesRes] = await Promise.all([
      query<Record<string, unknown>>('SELECT * FROM entrants WHERE draw_id = $1 ORDER BY created_at DESC', [drawId]),
      query<Record<string, unknown>>('SELECT * FROM import_batches WHERE draw_id = $1 ORDER BY created_at DESC', [drawId]),
    ]);

    const mapped = entrantsRes.rows.map((e) => ({
      id: String(e.id),
      drawId: String(e.draw_id),
      customerId: e.customer_id ? String(e.customer_id) : null,
      externalRef: String(e.external_ref),
      fullName: String(e.full_name),
      email: String(e.email || ''),
      phone: String(e.phone || ''),
      ticketCount: Number(e.ticket_count),
      eligible: Boolean(e.eligible),
      ineligibilityReason: String(e.ineligibility_reason || ''),
      createdAt: toIso(e.created_at),
    }));

    const summary = {
      totalCount: mapped.length,
      eligibleCount: mapped.filter((e) => e.eligible).length,
      eligibleTickets: mapped.reduce((sum, e) => sum + (e.eligible ? e.ticketCount : 0), 0),
    };

    const filtered = mapped.filter((e) => {
      if (eligibleParam === 'true' && !e.eligible) return false;
      if (eligibleParam === 'false' && e.eligible) return false;
      if (q) {
        return (
          e.externalRef.toLowerCase().includes(q) ||
          e.fullName.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q) ||
          e.phone.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const importBatches = batchesRes.rows.map((b) => ({
      id: String(b.id),
      drawId: String(b.draw_id),
      filename: String(b.filename),
      fileType: String(b.file_type),
      totalRows: Number(b.total_rows),
      importedRows: Number(b.imported_rows),
      skippedRows: Number(b.skipped_rows),
      importedByEmail: String(b.imported_by_email),
      createdAt: toIso(b.created_at),
    }));

    res.json({ summary, entrants: filtered, importBatches });
  })
);

app.post(
  '/api/draws/:id/entrants',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const externalRef = String(req.body?.externalRef || '').trim();
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const ticketCount = Math.max(1, Number(req.body?.ticketCount || 1) || 1);
    const eligible = req.body?.eligible !== false;

    if (!externalRef || !fullName) {
      res.status(400).json({ error: 'External reference and full name are required.' });
      return;
    }

    const entrant = await withTransaction(async (client) => {
      const draw = await queryOne<{ id: string; campaign_code: string; status: string }>(
        'SELECT id, campaign_code, status FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(draw.status)) {
        throw new DatabaseError(400, 'Cannot modify entrants on a completed or archived draw.', 'IMMUTABLE_DRAW');
      }

      let customerId: string | null = null;
      let finalEligible = eligible;
      let ineligibilityReason = '';

      if (email) {
        const cust = await queryOne<{ id: string; status: string; date_of_birth: string }>(
          'SELECT id, status, date_of_birth FROM customers WHERE LOWER(email) = LOWER($1)',
          [email],
          client
        );
        if (cust) {
          customerId = cust.id;
          const dupCustomer = await queryOne(
            'SELECT 1 FROM entrants WHERE draw_id = $1 AND customer_id = $2',
            [draw.id, customerId],
            client
          );
          if (dupCustomer) {
            throw new DatabaseError(
              409,
              'This registered customer is already entered in this draw.',
              'DUPLICATE_CUSTOMER_ENTRY'
            );
          }
          if (cust.status !== 'active') {
            finalEligible = false;
            ineligibilityReason = 'Customer account suspended';
          } else if (cust.date_of_birth) {
            const age = parseAgeYears(cust.date_of_birth);
            if (age === null || age < 18) {
              finalEligible = false;
              ineligibilityReason = 'Underage customer (<18)';
            }
          }
        }
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const insertRes = await query(
        `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, ineligibility_reason, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (draw_id, external_ref) DO NOTHING`,
        [id, draw.id, customerId, externalRef, fullName, email, phone, ticketCount, finalEligible, ineligibilityReason, now],
        client
      );
      if (!insertRes.rowCount) {
        throw new DatabaseError(
          409,
          `Entrant reference "${externalRef}" is already registered in this draw.`,
          'DUPLICATE_ENTRANT'
        );
      }

      await recordAudit(
        req.user!,
        'entrant.added',
        `Added entrant ${fullName} (${externalRef}) to ${draw.campaign_code}`,
        client
      );

      return {
        id,
        drawId: draw.id,
        customerId,
        externalRef,
        fullName,
        email,
        phone,
        ticketCount,
        eligible: finalEligible,
        ineligibilityReason,
        createdAt: now,
      };
    });

    res.json({ entrant });
  })
);

app.post(
  '/api/draws/:id/entrants/import',
  requireAuth,
  requireRole('admin', 'editor'),
  (req, res, next) => {
    memoryUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Upload failed' });
        return;
      }
      next();
    });
  },
  asyncHandler(async (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please upload a .csv or .xlsx file.' });
      return;
    }

    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) {
      res.status(400).json({ error: 'Uploaded spreadsheet contains no sheets.' });
      return;
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });

    const importSummary = await withTransaction(async (client) => {
      const draw = await queryOne<{ id: string; campaign_code: string; status: string }>(
        'SELECT id, campaign_code, status FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(draw.status)) {
        throw new DatabaseError(400, 'Cannot import entrants into a completed or archived draw.', 'IMMUTABLE_DRAW');
      }

      const existingCustRes = await query<{ customer_id: string }>(
        'SELECT customer_id FROM entrants WHERE draw_id = $1 AND customer_id IS NOT NULL',
        [draw.id],
        client
      );
      const seenCustomerIds = new Set(existingCustRes.rows.map((r) => r.customer_id));

      const errors: string[] = [];
      let importedRows = 0;
      let skippedRows = 0;
      const now = new Date().toISOString();

      for (let idx = 0; idx < rows.length; idx += 1) {
        const raw = rows[idx];
        const norm: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw)) {
          norm[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = String(v ?? '').trim();
        }
        const externalRef =
          norm.externalref || norm.ref || norm.reference || norm.ticketref || norm.id || `IMP-${idx + 1}`;
        const fullName = norm.fullname || norm.name || norm.entrant || norm.customer || '';
        const email = (norm.email || norm.mail || '').toLowerCase();
        const phone = norm.phone || norm.mobile || norm.tel || '';
        const ticketsRaw = Number(norm.ticketcount || norm.tickets || norm.entries || 1);
        const ticketCount = Number.isFinite(ticketsRaw) && ticketsRaw >= 1 ? Math.floor(ticketsRaw) : 1;
        const eligStr = (norm.eligible || 'true').toLowerCase();
        let eligible = !['false', '0', 'no', 'n', 'excluded', 'ineligible'].includes(eligStr);
        let ineligibilityReason = eligible ? '' : 'Marked ineligible in import file';

        if (!fullName) {
          skippedRows += 1;
          if (errors.length < 10) errors.push(`Row ${idx + 2}: missing full name`);
          continue;
        }

        let customerId: string | null = null;
        if (email) {
          const cust = await queryOne<{ id: string; status: string; date_of_birth: string }>(
            'SELECT id, status, date_of_birth FROM customers WHERE LOWER(email) = LOWER($1)',
            [email],
            client
          );
          if (cust) {
            if (seenCustomerIds.has(cust.id)) {
              skippedRows += 1;
              if (errors.length < 10) errors.push(`Row ${idx + 2}: customer ${email} is already entered`);
              continue;
            }
            customerId = cust.id;
            if (cust.status !== 'active') {
              eligible = false;
              ineligibilityReason = 'Customer account suspended';
            } else if (cust.date_of_birth) {
              const age = parseAgeYears(cust.date_of_birth);
              if (age === null || age < 18) {
                eligible = false;
                ineligibilityReason = 'Underage customer (<18)';
              }
            }
          }
        }

        const insertRes = await query(
          `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, ineligibility_reason, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT DO NOTHING`,
          [crypto.randomUUID(), draw.id, customerId, externalRef, fullName, email, phone, ticketCount, eligible, ineligibilityReason, now],
          client
        );

        if ((insertRes.rowCount || 0) > 0) {
          importedRows += 1;
          if (customerId) seenCustomerIds.add(customerId);
        } else {
          skippedRows += 1;
          if (errors.length < 10) errors.push(`Row ${idx + 2}: duplicate reference ${externalRef}`);
        }
      }

      const ext = path.extname(req.file!.originalname).toLowerCase().replace('.', '') || 'csv';
      await query(
        'INSERT INTO import_batches (id, draw_id, filename, file_type, total_rows, imported_rows, skipped_rows, imported_by_email, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [
          crypto.randomUUID(),
          draw.id,
          req.file!.originalname,
          ext,
          rows.length,
          importedRows,
          skippedRows,
          req.user!.email,
          now,
        ],
        client
      );

      await recordAudit(
        req.user!,
        'entrants.imported',
        `Imported ${importedRows}/${rows.length} entrants from ${req.file!.originalname} into ${draw.campaign_code}`,
        client
      );

      return { importedRows, skippedRows, totalRows: rows.length, errors };
    });

    res.json(importSummary);
  })
);

app.post(
  '/api/draws/:id/entrants/reevaluate',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const summary = await withTransaction(async (client) => {
      const draw = await queryOne<{ id: string; campaign_code: string; status: string }>(
        'SELECT id, campaign_code, status FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(draw.status)) {
        throw new DatabaseError(400, 'Cannot re-evaluate entrants on a completed or archived draw.', 'IMMUTABLE_DRAW');
      }

      const entrantsRes = await query<{
        id: string;
        customer_id: string | null;
        email: string;
        eligible: boolean;
        ineligibility_reason: string;
      }>(
        'SELECT id, customer_id, email, eligible, ineligibility_reason FROM entrants WHERE draw_id = $1 FOR UPDATE',
        [draw.id],
        client
      );

      const usedCustomerIds = new Set(
        entrantsRes.rows.map((e) => e.customer_id).filter((id): id is string => Boolean(id))
      );

      let updatedCount = 0;
      let ineligibleCount = 0;

      for (const entrant of entrantsRes.rows) {
        let linkedCustomerId = entrant.customer_id;
        let customer: { id: string; status: string; date_of_birth: string } | null | undefined = null;

        if (linkedCustomerId) {
          customer = await queryOne<{ id: string; status: string; date_of_birth: string }>(
            'SELECT id, status, date_of_birth FROM customers WHERE id = $1',
            [linkedCustomerId],
            client
          );
        } else if (entrant.email) {
          const found = await queryOne<{ id: string; status: string; date_of_birth: string }>(
            'SELECT id, status, date_of_birth FROM customers WHERE LOWER(email) = LOWER($1)',
            [entrant.email],
            client
          );
          if (found) {
            customer = found;
            if (!usedCustomerIds.has(found.id)) {
              linkedCustomerId = found.id;
              usedCustomerIds.add(found.id);
            }
          }
        }

        let nextEligible = entrant.eligible;
        let nextReason = entrant.ineligibility_reason;

        if (customer) {
          if (customer.status !== 'active') {
            nextEligible = false;
            nextReason = 'Customer account suspended';
          } else if (customer.date_of_birth) {
            const age = parseAgeYears(customer.date_of_birth);
            if (age === null || age < 18) {
              nextEligible = false;
              nextReason = 'Underage customer (<18)';
            } else if (
              !entrant.eligible &&
              (entrant.ineligibility_reason === 'Customer account suspended' ||
                entrant.ineligibility_reason === 'Underage customer (<18)')
            ) {
              nextEligible = true;
              nextReason = '';
            }
          } else if (
            !entrant.eligible &&
            entrant.ineligibility_reason === 'Customer account suspended'
          ) {
            nextEligible = true;
            nextReason = '';
          }
        }

        if (!nextEligible) ineligibleCount += 1;

        if (
          linkedCustomerId !== entrant.customer_id ||
          nextEligible !== entrant.eligible ||
          nextReason !== entrant.ineligibility_reason
        ) {
          await query(
            'UPDATE entrants SET customer_id = $1, eligible = $2, ineligibility_reason = $3 WHERE id = $4',
            [linkedCustomerId, nextEligible, nextReason, entrant.id],
            client
          );
          updatedCount += 1;
        }
      }

      await recordAudit(
        req.user!,
        'entrants.reevaluated',
        `Re-evaluated eligibility rules for ${draw.campaign_code}: ${updatedCount} updated, ${ineligibleCount} ineligible`,
        client
      );
      return { updatedCount, ineligibleCount, totalChecked: entrantsRes.rows.length };
    });

    res.json(summary);
  })
);

app.post(
  '/api/draws/:id/entrants/batch-delete',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const entrantIds = Array.isArray(req.body?.entrantIds) ? req.body.entrantIds.map(String) : [];
    if (entrantIds.length === 0) {
      res.json({ deletedCount: 0 });
      return;
    }

    const deletedCount = await withTransaction(async (client) => {
      const draw = await queryOne<{ id: string; campaign_code: string; status: string }>(
        'SELECT id, campaign_code, status FROM draws WHERE id = $1',
        [req.params.id],
        client
      );
      if (!draw) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (['completed', 'archived'].includes(draw.status)) {
        throw new DatabaseError(400, 'Cannot delete entrants on a completed or archived draw.', 'IMMUTABLE_DRAW');
      }

      const delRes = await query(
        'DELETE FROM entrants WHERE draw_id = $1 AND id = ANY($2::text[])',
        [draw.id, entrantIds],
        client
      );
      const count = Number(delRes.rowCount || 0);
      await recordAudit(
        req.user!,
        'entrants.batch_deleted',
        `Deleted ${count} entrant(s) from ${draw.campaign_code}`,
        client
      );
      return count;
    });

    res.json({ deletedCount });
  })
);

app.patch(
  '/api/entrants/:id/eligibility',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const eligible = Boolean(req.body?.eligible);
    const reason = String(req.body?.reason || '').trim();

    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM entrants WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Entrant not found', 'NOT_FOUND');
      }
      await query(
        'UPDATE entrants SET eligible = $1, ineligibility_reason = $2 WHERE id = $3',
        [eligible, reason, req.params.id],
        client
      );
      await recordAudit(
        req.user!,
        'entrant.eligibility_changed',
        `Marked entrant ${row.external_ref} (${row.full_name}) as ${eligible ? 'eligible' : 'ineligible'}`,
        client
      );
    });
    res.json({ ok: true });
  })
);

app.get('/api/entrants/sample-template', requireAuth, (_req, res) => {
  const csv = toCsv(
    ['externalRef', 'fullName', 'email', 'phone', 'ticketCount', 'eligible'],
    []
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="drawmaster_entrants_template.csv"');
  res.send(csv);
});

app.get(
  '/api/draws/:id/entrants/export',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rowsRes = await query<Record<string, unknown>>(
      'SELECT * FROM entrants WHERE draw_id = $1 ORDER BY created_at ASC',
      [req.params.id]
    );

    const csv = toCsv(
      ['externalRef', 'fullName', 'email', 'phone', 'ticketCount', 'eligible', 'ineligibilityReason', 'createdAt'],
      rowsRes.rows.map((r) => [
        r.external_ref,
        r.full_name,
        r.email,
        r.phone,
        r.ticket_count,
        r.eligible ? 'true' : 'false',
        r.ineligibility_reason,
        toIso(r.created_at),
      ])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="draw_${req.params.id}_entrants.csv"`);
    res.send(csv);
  })
);

app.get(
  '/api/draws/:id/report-pdf',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const row = await queryOne<Record<string, unknown>>('SELECT * FROM draws WHERE id = $1', [req.params.id]);
    if (!row) {
      res.status(404).json({ error: 'Draw not found' });
      return;
    }
    const [draw, entrantsRes] = await Promise.all([
      buildDrawDto(row),
      query<Record<string, unknown>>('SELECT * FROM entrants WHERE draw_id = $1 ORDER BY created_at ASC', [req.params.id]),
    ]);
    const entrants = entrantsRes.rows.map((e) => ({
      externalRef: String(e.external_ref),
      fullName: String(e.full_name),
      ticketCount: Number(e.ticket_count),
      eligible: Boolean(e.eligible),
    }));

    const totalValue = draw.prizes.reduce((acc, p) => acc + (p.numericValue || 0) * (p.quantity || 1), 0);
    const prizePoolDisplay =
      totalValue > 0
        ? `R ${totalValue.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : draw.prizes[0]?.valueDisplay || 'R 0.00';

    const rawReceiptNo = req.query.receiptNo ? String(req.query.receiptNo).trim().toUpperCase() : '';
    const receiptNo = /^[A-Z0-9-]{4,24}$/.test(rawReceiptNo) ? rawReceiptNo : undefined;
    const rawIssuedAt = req.query.issuedAt ? String(req.query.issuedAt).trim() : '';
    const issuedAt = rawIssuedAt && !Number.isNaN(Date.parse(rawIssuedAt)) ? rawIssuedAt : undefined;

    const pdfBuffer = await buildDrawReportPdf({
      draw,
      entrants,
      prizePoolDisplay,
      operatorEmail: req.user?.email || 'Operator',
      receiptNo,
      issuedAt,
      voucherCode: req.query.voucherCode ? String(req.query.voucherCode) : undefined,
      includePantaInfo: req.query.pantaInfo !== '0',
      includeDrawDetails: req.query.drawDetails !== '0',
      includeEntrantsList: req.query.entrantsList !== '0',
    });

    if (req.user) {
      await recordAudit(
        req.user,
        'report.draw_receipt_pdf',
        `Exported draw receipt PDF for ${draw.campaignCode}${receiptNo ? ` (${receiptNo})` : ''}`
      );
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="drawmaster_receipt_${draw.campaignCode}${receiptNo ? `_${receiptNo}` : ''}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

// ==================== WINNERS ====================

app.get(
  '/api/winners',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>(
      `SELECT w.*, d.title AS draw_title, d.campaign_code
       FROM winners w
       JOIN draws d ON d.id = w.draw_id
       ORDER BY w.selected_at DESC`
    );

    const winners = rowsRes.rows.map((w) => ({
      id: String(w.id),
      drawId: String(w.draw_id),
      drawTitle: String(w.draw_title),
      campaignCode: String(w.campaign_code),
      prizeId: String(w.prize_id),
      prizeTitle: String(w.prize_title),
      prizeValue: String(w.prize_value),
      entrantId: String(w.entrant_id),
      entrantName: String(w.entrant_name),
      entrantRef: String(w.entrant_ref),
      eligiblePoolCount: Number(w.eligible_pool_count),
      totalTicketsWeight: Number(w.total_tickets_weight),
      randomIndex: Number(w.random_index),
      poolSha256: String(w.pool_sha256),
      auditReceiptHash: String(w.audit_receipt_hash),
      approvalStatus: String(w.approval_status),
      selectedByUserId: String(w.selected_by_user_id),
      selectedByEmail: String(w.selected_by_email),
      selectedAt: toIso(w.selected_at),
      approvedByEmail: w.approved_by_email ? String(w.approved_by_email) : null,
      approvedAt: toNullableIso(w.approved_at),
      rejectionReason: w.rejection_reason ? String(w.rejection_reason) : null,
    }));

    res.json({ winners });
  })
);

app.post(
  '/api/draws/:id/select-winner',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const prizeId = String(req.body?.prizeId || '');
    const allowRepeatWinner = Boolean(req.body?.allowRepeatWinner);

    const selection = await withTransaction(async (client) => {
      const drawRow = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!drawRow) {
        throw new DatabaseError(404, 'Draw not found', 'NOT_FOUND');
      }
      if (!['active', 'paused', 'upcoming'].includes(String(drawRow.status))) {
        throw new DatabaseError(400, 'Draw must be active, paused, or upcoming to select a winner.', 'INVALID_DRAW_STATUS');
      }

      const prize = await queryOne<Record<string, unknown>>(
        'SELECT * FROM prizes WHERE id = $1 AND draw_id = $2',
        [prizeId, req.params.id],
        client
      );
      if (!prize) {
        throw new DatabaseError(404, 'Prize tier not found for this draw.', 'PRIZE_NOT_FOUND');
      }

      const prizeQty = Math.max(1, Number(prize.quantity) || 1);
      const existingPrizeWinners = await queryOne<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM winners WHERE draw_id = $1 AND prize_id = $2 AND approval_status != 'rejected'",
        [req.params.id, prizeId],
        client
      );
      if (Number(existingPrizeWinners?.cnt ?? 0) >= prizeQty) {
        throw new DatabaseError(
          400,
          `All ${prizeQty} winner slot(s) for "${prize.title}" are already filled or pending approval.`,
          'PRIZE_SLOTS_FULL'
        );
      }

      const eligibleRes = await query<Record<string, unknown>>(
        'SELECT * FROM entrants WHERE draw_id = $1 AND eligible = TRUE ORDER BY id ASC',
        [req.params.id],
        client
      );

      const excludedEntrantIds = new Set<string>();
      if (!allowRepeatWinner) {
        const prevRes = await query<{ entrant_id: string }>(
          "SELECT entrant_id FROM winners WHERE draw_id = $1 AND approval_status != 'rejected'",
          [req.params.id],
          client
        );
        for (const p of prevRes.rows) excludedEntrantIds.add(p.entrant_id);
      }

      const pool = eligibleRes.rows.filter((e) => !excludedEntrantIds.has(String(e.id)));
      if (pool.length === 0) {
        throw new DatabaseError(400, 'No eligible entrants remain in the pool for this draw.', 'EMPTY_POOL');
      }

      const totalTicketsWeight = pool.reduce((sum, e) => sum + Math.max(1, Number(e.ticket_count) || 1), 0);
      const randomIndex = crypto.randomInt(0, totalTicketsWeight);

      let cursor = 0;
      let chosen = pool[0];
      for (const candidate of pool) {
        cursor += Math.max(1, Number(candidate.ticket_count) || 1);
        if (randomIndex < cursor) {
          chosen = candidate;
          break;
        }
      }

      const poolCanonical = pool.map((e) => `${e.id}:${e.external_ref}:${e.ticket_count}`).join('|');
      const poolSha256 = crypto.createHash('sha256').update(poolCanonical).digest('hex');
      const now = new Date().toISOString();
      const winnerId = crypto.randomUUID();

      const auditReceiptHash = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            winnerId,
            drawId: req.params.id,
            prizeId,
            entrantId: chosen.id,
            randomIndex,
            totalTicketsWeight,
            poolSha256,
            selectedBy: req.user!.id,
            selectedAt: now,
          })
        )
        .digest('hex');

      await query(
        `INSERT INTO winners (id, draw_id, prize_id, entrant_id, entrant_name, entrant_ref, prize_title, prize_value, eligible_pool_count, total_tickets_weight, random_index, pool_sha256, audit_receipt_hash, approval_status, selected_by_user_id, selected_by_email, selected_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending_approval', $14, $15, $16)`,
        [
          winnerId,
          req.params.id,
          prizeId,
          String(chosen.id),
          String(chosen.full_name),
          String(chosen.external_ref),
          String(prize.title),
          String(prize.value_display),
          pool.length,
          totalTicketsWeight,
          randomIndex,
          poolSha256,
          auditReceiptHash,
          req.user!.id,
          req.user!.email,
          now,
        ],
        client
      );

      await recordAudit(
        req.user!,
        'winner.selected',
        `Provisional winner ${chosen.full_name} (${chosen.external_ref}) selected for ${prize.title} in ${drawRow.campaign_code} [idx ${randomIndex}/${totalTicketsWeight}]`,
        client
      );

      return {
        id: winnerId,
        entrantName: String(chosen.full_name),
        entrantRef: String(chosen.external_ref),
        prizeTitle: String(prize.title),
        prizeValue: String(prize.value_display),
        auditReceiptHash,
      };
    });

    res.json({ selection });
  })
);

app.post(
  '/api/winners/:id/finalize',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM winners WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Winner record not found', 'NOT_FOUND');
      }
      if (row.approval_status !== 'pending_approval') {
        throw new DatabaseError(400, 'Only pending selections can be finalized.', 'INVALID_WINNER_STATE');
      }

      const settings = await getSettings(client);
      if (settings.requireDualApproval && String(row.selected_by_user_id) === req.user!.id) {
        throw new DatabaseError(
          403,
          'Dual-control approval is enabled: a different administrator must finalize this selection.',
          'DUAL_APPROVAL_REQUIRED'
        );
      }

      const now = new Date().toISOString();
      await query(
        "UPDATE winners SET approval_status = 'approved', approved_by_user_id = $1, approved_by_email = $2, approved_at = $3 WHERE id = $4",
        [req.user!.id, req.user!.email, now, req.params.id],
        client
      );

      await recordAudit(
        req.user!,
        'winner.finalized',
        `Finalized winner ${row.entrant_name} (${row.entrant_ref}) for ${row.prize_title}`,
        client
      );
    });
    res.json({ ok: true });
  })
);

app.post(
  '/api/winners/:id/reject',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'A rejection reason is required for the audit log.' });
      return;
    }

    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM winners WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Winner record not found', 'NOT_FOUND');
      }
      await query(
        "UPDATE winners SET approval_status = 'rejected', rejection_reason = $1 WHERE id = $2",
        [reason, req.params.id],
        client
      );
      await recordAudit(
        req.user!,
        'winner.rejected',
        `Rejected provisional winner ${row.entrant_name} (${row.entrant_ref}): ${reason}`,
        client
      );
    });
    res.json({ ok: true });
  })
);

app.get(
  '/api/winners/:id/certificate',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>(
      `SELECT w.*, d.title AS draw_title, d.campaign_code
       FROM winners w
       JOIN draws d ON d.id = w.draw_id
       WHERE w.id = $1`,
      [req.params.id]
    );

    if (!row) {
      res.status(404).json({ error: 'Winner record not found' });
      return;
    }

    const pdf = await buildWinnerCertificatePdf({
      id: String(row.id),
      drawTitle: String(row.draw_title),
      campaignCode: String(row.campaign_code),
      prizeTitle: String(row.prize_title),
      prizeValue: String(row.prize_value),
      entrantName: String(row.entrant_name),
      entrantRef: String(row.entrant_ref),
      eligiblePoolCount: Number(row.eligible_pool_count),
      totalTicketsWeight: Number(row.total_tickets_weight),
      randomIndex: Number(row.random_index),
      poolSha256: String(row.pool_sha256),
      auditReceiptHash: String(row.audit_receipt_hash),
      selectedByEmail: String(row.selected_by_email),
      selectedAt: toIso(row.selected_at),
      approvedByEmail: row.approved_by_email ? String(row.approved_by_email) : null,
      approvedAt: toNullableIso(row.approved_at),
      approvalStatus: String(row.approval_status),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="selection_certificate_${row.campaign_code}_${String(row.id).slice(0, 8)}.pdf"`
    );
    res.send(pdf);
  })
);

// ==================== CUSTOMERS & PORTAL ====================

app.get(
  '/api/customers',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const rowsRes = await query<Record<string, unknown>>(
      `SELECT c.*, (SELECT COUNT(*)::text FROM entrants e WHERE e.customer_id = c.id) AS entry_count
       FROM customers c
       ORDER BY c.created_at DESC`
    );

    const mapped = rowsRes.rows
      .map((c) => ({
        id: String(c.id),
        userId: c.user_id ? String(c.user_id) : null,
        customerCode: String(c.customer_code),
        fullName: String(c.full_name),
        email: String(c.email),
        phone: String(c.phone || ''),
        idNumber: String(c.id_number || ''),
        dateOfBirth: String(c.date_of_birth || ''),
        kycVerified: Boolean(c.kyc_verified),
        status: String(c.status),
        termsAcceptedAt: toNullableIso(c.terms_accepted_at),
        privacyAcceptedAt: toNullableIso(c.privacy_accepted_at),
        marketingConsent: Boolean(c.marketing_consent),
        createdAt: toIso(c.created_at),
        entryCount: Number(c.entry_count || 0),
      }))
      .filter((c) => {
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.idNumber.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q)
        );
      });

    res.json({ customers: mapped });
  })
);

app.post(
  '/api/customers',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const idNumber = String(req.body?.idNumber || '').trim();
    const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
    const kycVerified = Boolean(req.body?.kycVerified);
    const password = req.body?.password ? String(req.body.password) : '';

    if (!fullName || !email) {
      res.status(400).json({ error: 'Customer full name and email are required.' });
      return;
    }
    if (password && password.length < 8) {
      res.status(400).json({ error: 'Portal password must be at least 8 characters.' });
      return;
    }

    const customer = await withTransaction(async (client) => {
      if (await queryOne('SELECT id FROM customers WHERE LOWER(email) = LOWER($1)', [email], client)) {
        throw new DatabaseError(409, 'A customer with this email already exists.', 'DUPLICATE_CUSTOMER');
      }

      const customerId = crypto.randomUUID();
      const customerCode = await nextCustomerCode(client);
      const now = new Date().toISOString();
      let userId: string | null = null;

      if (password) {
        if (await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email], client)) {
          throw new DatabaseError(409, 'A user account with this email already exists.', 'DUPLICATE_EMAIL');
        }
        userId = crypto.randomUUID();
        await query(
          'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
          [userId, fullName, email, hashPassword(password), 'customer', now],
          client
        );
      }

      await query(
        `INSERT INTO customers (id, user_id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, created_at)
         VALUES ($1, $2, $3, $4, LOWER($5), $6, $7, $8, $9, 'active', $10)`,
        [customerId, userId, customerCode, fullName, email, phone, idNumber, dateOfBirth, kycVerified, now],
        client
      );

      await recordAudit(req.user!, 'customer.created', `Created customer ${email} (${customerCode})`, client);
      return {
        id: customerId,
        userId,
        customerCode,
        fullName,
        email,
        phone,
        idNumber,
        dateOfBirth,
        kycVerified,
        status: 'active',
        createdAt: now,
      };
    });

    res.json({ customer });
  })
);

app.patch(
  '/api/customers/:id',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM customers WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'Customer not found', 'NOT_FOUND');
      }

      const kycVerified =
        req.body?.kycVerified !== undefined ? Boolean(req.body.kycVerified) : Boolean(row.kyc_verified);
      const status =
        req.body?.status === 'suspended'
          ? 'suspended'
          : req.body?.status === 'active'
            ? 'active'
            : String(row.status);

      await query(
        'UPDATE customers SET kyc_verified = $1, status = $2 WHERE id = $3',
        [kycVerified, status, req.params.id],
        client
      );
      if (row.user_id) {
        await query(
          'UPDATE users SET is_active = $1 WHERE id = $2',
          [status === 'active', String(row.user_id)],
          client
        );
      }
      await recordAudit(
        req.user!,
        'customer.updated',
        `Updated customer ${row.email} (KYC=${kycVerified}, status=${status})`,
        client
      );
    });

    res.json({ ok: true });
  })
);

app.get(
  '/api/customers/export',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>('SELECT * FROM customers ORDER BY created_at DESC');
    const csv = toCsv(
      ['customerCode', 'fullName', 'email', 'phone', 'idNumber', 'dateOfBirth', 'kycVerified', 'status', 'createdAt'],
      rowsRes.rows.map((c) => [
        c.customer_code,
        c.full_name,
        c.email,
        c.phone,
        c.id_number,
        c.date_of_birth,
        c.kyc_verified ? 'true' : 'false',
        c.status,
        toIso(c.created_at),
      ])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="drawmaster_customers.csv"');
    res.send(csv);
  })
);

app.post(
  '/api/customers/import',
  requireAuth,
  requireRole('admin'),
  (req, res, next) => {
    memoryUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'CSV file is required' });
        return;
      }
      next();
    });
  },
  asyncHandler(async (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'CSV file is required' });
      return;
    }

    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) {
      res.status(400).json({ error: 'Spreadsheet has no sheets' });
      return;
    }
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });

    const importSummary = await withTransaction(async (client) => {
      let importedRows = 0;
      let skippedRows = 0;
      const errors: string[] = [];
      const now = new Date().toISOString();

      for (let i = 0; i < rows.length; i += 1) {
        const norm: Record<string, string> = {};
        for (const [k, v] of Object.entries(rows[i])) {
          norm[k.toLowerCase().replace(/[^a-z0-9]/g, '')] = String(v ?? '').trim();
        }
        const fullName = norm.fullname || norm.name || '';
        const email = (norm.email || '').toLowerCase();
        const phone = norm.phone || norm.mobile || '';
        const idNumber = norm.idnumber || norm.id || '';
        const dob = norm.dateofbirth || norm.dob || '';
        const kyc = ['true', '1', 'yes', 'verified'].includes((norm.kycverified || norm.kyc || '').toLowerCase());

        if (!fullName || !email) {
          skippedRows += 1;
          if (errors.length < 10) errors.push(`Row ${i + 2}: missing fullName or email`);
          continue;
        }
        if (await queryOne('SELECT 1 FROM customers WHERE LOWER(email) = LOWER($1)', [email], client)) {
          skippedRows += 1;
          if (errors.length < 10) errors.push(`Row ${i + 2}: duplicate email ${email}`);
          continue;
        }

        const code = await nextCustomerCode(client);
        const ins = await query(
          `INSERT INTO customers (id, customer_code, full_name, email, phone, id_number, date_of_birth, kyc_verified, status, created_at)
           VALUES ($1, $2, $3, LOWER($4), $5, $6, $7, $8, 'active', $9)
           ON CONFLICT (email) DO NOTHING`,
          [crypto.randomUUID(), code, fullName, email, phone, idNumber, dob, kyc, now],
          client
        );
        if ((ins.rowCount || 0) > 0) {
          importedRows += 1;
        } else {
          skippedRows += 1;
          if (errors.length < 10) errors.push(`Row ${i + 2}: duplicate email ${email}`);
        }
      }

      await recordAudit(
        req.user!,
        'customers.imported',
        `Imported ${importedRows}/${rows.length} customer(s)`,
        client
      );
      return { importedRows, skippedRows, totalRows: rows.length, errors };
    });

    res.json(importSummary);
  })
);

app.get(
  '/api/customer/overview',
  requireAuth,
  requireRole('customer'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const customerRow = await queryOne<Record<string, unknown>>(
      'SELECT * FROM customers WHERE user_id = $1',
      [req.user!.id]
    );
    if (!customerRow) {
      res.status(404).json({ error: 'Customer profile not found' });
      return;
    }

    const customerId = String(customerRow.id);
    const [drawsRes, myEntrantsRes, publicWinnersRes] = await Promise.all([
      query<Record<string, unknown>>(
        `SELECT * FROM draws
         WHERE status != 'archived'
         ORDER BY CASE status
           WHEN 'active' THEN 0
           WHEN 'upcoming' THEN 1
           WHEN 'draft' THEN 2
           WHEN 'paused' THEN 3
           WHEN 'completed' THEN 4
           ELSE 5
         END ASC, created_at DESC`
      ),
      query<Record<string, unknown>>(
        `SELECT e.*, d.title AS draw_title, d.campaign_code, d.start_date, d.close_date, d.draw_date, d.status AS draw_status
         FROM entrants e
         JOIN draws d ON d.id = e.draw_id
         WHERE e.customer_id = $1
         ORDER BY e.created_at DESC`,
        [customerId]
      ),
      query<Record<string, unknown>>(
        `SELECT w.*, d.title AS draw_title, d.campaign_code, d.start_date, d.close_date
         FROM winners w
         JOIN draws d ON d.id = w.draw_id
         WHERE w.approval_status = 'approved'
         ORDER BY w.approved_at DESC LIMIT 25`
      ),
    ]);

    const entrantByDraw = new Map(myEntrantsRes.rows.map((e) => [String(e.draw_id), e]));
    const drawDtos = await Promise.all(drawsRes.rows.map((d) => buildDrawDto(d)));

    const promotions = drawDtos.map((dto) => {
      const entry = entrantByDraw.get(dto.id);
      return {
        ...dto,
        myEntry: entry
          ? {
              id: String(entry.id),
              externalRef: String(entry.external_ref),
              ticketCount: Number(entry.ticket_count),
              eligible: Boolean(entry.eligible),
            }
          : null,
      };
    });

    const entrantIds = myEntrantsRes.rows.map((e) => String(e.id));
    const winningEntrantSet = new Set<string>();
    if (entrantIds.length > 0) {
      const winRes = await query<{ entrant_id: string }>(
        "SELECT DISTINCT entrant_id FROM winners WHERE approval_status = 'approved' AND entrant_id = ANY($1::text[])",
        [entrantIds]
      );
      for (const w of winRes.rows) winningEntrantSet.add(w.entrant_id);
    }

    const myEntries = myEntrantsRes.rows.map((e) => ({
      id: String(e.id),
      drawId: String(e.draw_id),
      drawTitle: String(e.draw_title),
      campaignCode: String(e.campaign_code),
      cycleLabel: formatCycleLabel(toIso(e.start_date), toIso(e.close_date)),
      externalRef: String(e.external_ref),
      ticketCount: Number(e.ticket_count),
      eligible: Boolean(e.eligible),
      drawDate: toIso(e.draw_date),
      drawStatus: String(e.draw_status),
      isWinner: winningEntrantSet.has(String(e.id)),
    }));

    const publicResults = publicWinnersRes.rows.map((w) => ({
      id: String(w.id),
      drawTitle: String(w.draw_title),
      campaignCode: String(w.campaign_code),
      cycleLabel: formatCycleLabel(toIso(w.start_date), toIso(w.close_date)),
      prizeTitle: String(w.prize_title),
      prizeValue: String(w.prize_value),
      winnerDisplay: maskWinnerName(String(w.entrant_name)),
      entrantRef: String(w.entrant_ref),
      finalizedAt: toIso(w.approved_at || w.selected_at),
      auditReceiptHash: String(w.audit_receipt_hash),
    }));

    res.json({
      customer: {
        id: customerId,
        customerCode: String(customerRow.customer_code),
        fullName: String(customerRow.full_name),
        email: String(customerRow.email),
        phone: String(customerRow.phone || ''),
        idNumber: String(customerRow.id_number || ''),
        dateOfBirth: String(customerRow.date_of_birth || ''),
        kycVerified: Boolean(customerRow.kyc_verified),
        status: String(customerRow.status),
        termsAcceptedAt: toNullableIso(customerRow.terms_accepted_at),
        privacyAcceptedAt: toNullableIso(customerRow.privacy_accepted_at),
        marketingConsent: Boolean(customerRow.marketing_consent),
      },
      promotions,
      myEntries,
      publicResults,
    });
  })
);

app.post(
  '/api/customer/draws/:id/enter',
  requireAuth,
  requireRole('customer'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const ticketCount = Math.min(100, Math.max(1, Math.floor(Number(req.body?.ticketCount) || 1)));
    const punterName = String(req.body?.fullName || '').trim();
    const punterPhone = String(req.body?.phone || '').trim();

    const entry = await withTransaction(async (client) => {
      const customer = await queryOne<Record<string, unknown>>(
        'SELECT * FROM customers WHERE user_id = $1 FOR UPDATE',
        [req.user!.id],
        client
      );
      if (!customer) {
        throw new DatabaseError(404, 'Customer profile not found', 'NOT_FOUND');
      }
      if (String(customer.status) !== 'active') {
        throw new DatabaseError(403, 'Suspended customer accounts cannot enter promotional draws.', 'CUSTOMER_SUSPENDED');
      }
      const draw = await queryOne<Record<string, unknown>>(
        'SELECT * FROM draws WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!draw || ['completed', 'archived', 'paused'].includes(String(draw.status))) {
        throw new DatabaseError(400, 'This promotional draw is not currently open for entries.', 'DRAW_NOT_ACTIVE');
      }

      if (punterName && String(customer.full_name).startsWith('Punter (')) {
        await query('UPDATE customers SET full_name = $1 WHERE id = $2', [punterName, String(customer.id)], client);
        await query('UPDATE users SET full_name = $1 WHERE id = $2', [punterName, req.user!.id], client);
      }
      if (punterPhone) {
        await query('UPDATE customers SET phone = $1 WHERE id = $2', [punterPhone, String(customer.id)], client);
      }

      const existing = await queryOne<{ id: string; external_ref: string; ticket_count: number }>(
        'SELECT id, external_ref, ticket_count FROM entrants WHERE draw_id = $1 AND customer_id = $2',
        [req.params.id, String(customer.id)],
        client
      );

      if (existing) {
        const finalCount = Number(existing.ticket_count || 0) + ticketCount;
        await query('UPDATE entrants SET ticket_count = $1 WHERE id = $2', [finalCount, existing.id], client);
        await recordAudit(
          req.user!,
          'customer.entered_draw',
          `Customer ${customer.customer_code} added ${ticketCount} ticket(s) for ${draw.campaign_code} (${existing.external_ref})`,
          client
        );
        return { id: existing.id, externalRef: existing.external_ref, ticketCount: finalCount };
      }

      const entryId = crypto.randomUUID();
      const externalRef = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const now = new Date().toISOString();

      await query(
        `INSERT INTO entrants (id, draw_id, customer_id, external_ref, full_name, email, phone, ticket_count, eligible, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)
         ON CONFLICT DO NOTHING`,
        [
          entryId,
          req.params.id,
          String(customer.id),
          externalRef,
          punterName || String(customer.full_name),
          String(customer.email),
          punterPhone || String(customer.phone || ''),
          ticketCount,
          now,
        ],
        client
      );

      await recordAudit(
        req.user!,
        'customer.entered_draw',
        `Customer ${customer.customer_code} purchased ${ticketCount} ticket(s) for ${draw.campaign_code} (${externalRef})`,
        client
      );

      return { id: entryId, externalRef, ticketCount };
    });

    res.json({ entry });
  })
);

app.patch(
  '/api/customer/profile',
  requireAuth,
  requireRole('customer'),
  asyncHandler(async (req: AuthedRequest, res) => {
    await withTransaction(async (client) => {
      const customer = await queryOne<Record<string, unknown>>(
        'SELECT * FROM customers WHERE user_id = $1 FOR UPDATE',
        [req.user!.id],
        client
      );
      if (!customer) {
        throw new DatabaseError(404, 'Customer profile not found', 'NOT_FOUND');
      }
      const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : String(customer.phone || '');
      const marketingConsent =
        req.body?.marketingConsent !== undefined
          ? Boolean(req.body.marketingConsent)
          : Boolean(customer.marketing_consent);

      await query(
        'UPDATE customers SET phone = $1, marketing_consent = $2 WHERE id = $3',
        [phone, marketingConsent, String(customer.id)],
        client
      );
      await recordAudit(
        req.user!,
        'customer.profile_updated',
        `Updated preferences for ${customer.customer_code}`,
        client
      );
    });
    res.json({ ok: true });
  })
);

app.get(
  '/api/customer/data-export',
  requireAuth,
  requireRole('customer'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const customer = await queryOne<Record<string, unknown>>(
      'SELECT * FROM customers WHERE user_id = $1',
      [req.user!.id]
    );
    if (!customer) {
      res.status(404).json({ error: 'Customer profile not found' });
      return;
    }
    const entriesRes = await query('SELECT * FROM entrants WHERE customer_id = $1', [String(customer.id)]);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="my_drawmaster_personal_data.json"');
    res.send(
      JSON.stringify({ exportedAt: new Date().toISOString(), customer, entries: entriesRes.rows }, null, 2)
    );
  })
);

// ==================== REPORTS, HISTORY & AUDIT ====================

async function computeReportsSummary() {
  const [drawsRes, custTotals, winnerTotals, recentWinnerRes] = await Promise.all([
    query<Record<string, unknown>>('SELECT * FROM draws'),
    queryOne<{ totalcustomers: string; verifiedcustomers: string }>(
      `SELECT COUNT(*)::text AS totalcustomers,
              COALESCE(SUM(CASE WHEN kyc_verified THEN 1 ELSE 0 END), 0)::text AS verifiedcustomers
       FROM customers`
    ),
    queryOne<{ finalizedwinners: string; pendingwinners: string }>(
      `SELECT COALESCE(SUM(CASE WHEN approval_status = 'approved' THEN 1 ELSE 0 END), 0)::text AS finalizedwinners,
              COALESCE(SUM(CASE WHEN approval_status = 'pending_approval' THEN 1 ELSE 0 END), 0)::text AS pendingwinners
       FROM winners`
    ),
    query<Record<string, unknown>>(
      `SELECT w.*, d.title AS draw_title, d.campaign_code
       FROM winners w
       JOIN draws d ON d.id = w.draw_id
       WHERE w.approval_status = 'approved'
       ORDER BY w.approved_at DESC LIMIT 50`
    ),
  ]);

  const draws = await Promise.all(drawsRes.rows.map((r) => buildDrawDto(r)));

  const totals = {
    totalDraws: draws.length,
    activeDraws: draws.filter((d) => d.status === 'active').length,
    archivedDraws: draws.filter((d) => d.status === 'archived').length,
    totalCustomers: Number(custTotals?.totalcustomers || 0),
    verifiedCustomers: Number(custTotals?.verifiedcustomers || 0),
    eligibleEntrants: draws.reduce((s, d) => s + d.eligibleEntrants, 0),
    eligibleTickets: draws.reduce((s, d) => s + d.eligibleTickets, 0),
    finalizedWinners: Number(winnerTotals?.finalizedwinners || 0),
    pendingWinners: Number(winnerTotals?.pendingwinners || 0),
  };

  const typeMap = new Map<
    string,
    { drawType: string; drawCount: number; totalEntrants: number; eligibleTickets: number; finalizedWinners: number }
  >();
  const cycleMap = new Map<
    string,
    { cycleLabel: string; drawCount: number; totalEntrants: number; eligibleTickets: number }
  >();

  for (const d of draws) {
    const t = typeMap.get(d.drawType) || {
      drawType: d.drawType,
      drawCount: 0,
      totalEntrants: 0,
      eligibleTickets: 0,
      finalizedWinners: 0,
    };
    t.drawCount += 1;
    t.totalEntrants += d.totalEntrants;
    t.eligibleTickets += d.eligibleTickets;
    t.finalizedWinners += d.approvedWinnersCount;
    typeMap.set(d.drawType, t);

    const c = cycleMap.get(d.cycleLabel) || {
      cycleLabel: d.cycleLabel,
      drawCount: 0,
      totalEntrants: 0,
      eligibleTickets: 0,
    };
    c.drawCount += 1;
    c.totalEntrants += d.totalEntrants;
    c.eligibleTickets += d.eligibleTickets;
    cycleMap.set(d.cycleLabel, c);
  }

  const recentWinners = recentWinnerRes.rows.map((w) => ({
    drawTitle: String(w.draw_title),
    campaignCode: String(w.campaign_code),
    prizeTitle: String(w.prize_title),
    prizeValue: String(w.prize_value),
    winnerName: String(w.entrant_name),
    entrantRef: String(w.entrant_ref),
    approvedAt: toIso(w.approved_at || w.selected_at),
    auditReceiptHash: String(w.audit_receipt_hash),
  }));

  return {
    totals,
    byDrawType: Array.from(typeMap.values()),
    byCycle: Array.from(cycleMap.values()),
    recentWinners,
  };
}

app.get(
  '/api/reports/summary',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    res.json(await computeReportsSummary());
  })
);

app.get(
  '/api/reports/export',
  requireAuth,
  requireRole('admin', 'editor'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const format = String(req.query.format || 'csv').toLowerCase();
    const summary = await computeReportsSummary();

    if (req.user) {
      await recordAudit(
        req.user,
        'report.compliance_exported',
        `Exported compliance report (${format.toUpperCase()})`
      );
    }

    if (format === 'pdf') {
      const pdf = await buildComplianceReportPdf(summary);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="drawmaster_compliance_report.pdf"');
      res.send(pdf);
      return;
    }

    const csv = toCsv(
      ['Section', 'Label', 'Draws', 'Entrants', 'EligibleTickets', 'FinalizedWinners'],
      [
        ...summary.byDrawType.map((r) => ['DrawType', r.drawType, r.drawCount, r.totalEntrants, r.eligibleTickets, r.finalizedWinners]),
        ...summary.byCycle.map((r) => ['Cycle', r.cycleLabel, r.drawCount, r.totalEntrants, r.eligibleTickets, '']),
      ]
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="drawmaster_compliance_report.csv"');
    res.send(csv);
  })
);

app.get(
  '/api/history',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>(
      "SELECT * FROM draws WHERE status IN ('completed', 'archived') ORDER BY draw_date DESC"
    );

    const history = await Promise.all(
      rowsRes.rows.map(async (r) => {
        const dto = await buildDrawDto(r);
        const winnersRes = await query<Record<string, unknown>>(
          "SELECT * FROM winners WHERE draw_id = $1 AND approval_status = 'approved' ORDER BY approved_at DESC",
          [dto.id]
        );
        const winners = winnersRes.rows.map((w) => ({
          id: String(w.id),
          winnerName: String(w.entrant_name),
          entrantRef: String(w.entrant_ref),
          prizeTitle: String(w.prize_title),
          prizeValue: String(w.prize_value),
          approvedAt: toIso(w.approved_at || w.selected_at),
          auditReceiptHash: String(w.audit_receipt_hash),
        }));
        return { ...dto, approvedWinners: winners };
      })
    );

    res.json({ history });
  })
);

app.get(
  '/api/audit-logs',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (req, res) => {
    const action = String(req.query.action || 'all');
    const limit = Math.min(500, Math.max(10, Number(req.query.limit || 150) || 150));

    const rowsRes =
      action && action !== 'all'
        ? await query<Record<string, unknown>>(
            'SELECT * FROM audit_logs WHERE action = $1 ORDER BY created_at DESC LIMIT $2',
            [action, limit]
          )
        : await query<Record<string, unknown>>('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1', [limit]);

    res.json({
      logs: rowsRes.rows.map((l) => ({
        id: String(l.id),
        actorUserId: String(l.actor_user_id),
        actorEmail: String(l.actor_email),
        actorRole: String(l.actor_role),
        action: String(l.action),
        summary: String(l.summary),
        createdAt: toIso(l.created_at),
      })),
    });
  })
);

app.get(
  '/api/audit-logs/export',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>('SELECT * FROM audit_logs ORDER BY created_at DESC');
    const csv = toCsv(
      ['id', 'createdAt', 'actorEmail', 'actorRole', 'action', 'summary'],
      rowsRes.rows.map((l) => [l.id, toIso(l.created_at), l.actor_email, l.actor_role, l.action, l.summary])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="drawmaster_audit_logs.csv"');
    res.send(csv);
  })
);

// ==================== SETTINGS, USERS & BACKUPS ====================

app.get(
  '/api/settings',
  requireAuth,
  requireRole('admin', 'editor', 'viewer'),
  asyncHandler(async (_req, res) => {
    res.json({ settings: await getSettings() });
  })
);

app.patch(
  '/api/settings',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const requireDualApproval = Boolean(req.body?.requireDualApproval);
    const cycleReminderDays = Math.max(1, Math.min(90, Number(req.body?.cycleReminderDays || 14) || 14));

    const settings = await withTransaction(async (client) => {
      await query(
        `INSERT INTO settings (key, value) VALUES ('requireDualApproval', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [requireDualApproval ? 'true' : 'false'],
        client
      );
      await query(
        `INSERT INTO settings (key, value) VALUES ('cycleReminderDays', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [String(cycleReminderDays)],
        client
      );
      await recordAudit(
        req.user!,
        'settings.updated',
        `Updated settings (requireDualApproval=${requireDualApproval}, cycleReminderDays=${cycleReminderDays})`,
        client
      );
      return getSettings(client);
    });

    res.json({ settings });
  })
);

app.get(
  '/api/users',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>(
      "SELECT id, full_name, email, role, is_active, created_at FROM users WHERE role != 'customer' ORDER BY created_at ASC"
    );

    res.json({
      users: rowsRes.rows.map((u) => ({
        id: String(u.id),
        fullName: String(u.full_name),
        email: String(u.email),
        role: String(u.role),
        isActive: Boolean(u.is_active),
        createdAt: toIso(u.created_at),
      })),
    });
  })
);

app.post(
  '/api/users',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const allowedRoles = req.user?.role === 'sadmin' ? ['sadmin', 'admin', 'editor', 'viewer'] : ['admin', 'editor', 'viewer'];
    const role = allowedRoles.includes(String(req.body?.role)) ? String(req.body.role) : 'editor';

    if (!fullName || !email || password.length < 8) {
      res.status(400).json({ error: 'Name, valid email, and password (min 8 chars) are required.' });
      return;
    }

    const user = await withTransaction(async (client) => {
      if (await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email], client)) {
        throw new DatabaseError(409, 'A user with this email already exists.', 'DUPLICATE_EMAIL');
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await query(
        'INSERT INTO users (id, full_name, email, password_hash, role, is_active, created_at) VALUES ($1, $2, LOWER($3), $4, $5, TRUE, $6)',
        [id, fullName, email, hashPassword(password), role, now],
        client
      );
      await recordAudit(req.user!, 'user.created', `Created staff account ${email} (${role})`, client);
      return { id, fullName, email, role, isActive: true, createdAt: now };
    });

    res.json({ user });
  })
);

app.patch(
  '/api/users/:id',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const allowedRoles = req.user?.role === 'sadmin' ? ['sadmin', 'admin', 'editor', 'viewer'] : ['admin', 'editor', 'viewer'];
    await withTransaction(async (client) => {
      const row = await queryOne<Record<string, unknown>>(
        'SELECT * FROM users WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!row) {
        throw new DatabaseError(404, 'User not found', 'NOT_FOUND');
      }
      if (req.body?.role && allowedRoles.includes(String(req.body.role))) {
        await query('UPDATE users SET role = $1 WHERE id = $2', [String(req.body.role), req.params.id], client);
        await recordAudit(req.user!, 'user.role_changed', `Changed role for ${row.email} to ${req.body.role}`, client);
      }
      if (req.body?.isActive !== undefined) {
        const active = Boolean(req.body.isActive);
        await query('UPDATE users SET is_active = $1 WHERE id = $2', [active, req.params.id], client);
        await recordAudit(
          req.user!,
          'user.status_changed',
          `${active ? 'Reactivated' : 'Deactivated'} user ${row.email}`,
          client
        );
      }
    });
    res.json({ ok: true });
  })
);

app.post(
  '/api/users/:id/reset-token',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const result = await withTransaction(async (client) => {
      const userRow = await queryOne<{ id: string; email: string; role: string }>(
        'SELECT id, email, role FROM users WHERE id = $1 FOR UPDATE',
        [req.params.id],
        client
      );
      if (!userRow) {
        throw new DatabaseError(404, 'User not found', 'NOT_FOUND');
      }
      if (userRow.role === 'sadmin' && req.user!.role !== 'sadmin') {
        throw new DatabaseError(403, 'Only SAdmin can issue a reset token for an SAdmin account.', 'FORBIDDEN');
      }
      const rawToken = crypto.randomBytes(8).toString('hex').toUpperCase();
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

      await query(
        'UPDATE password_reset_tokens SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL',
        [now.toISOString(), userRow.id],
        client
      );
      await query(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), userRow.id, tokenHash, expiresAt, now.toISOString()],
        client
      );
      await recordAudit(
        req.user!,
        'user.reset_token_issued',
        `Issued password reset token for ${userRow.email} (expires ${expiresAt})`,
        client
      );
      return { email: userRow.email, token: rawToken, expiresAt };
    });

    res.json(result);
  })
);

app.get(
  '/api/backups',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const rowsRes = await query<Record<string, unknown>>('SELECT * FROM backups ORDER BY created_at DESC');
    res.json({
      backups: rowsRes.rows.map((b) => ({
        id: String(b.id),
        filename: String(b.filename),
        backupType: String(b.backup_type),
        sizeBytes: Number(b.size_bytes),
        sha256: String(b.sha256),
        createdAt: toIso(b.created_at),
      })),
    });
  })
);

app.post(
  '/api/backups',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req: AuthedRequest, res) => {
    const backup = await createDatabaseBackup('manual');
    await recordAudit(req.user!, 'backup.created', `Created manual PostgreSQL backup ${backup.filename}`);
    res.json({ backup });
  })
);

app.get(
  '/api/backups/:id/download',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const row = await queryOne<Record<string, unknown>>('SELECT * FROM backups WHERE id = $1', [req.params.id]);
    if (!row) {
      res.status(404).json({ error: 'Backup not found' });
      return;
    }
    const safeName = path.basename(String(row.filename));
    const filePath = path.resolve(BACKUPS_DIR, safeName);
    if (!filePath.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Backup file missing from storage' });
      return;
    }
    res.download(filePath, safeName);
  })
);


app.post(
  '/api/backups/restore',
  requireAuth,
  requireRole('admin'),
  (req, res, next) => {
    memoryUpload.single('backup')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Backup JSON file is required.' });
        return;
      }
      next();
    });
  },
  asyncHandler(async (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Backup JSON file is required.' });
      return;
    }

    let parsed: {
      sha256?: string;
      version?: number;
      engine?: string;
      createdAt?: string;
      backupType?: string;
      tables?: Record<string, Array<Record<string, unknown>>>;
    };
    try {
      parsed = JSON.parse(req.file.buffer.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Invalid JSON backup file.' });
      return;
    }

    if (!parsed?.tables || !parsed.sha256) {
      res.status(400).json({ error: 'Backup file is missing required checksum or tables payload.' });
      return;
    }

    const payloadCandidate: Record<string, unknown> = {
      version: parsed.version,
      ...(parsed.engine ? { engine: parsed.engine } : {}),
      createdAt: parsed.createdAt,
      backupType: parsed.backupType,
      tables: parsed.tables,
    };

    const computed = crypto.createHash('sha256').update(JSON.stringify(payloadCandidate, null, 2)).digest('hex');
    if (computed !== parsed.sha256) {
      res.status(400).json({ error: 'Backup SHA-256 checksum verification failed.' });
      return;
    }

    const safetyBackup = await createDatabaseBackup('pre-restore');

    await withTransaction(async (client) => {
      const currentSession = req.authToken
        ? await queryOne<{ token: string; user_id: string; created_at: Date | string; expires_at: Date | string }>(
            'SELECT token, user_id, created_at, expires_at FROM sessions WHERE token = $1',
            [req.authToken],
            client
          )
        : null;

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

      if (currentSession) {
        const restoredUser = await queryOne(
          'SELECT id FROM users WHERE id = $1',
          [currentSession.user_id],
          client
        );
        if (restoredUser) {
          await query(
            'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4) ON CONFLICT (token) DO NOTHING',
            [currentSession.token, currentSession.user_id, toIso(currentSession.created_at), toIso(currentSession.expires_at)],
            client
          );
        }
      }

      await ensureDefaultSettings(client);
      await recordAudit(
        req.user!,
        'backup.restored',
        `Restored PostgreSQL database from uploaded snapshot (safety backup: ${safetyBackup.filename})`,
        client
      );
    });

    res.json({ safetyBackup });
  })
);

// ==================== GLOBAL SAFE ERROR HANDLER ====================

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const dbErr = err instanceof DatabaseError ? err : translateDbError(err);
  if (dbErr.status === 503) {
    console.warn('[PostgreSQL Unavailable]', dbErr.message);
  } else if (dbErr.status >= 500) {
    console.error('[Server Error]', dbErr.message);
  }
  if (!res.headersSent) {
    res.status(dbErr.status).json({ error: dbErr.message });
  }
});

// ==================== VITE / STATIC SERVING ====================

let pgBootPromise: Promise<void> | null = null;
let pgLayerInitialized = false;

async function initializePostgresLayer() {
  try {
    const localPg = await ensureLocalPostgresReady();
    const hasExplicitRemoteDb =
      Boolean(process.env.DATABASE_URL?.trim()) ||
      Boolean(
        process.env.PGHOST?.trim() &&
          !['localhost', '127.0.0.1', '::1'].includes(process.env.PGHOST.trim().toLowerCase())
      );

    if (!localPg.isLocalManaged && !hasExplicitRemoteDb) {
      activateMockPool();
      const res = await runMigrations();
      await ensureEnvAdminBootstrapped();
      await checkDatabaseHealth();
      pgLayerInitialized = true;
      console.log(
        `[PostgreSQL Mock] Ready on "${res.database}" (${res.totalApplied} migration(s) active).`
      );
    } else {
      const res = await runMigrations();
      if (localPg.isLocalManaged && localPg.freshlyInitialized) {
        await restoreLocalStateMirrorIfFresh();
      }
      await ensureEnvAdminBootstrapped();
      await checkDatabaseHealth();
      pgLayerInitialized = true;
      console.log(
        `[PostgreSQL] Ready on database "${res.database}" (${res.totalApplied} migration(s) applied).`
      );
    }
  } catch (err) {
    const dbErr = translateDbError(err);
    console.warn(`[PostgreSQL] Connection unavailable (${dbErr.message}) — falling back to in-memory mock database.`);
    activateMockPool();
    await runMigrations();
    await ensureEnvAdminBootstrapped().catch(() => {});
    await checkDatabaseHealth();
    pgLayerInitialized = true;
  }
  startDatabaseMonitor(30000);
}

function ensurePostgresInitialized(): Promise<void> {
  if (pgLayerInitialized) {
    return Promise.resolve();
  }
  if (!pgBootPromise) {
    pgBootPromise = initializePostgresLayer().finally(() => {
      pgBootPromise = null;
    });
  }
  return pgBootPromise;
}

async function startServer() {
  void ensurePostgresInitialized();
  const recoveryTimer = setInterval(() => {
    if (!pgLayerInitialized && !pgBootPromise) {
      void ensurePostgresInitialized();
    }
  }, 15000);
  recoveryTimer.unref();

  app.use('/api', async (req, res, next) => {
    if (!pgLayerInitialized) {
      await ensurePostgresInitialized();
    }
    if (
      (isUsingLocalManagedPostgres() || isUsingMockPool()) &&
      ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method.toUpperCase())
    ) {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          scheduleLocalStateMirrorSave();
        }
      });
    }
    next();
  });

  const port = Number(process.env.PORT || 3000);
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`DRAWMASTER listening on http://0.0.0.0:${port}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await flushLocalStateMirror().catch(() => {});
      await closePool();
      await stopLocalPostgres().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
