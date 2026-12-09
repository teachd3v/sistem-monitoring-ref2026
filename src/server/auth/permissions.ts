export type Role = 'admin' | 'validator' | 'finance' | 'viewer';

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  /** Organ pengguna. Untuk viewer, semua data dibatasi ke organ ini. */
  organId: string | null;
}

export type Permission =
  | 'dashboard:read'
  | 'transactions:read'
  | 'transactions:validate'
  | 'transactions:reopen'
  | 'events:read'
  | 'partnerships:read'
  | 'files:read';

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [
    'dashboard:read',
    'transactions:read',
    'transactions:validate',
    'transactions:reopen',
    'events:read',
    'partnerships:read',
    'files:read',
  ],
  validator: ['dashboard:read', 'transactions:read', 'transactions:validate', 'events:read', 'partnerships:read', 'files:read'],
  finance: ['dashboard:read', 'transactions:read', 'events:read', 'partnerships:read', 'files:read'],
  viewer: ['dashboard:read', 'transactions:read', 'events:read', 'partnerships:read', 'files:read'],
};

export function can(user: CurrentUser, permission: Permission): boolean {
  return ROLE_PERMISSIONS[user.role].includes(permission);
}

/**
 * Organ yang wajib dipakai sebagai filter untuk pengguna ini, atau null kalau
 * pengguna boleh melihat semua organ.
 */
export function scopedOrganId(user: CurrentUser): string | null {
  return user.role === 'viewer' ? user.organId : null;
}
