// Kredensial, sesi login, dan catatan percobaan login yang gagal.
import type { CurrentUser, Role } from '../auth/permissions';

export interface Credentials {
  user: CurrentUser;
  isActive: boolean;
  passwordHash: string | null;
  mustChangePassword: boolean;
}

interface CredentialRow {
  id: string;
  email: string;
  display_name: string;
  role: Role;
  organ_id: string | null;
  is_active: number;
  password_hash: string | null;
  must_change_password: number;
}

const CREDENTIAL_COLUMNS = 'u.id, u.email, u.display_name, u.role, u.organ_id, u.is_active, u.password_hash, u.must_change_password';

function toCredentials(row: CredentialRow): Credentials {
  return {
    user: { id: row.id, email: row.email, displayName: row.display_name, role: row.role, organId: row.organ_id },
    isActive: row.is_active === 1,
    passwordHash: row.password_hash,
    mustChangePassword: row.must_change_password === 1,
  };
}

export async function findCredentialsByEmail(db: D1Database, email: string): Promise<Credentials | null> {
  const row = await db.prepare(`SELECT ${CREDENTIAL_COLUMNS} FROM users u WHERE u.email = ?`).bind(email).first<CredentialRow>();
  return row ? toCredentials(row) : null;
}

export async function findCredentialsById(db: D1Database, id: string): Promise<Credentials | null> {
  const row = await db.prepare(`SELECT ${CREDENTIAL_COLUMNS} FROM users u WHERE u.id = ?`).bind(id).first<CredentialRow>();
  return row ? toCredentials(row) : null;
}

/* ---------- Sesi ---------- */

export interface NewSession {
  tokenHash: string;
  userId: string;
  now: string;
  expiresAt: string;
  userAgent: string | null;
}

export interface ActiveSession {
  user: CurrentUser;
  mustChangePassword: boolean;
  lastSeenAt: string;
}

/** Sesi yang belum kedaluwarsa milik pengguna yang masih aktif. */
export async function findActiveSession(db: D1Database, tokenHash: string, now: string): Promise<ActiveSession | null> {
  const row = await db
    .prepare(
      `SELECT ${CREDENTIAL_COLUMNS}, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1 AND u.email IS NOT NULL`,
    )
    .bind(tokenHash, now)
    .first<CredentialRow & { last_seen_at: string }>();
  if (!row) return null;
  const credentials = toCredentials(row);
  return { user: credentials.user, mustChangePassword: credentials.mustChangePassword, lastSeenAt: row.last_seen_at };
}

export async function touchSession(db: D1Database, tokenHash: string, now: string, expiresAt: string) {
  await db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').bind(now, expiresAt, tokenHash).run();
}

export async function deleteSession(db: D1Database, tokenHash: string) {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

/** Cabut semua sesi pengguna, kecuali sesi yang sedang dipakai (kalau diberikan). */
export function deleteUserSessionsStatement(db: D1Database, userId: string, keepTokenHash: string | null = null) {
  return db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?').bind(userId, keepTokenHash);
}

export interface Audit {
  id: string;
  userId: string;
  action: string;
  details: Record<string, unknown> | null;
}

function auditStatement(db: D1Database, entityId: string, audit: Audit, now: string) {
  return db
    .prepare(
      `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, 'user', ?, ?, ?)`,
    )
    .bind(audit.id, audit.userId, audit.action, entityId, audit.details ? JSON.stringify(audit.details) : null, now);
}

/** Simpan sesi baru dan bersihkan sesi kedaluwarsa serta catatan gagal milik email ini. */
export async function startSession(db: D1Database, session: NewSession, failureKeyToClear: string, audit: Audit) {
  await db.batch([
    db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(session.tokenHash, session.userId, session.now, session.now, session.expiresAt, session.userAgent),
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(session.now),
    db.prepare('DELETE FROM login_failures WHERE key = ?').bind(failureKeyToClear),
    auditStatement(db, session.userId, audit, session.now),
  ]);
}

/** Ganti hash kata sandi dan cabut sesi lain pengguna itu dalam satu batch. */
export async function savePassword(
  db: D1Database,
  input: { userId: string; passwordHash: string; mustChange: boolean; now: string; keepTokenHash: string | null },
  audit: Audit | null,
) {
  await db.batch([
    db
      .prepare('UPDATE users SET password_hash = ?, must_change_password = ?, password_changed_at = ? WHERE id = ?')
      .bind(input.passwordHash, input.mustChange ? 1 : 0, input.now, input.userId),
    deleteUserSessionsStatement(db, input.userId, input.keepTokenHash),
    ...(audit ? [auditStatement(db, input.userId, audit, input.now)] : []),
  ]);
}

/** Hitung ulang hash dengan iterasi terbaru tanpa menyentuh sesi atau status wajib ganti. */
export async function rehashPassword(db: D1Database, userId: string, passwordHash: string) {
  await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, userId).run();
}

/* ---------- Percobaan login gagal ---------- */

/** Jumlah gagal per key sejak `since`, beserta waktu gagal terlama di jendela itu. */
export async function recentFailures(db: D1Database, keys: string[], since: string) {
  const { results } = await db
    .prepare(
      `SELECT key, COUNT(*) AS count, MIN(attempted_at) AS oldest
       FROM login_failures WHERE key IN (${keys.map(() => '?').join(', ')}) AND attempted_at > ?
       GROUP BY key`,
    )
    .bind(...keys, since)
    .all<{ key: string; count: number; oldest: string }>();
  return new Map(results.map(row => [row.key, row]));
}

export async function recordFailure(
  db: D1Database,
  entries: { id: string; key: string }[],
  now: string,
  purgeBefore: string,
  audit: Audit | null,
  auditUserId: string | null,
) {
  await db.batch([
    ...entries.map(entry => db.prepare('INSERT INTO login_failures (id, key, attempted_at) VALUES (?, ?, ?)').bind(entry.id, entry.key, now)),
    db.prepare('DELETE FROM login_failures WHERE attempted_at <= ?').bind(purgeBefore),
    ...(audit && auditUserId ? [auditStatement(db, auditUserId, audit, now)] : []),
  ]);
}
