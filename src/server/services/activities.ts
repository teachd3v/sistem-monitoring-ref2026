import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { findStoredFile, listEvents, listPartnerships } from '../repositories/activities';
import { findPeriod } from '../repositories/periods';
import { can, forbidden, scopedOrganIdFor } from './access-scope';

export interface ActivityQuery {
  periodCode?: string | null;
  organId?: string | null;
  search?: string | null;
}

type Page = { page: number; pageSize: number; limit: number; offset: number };

async function resolveFilter(db: D1Database, user: CurrentUser, query: ActivityQuery) {
  const period = await findPeriod(db, query.periodCode);
  if (!period) throw notFound('Periode');
  return { periodId: period.id, organId: scopedOrganIdFor(user, query.organId), search: query.search };
}

function paged<T>(result: { items: T[]; total: number }, page: Page) {
  return {
    ...result,
    page: page.page,
    pageSize: page.pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / page.pageSize)),
  };
}

export async function listEventsFor(db: D1Database, user: CurrentUser, query: ActivityQuery, page: Page) {
  if (!can(user, 'activities:read')) throw forbidden();
  return paged(await listEvents(db, await resolveFilter(db, user, query), page), page);
}

export async function listPartnershipsFor(db: D1Database, user: CurrentUser, query: ActivityQuery, page: Page) {
  if (!can(user, 'activities:read')) throw forbidden();
  return paged(await listPartnerships(db, await resolveFilter(db, user, query), page), page);
}

/** Ambil berkas dari R2 setelah memastikan pengguna boleh melihatnya. */
export async function openStoredFile(db: D1Database, bucket: R2Bucket, user: CurrentUser, key: string) {
  if (!can(user, 'files:read')) throw forbidden();
  const file = await findStoredFile(db, key);
  // Berkas organ lain dilaporkan "tidak ditemukan" supaya keberadaannya tidak bocor.
  if (!file) throw notFound('Berkas');
  if (user.role === 'viewer' && file.organId !== user.organId) throw notFound('Berkas');

  const object = await bucket.get(file.key);
  if (!object) {
    console.error('Berkas ada di D1 tapi tidak ada di R2:', file.key);
    throw notFound('Berkas');
  }
  return { file, object };
}
