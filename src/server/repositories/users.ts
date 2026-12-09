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
