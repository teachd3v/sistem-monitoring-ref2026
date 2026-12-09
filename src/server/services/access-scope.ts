import { can, scopedOrganId, type CurrentUser } from '../auth/permissions';
import { forbidden } from '../errors';

export { can, forbidden };

/**
 * Filter organ yang berlaku. Viewer selalu dikunci ke organnya sendiri; meminta
 * organ lain ditolak supaya tidak diam-diam menampilkan data yang berbeda.
 */
export function scopedOrganIdFor(user: CurrentUser, requested?: string | null): string | null {
  const forced = scopedOrganId(user);
  if (forced === null) return requested ?? null;
  if (requested && requested !== forced) throw forbidden();
  return forced;
}
