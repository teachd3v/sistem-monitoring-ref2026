import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { findStoredFile, listEvents, listPartnerships } from '../repositories/activities';
import { findPeriod } from '../repositories/periods';
import { can, forbidden, scopedOrganIdFor } from './access-scope';

export interface ActivityQuery {
  periodCode?: string | null;
  organId?: string | null;
  from?: string | null;
  to?: string | null;
  search?: string | null;
}

type Page = { page: number; pageSize: number; limit: number; offset: number };

async function resolveFilter(db: D1Database, user: CurrentUser, query: ActivityQuery) {
  const period = await findPeriod(db, query.periodCode);
  if (!period) throw notFound('Periode');
  return { periodId: period.id, organId: scopedOrganIdFor(user, query.organId), from: query.from, to: query.to, search: query.search };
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

/** Data berkas di D1, setelah memastikan pengguna boleh melihatnya. */
async function authorizedFile(db: D1Database, user: CurrentUser, key: string) {
  if (!can(user, 'files:read')) throw forbidden();
  const file = await findStoredFile(db, key);
  // Berkas organ lain dilaporkan "tidak ditemukan" supaya keberadaannya tidak bocor.
  if (!file) throw notFound('Berkas');
  if (user.role === 'viewer' && file.organId !== user.organId) throw notFound('Berkas');
  return file;
}

/** Ambil berkas dari R2 setelah memastikan pengguna boleh melihatnya. */
export async function openStoredFile(db: D1Database, bucket: R2Bucket, user: CurrentUser, key: string) {
  const file = await authorizedFile(db, user, key);
  const object = await bucket.get(file.key);
  if (!object) {
    console.error('Berkas ada di D1 tapi tidak ada di R2:', file.key);
    throw notFound('Berkas');
  }
  return { file, object };
}

export const THUMBNAIL_SIZE = 160;
/** Foto mini disimpan di luar tabel attachments, jadi tidak bisa dibuka lewat key-nya sendiri. */
export const thumbnailKey = (key: string) => `thumbs/${key}`;

export interface ThumbnailResult {
  contentType: string;
  body: ReadableStream | ArrayBuffer;
  etag: string;
}

/**
 * Foto mini persegi 160 px untuk daftar. Dibuat sekali lewat Images binding lalu disimpan
 * di R2, sehingga tiap foto hanya ditransformasi satu kali. Kalau bukan gambar atau
 * transformasinya gagal, foto asli yang dikirim supaya daftar tetap tampil.
 */
export async function openThumbnail(
  db: D1Database,
  bucket: R2Bucket,
  images: ImagesBinding,
  user: CurrentUser,
  key: string,
): Promise<ThumbnailResult> {
  const file = await authorizedFile(db, user, key);
  const original = async (): Promise<ThumbnailResult> => {
    const object = await bucket.get(file.key);
    if (!object) {
      console.error('Berkas ada di D1 tapi tidak ada di R2:', file.key);
      throw notFound('Berkas');
    }
    return { contentType: file.contentType, body: object.body, etag: object.httpEtag };
  };
  if (!file.contentType.startsWith('image/')) return original();

  const cached = await bucket.get(thumbnailKey(file.key));
  if (cached) return { contentType: 'image/webp', body: cached.body, etag: cached.httpEtag };

  const source = await bucket.get(file.key);
  if (!source) {
    console.error('Berkas ada di D1 tapi tidak ada di R2:', file.key);
    throw notFound('Berkas');
  }
  try {
    const result = await images
      .input(source.body)
      .transform({ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE, fit: 'cover' })
      .output({ format: 'image/webp', quality: 75 });
    const bytes = await result.response().arrayBuffer();
    const stored = await bucket.put(thumbnailKey(file.key), bytes, { httpMetadata: { contentType: 'image/webp' } });
    return { contentType: 'image/webp', body: bytes, etag: stored?.httpEtag ?? '' };
  } catch (error) {
    console.warn('Foto mini gagal dibuat, foto asli dipakai:', file.key, error instanceof Error ? error.message : error);
    return original();
  }
}
