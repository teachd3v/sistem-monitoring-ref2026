export const ROLES = ['admin', 'validator', 'finance', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  validator: 'Validator',
  finance: 'Finance',
  viewer: 'Viewer',
};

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
  | 'transactions:import'
  | 'transactions:edit'
  | 'transactions:validate'
  /** Kembalikan transaksi tervalidasi ke pending. Membatalkan penolakan cukup :validate. */
  | 'transactions:reopen'
  | 'activities:read'
  | 'activities:create'
  | 'files:read'
  /** Tambah, ubah, dan nonaktifkan pengguna aplikasi. */
  | 'users:manage'
  /** Tambah dan ubah periode, termasuk logo dan favicon-nya. */
  | 'periods:manage';

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [
    'dashboard:read',
    'transactions:read',
    'transactions:import',
    'transactions:edit',
    'transactions:validate',
    'transactions:reopen',
    'activities:read',
    'activities:create',
    'files:read',
    'users:manage',
    'periods:manage',
  ],
  validator: [
    'dashboard:read',
    'transactions:read',
    'transactions:edit',
    'transactions:validate',
    'activities:read',
    'activities:create',
    'files:read',
  ],
  finance: ['dashboard:read', 'transactions:read', 'transactions:import', 'activities:read', 'activities:create', 'files:read'],
  viewer: ['dashboard:read', 'transactions:read', 'activities:read', 'activities:create', 'files:read'],
};

export function can(user: CurrentUser, permission: Permission): boolean {
  return ROLE_PERMISSIONS[user.role].includes(permission);
}

export function permissionsOf(user: CurrentUser): Permission[] {
  return [...ROLE_PERMISSIONS[user.role]];
}

/**
 * Organ yang wajib dipakai sebagai filter untuk pengguna ini, atau null kalau
 * pengguna boleh melihat semua organ.
 */
export function scopedOrganId(user: CurrentUser): string | null {
  return user.role === 'viewer' ? user.organId : null;
}
