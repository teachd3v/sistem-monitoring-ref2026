import type { CurrentUser, Role } from '../auth/permissions';

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: Role;
  organ_id: string | null;
}

export async function findActiveUserByEmail(db: D1Database, email: string): Promise<CurrentUser | null> {
  const row = await db
    .prepare('SELECT id, email, display_name, role, organ_id FROM users WHERE email = ? AND is_active = 1')
    .bind(email.toLowerCase())
    .first<UserRow>();
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    organId: row.organ_id,
  };
}

/** Pengguna seperti yang dilihat admin di halaman Pengguna. */
export interface ManagedUser {
  id: string;
  /** Kosong untuk akun hasil migrasi yang belum dipetakan ke email. */
  email: string | null;
  displayName: string;
  role: Role;
  organ: { id: string; name: string } | null;
  isActive: boolean;
  createdAt: string;
  /** Sudah punya kata sandi untuk login. */
  hasPassword: boolean;
  /** Masih memakai kata sandi sementara dari admin. */
  mustChangePassword: boolean;
  /** Penanda isi baris saat dibaca, untuk mendeteksi perubahan bersamaan. */
  version: string;
}

export interface UserFields {
  email: string | null;
  displayName: string;
  role: Role;
  organId: string | null;
  isActive: boolean;
}

interface ManagedUserRow {
  id: string;
  email: string | null;
  display_name: string;
  role: Role;
  organ_id: string | null;
  organ_name: string | null;
  is_active: number;
  created_at: string;
  has_password: number;
  must_change_password: number;
}

const SELECT_MANAGED = `
  SELECT u.id, u.email, u.display_name, u.role, u.organ_id, o.name AS organ_name, u.is_active, u.created_at,
         u.password_hash IS NOT NULL AS has_password, u.must_change_password
  FROM users u LEFT JOIN organs o ON o.id = u.organ_id`;

export function userVersion(fields: UserFields): string {
  return JSON.stringify([fields.email, fields.displayName, fields.role, fields.organId, fields.isActive]);
}

function toManaged(row: ManagedUserRow): ManagedUser {
  const fields: UserFields = {
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    organId: row.organ_id,
    isActive: row.is_active === 1,
  };
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    organ: row.organ_id ? { id: row.organ_id, name: row.organ_name ?? '' } : null,
    isActive: fields.isActive,
    createdAt: row.created_at,
    hasPassword: row.has_password === 1,
    mustChangePassword: row.must_change_password === 1,
    version: userVersion(fields),
  };
}

export async function listManagedUsers(db: D1Database): Promise<ManagedUser[]> {
  const { results } = await db
    .prepare(`${SELECT_MANAGED} ORDER BY u.is_active DESC, lower(u.display_name), u.id`)
    .all<ManagedUserRow>();
  return results.map(toManaged);
}

export async function findManagedUser(db: D1Database, id: string): Promise<ManagedUser | null> {
  const row = await db.prepare(`${SELECT_MANAGED} WHERE u.id = ?`).bind(id).first<ManagedUserRow>();
  return row ? toManaged(row) : null;
}

/** Id pengguna lain yang sudah memakai email ini, kalau ada. */
export async function findUserIdByEmail(db: D1Database, email: string): Promise<string | null> {
  const row = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  return row?.id ?? null;
}

interface Audit {
  id: string;
  userId: string;
  action: string;
  details: Record<string, unknown>;
}

function auditStatement(db: D1Database, entityId: string, audit: Audit, now: string, onlyIfChanged: boolean) {
  return db
    .prepare(
      `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
       SELECT ?, ?, ?, 'user', ?, ?, ?${onlyIfChanged ? ' WHERE changes() = 1' : ''}`,
    )
    .bind(audit.id, audit.userId, audit.action, entityId, JSON.stringify(audit.details), now);
}

export async function insertUser(db: D1Database, id: string, fields: UserFields, audit: Audit, now: string) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, email, display_name, role, organ_id, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, fields.email, fields.displayName, fields.role, fields.organId, fields.isActive ? 1 : 0, now),
    auditStatement(db, id, audit, now, false),
  ]);
}

/**
 * Ubah pengguna hanya kalau isinya masih sama dengan `expected`. false berarti
 * baris sudah diubah orang lain (atau hilang), dan tidak ada yang ditulis.
 */
export async function updateUser(
  db: D1Database,
  id: string,
  expected: UserFields,
  fields: UserFields,
  audit: Audit,
  now: string,
): Promise<boolean> {
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE users SET email = ?, display_name = ?, role = ?, organ_id = ?, is_active = ?
         WHERE id = ? AND email IS ? AND display_name = ? AND role = ? AND organ_id IS ? AND is_active = ?`,
      )
      .bind(
        fields.email,
        fields.displayName,
        fields.role,
        fields.organId,
        fields.isActive ? 1 : 0,
        id,
        expected.email,
        expected.displayName,
        expected.role,
        expected.organId,
        expected.isActive ? 1 : 0,
      ),
    // changes() merujuk ke UPDATE di atas: audit hanya ditulis kalau UPDATE berhasil.
    auditStatement(db, id, audit, now, true),
  ]);
  return update.meta.changes === 1;
}
