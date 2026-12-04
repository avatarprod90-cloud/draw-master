import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DATA_DIR, DatabaseError, resolvePostgresSettings } from './db.ts';

const IS_ROOT_PROCESS = typeof process.getuid === 'function' && process.getuid() === 0;
const LOCAL_PG_BASE = IS_ROOT_PROCESS ? '/var/lib/drawmaster-pg' : path.join(DATA_DIR, 'pg-local');
const PGDATA_DIR = path.join(LOCAL_PG_BASE, 'pgdata');
const PGLOGS_DIR = path.join(LOCAL_PG_BASE, 'pglogs');
const PGLOG_FILE = path.join(PGLOGS_DIR, 'postgresql.log');

export interface LocalPostgresStatus {
  isLocalManaged: boolean;
  freshlyInitialized: boolean;
}

let ensurePromise: Promise<LocalPostgresStatus> | null = null;

function isLocalHostname(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

export function isUsingLocalManagedPostgres(): boolean {
  if (process.env.DATABASE_URL?.trim()) return false;
  const settings = resolvePostgresSettings();
  return isLocalHostname(settings.host);
}

function isPortListening(host: string, port: number, timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: host === 'localhost' ? '127.0.0.1' : host, port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function findPostgresBinDir(): string | null {
  const baseDir = '/usr/lib/postgresql';
  if (!fs.existsSync(baseDir)) return null;
  const versions = fs
    .readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => Number(b) - Number(a));
  for (const ver of versions) {
    const binDir = path.join(baseDir, ver, 'bin');
    if (fs.existsSync(path.join(binDir, 'pg_ctl')) && fs.existsSync(path.join(binDir, 'initdb'))) {
      return binDir;
    }
  }
  return null;
}

function runProcess(
  cmd: string,
  args: string[],
  opts: { uid?: number; gid?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      uid: opts.uid,
      gid: opts.gid,
      env: opts.env || process.env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.once('error', reject);
    child.once('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function resolveNonRootIds(): Promise<{ uid?: number; gid?: number }> {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) {
    return {};
  }
  for (const candidate of ['appuser', 'postgres']) {
    try {
      const uidRes = await runProcess('id', ['-u', candidate]);
      const gidRes = await runProcess('id', ['-g', candidate]);
      if (uidRes.code === 0 && gidRes.code === 0) {
        const uid = Number(uidRes.stdout.trim());
        const gid = Number(gidRes.stdout.trim());
        if (Number.isInteger(uid) && uid > 0 && Number.isInteger(gid) && gid > 0) {
          return { uid, gid };
        }
      }
    } catch {
      // try next candidate
    }
  }
  return { uid: 1000, gid: 1000 };
}

function chownRecursiveSync(targetDir: string, uid: number, gid: number) {
  fs.chownSync(targetDir, uid, gid);
  for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    const full = path.join(targetDir, entry.name);
    try {
      fs.chownSync(full, uid, gid);
      if (entry.isDirectory()) {
        chownRecursiveSync(full, uid, gid);
      }
    } catch {
      // ignore unreadable special files
    }
  }
}

function securePgDataPermissionsSync(targetDir: string) {
  fs.chmodSync(targetDir, 0o700);
  for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    const full = path.join(targetDir, entry.name);
    try {
      if (entry.isDirectory()) {
        fs.chmodSync(full, 0o700);
        securePgDataPermissionsSync(full);
      } else if (entry.isFile()) {
        fs.chmodSync(full, 0o600);
      }
    } catch {
      // ignore special socket/symlink entries
    }
  }
}

const REQUIRED_PGDATA_SUBDIRS = [
  'base',
  'global',
  'pg_commit_ts',
  'pg_dynshmem',
  'pg_logical',
  'pg_logical/mappings',
  'pg_logical/snapshots',
  'pg_multixact',
  'pg_multixact/members',
  'pg_multixact/offsets',
  'pg_notify',
  'pg_replslot',
  'pg_serial',
  'pg_snapshots',
  'pg_stat',
  'pg_stat_tmp',
  'pg_subtrans',
  'pg_tblspc',
  'pg_twophase',
  'pg_wal',
  'pg_wal/archive_status',
  'pg_xact',
];

function ensureStandardClusterDirectoriesSync(pgDataDir: string) {
  for (const rel of REQUIRED_PGDATA_SUBDIRS) {
    const full = path.join(pgDataDir, rel);
    if (!fs.existsSync(full)) {
      fs.mkdirSync(full, { recursive: true, mode: 0o700 });
    }
  }
}

function removeStaleRuntimeFilesSync(pgDataDir: string) {
  for (const entry of fs.readdirSync(pgDataDir, { withFileTypes: true })) {
    if (entry.name === 'postmaster.pid' || entry.name.startsWith('.s.PGSQL.')) {
      try {
        fs.unlinkSync(path.join(pgDataDir, entry.name));
      } catch {
        // ignore if already removed
      }
    }
  }
}

function readLogTail(filePath: string, maxLines = 15): string {
  try {
    if (!fs.existsSync(filePath)) return '';
    const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/);
    return lines.slice(-maxLines).join('\n');
  } catch {
    return '';
  }
}

async function startLocalPostgresInternal(): Promise<LocalPostgresStatus> {
  if (process.env.DATABASE_URL?.trim()) {
    return { isLocalManaged: false, freshlyInitialized: false };
  }
  const settings = resolvePostgresSettings();
  if (!isLocalHostname(settings.host)) {
    return { isLocalManaged: false, freshlyInitialized: false };
  }

  if (await isPortListening(settings.host, settings.port)) {
    return { isLocalManaged: true, freshlyInitialized: false };
  }

  let binDir = findPostgresBinDir();
  if (!binDir && typeof process.getuid === 'function' && process.getuid() === 0) {
    console.log('[PostgreSQL Local] Installing PostgreSQL server binaries...');
    await runProcess('apt-get', ['update', '-qq']);
    await runProcess('apt-get', ['install', '-y', '--no-install-recommends', 'postgresql'], {
      env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
    });
    binDir = findPostgresBinDir();
  }

  if (!binDir) {
    return { isLocalManaged: false, freshlyInitialized: false };
  }

  fs.mkdirSync(PGDATA_DIR, { recursive: true });
  fs.mkdirSync(PGLOGS_DIR, { recursive: true });

  const ids = await resolveNonRootIds();
  const versionFile = path.join(PGDATA_DIR, 'PG_VERSION');
  const hadExistingCluster = fs.existsSync(versionFile);
  if (hadExistingCluster) {
    ensureStandardClusterDirectoriesSync(PGDATA_DIR);
  }
  if (ids.uid !== undefined && ids.gid !== undefined) {
    chownRecursiveSync(PGDATA_DIR, ids.uid, ids.gid);
    chownRecursiveSync(PGLOGS_DIR, ids.uid, ids.gid);
  }
  securePgDataPermissionsSync(PGDATA_DIR);

  if (!hadExistingCluster) {
    console.log(`[PostgreSQL Local] Initializing dedicated local cluster in ${PGDATA_DIR}...`);
    const initRes = await runProcess(
      path.join(binDir, 'initdb'),
      ['-D', PGDATA_DIR, '-U', settings.user || 'postgres', '--auth=trust', '--encoding=UTF8'],
      ids
    );
    if (initRes.code !== 0) {
      throw new DatabaseError(
        503,
        'Local PostgreSQL cluster initialization failed.',
        'DB_UNAVAILABLE',
        new Error(initRes.stderr || initRes.stdout)
      );
    }
    securePgDataPermissionsSync(PGDATA_DIR);
  }

  const confPath = path.join(PGDATA_DIR, 'postgresql.conf');
  if (fs.existsSync(confPath)) {
    const conf = fs.readFileSync(confPath, 'utf8');
    if (!conf.includes('# DRAWMASTER_LOCAL_CONF')) {
      const additions = [
        '',
        '# DRAWMASTER_LOCAL_CONF',
        "listen_addresses = '127.0.0.1'",
        `port = ${settings.port}`,
        `unix_socket_directories = '${PGDATA_DIR}'`,
        '',
      ].join('\n');
      fs.appendFileSync(confPath, additions, 'utf8');
      if (ids.uid !== undefined && ids.gid !== undefined) {
        fs.chownSync(confPath, ids.uid, ids.gid);
      }
      fs.chmodSync(confPath, 0o600);
    }
  }

  const statusRes = await runProcess(
    path.join(binDir, 'pg_ctl'),
    ['-D', PGDATA_DIR, 'status'],
    ids
  );
  if (statusRes.code !== 0) {
    removeStaleRuntimeFilesSync(PGDATA_DIR);
  }

  console.log(`[PostgreSQL Local] Starting PostgreSQL cluster on 127.0.0.1:${settings.port}...`);
  const startRes = await runProcess(
    path.join(binDir, 'pg_ctl'),
    ['-D', PGDATA_DIR, '-l', PGLOG_FILE, '-w', 'start'],
    ids
  );
  if (startRes.code !== 0 && !(await isPortListening(settings.host, settings.port))) {
    const logTail = readLogTail(PGLOG_FILE);
    if (logTail) {
      console.error('[PostgreSQL Local] Recent log output:\n' + logTail);
    }
    throw new DatabaseError(
      503,
      'Local PostgreSQL server failed to start cleanly.',
      'DB_UNAVAILABLE',
      new Error(startRes.stderr || startRes.stdout || logTail)
    );
  }

  const readyBin = path.join(binDir, 'pg_isready');
  if (fs.existsSync(readyBin)) {
    for (let attempt = 0; attempt < 15; attempt++) {
      const readyRes = await runProcess(
        readyBin,
        ['-h', '127.0.0.1', '-p', String(settings.port), '-U', settings.user || 'postgres'],
        ids
      );
      if (readyRes.code === 0) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return { isLocalManaged: true, freshlyInitialized: !hadExistingCluster };
}

export async function ensureLocalPostgresReady(): Promise<LocalPostgresStatus> {
  if (!ensurePromise) {
    ensurePromise = startLocalPostgresInternal().finally(() => {
      ensurePromise = null;
    });
  }
  return ensurePromise;
}

export async function stopLocalPostgres(): Promise<void> {
  if (process.env.DATABASE_URL?.trim()) return;
  const settings = resolvePostgresSettings();
  if (!isLocalHostname(settings.host)) return;
  const binDir = findPostgresBinDir();
  if (!binDir || !fs.existsSync(path.join(PGDATA_DIR, 'postmaster.pid'))) return;
  const ids = await resolveNonRootIds();
  await runProcess(
    path.join(binDir, 'pg_ctl'),
    ['-D', PGDATA_DIR, '-m', 'fast', '-w', 'stop'],
    ids
  );
}
