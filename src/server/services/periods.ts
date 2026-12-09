import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput, notFound } from '../errors';
import { sniffFileKind } from '../files';
import { bodyText, isCalendarDate } from '../input';
import {
  ASSET_PREFIX,
  BRANDING_KINDS,
  brandingKey,
  brandingVersion,
  countRecordsOutside,
  findBrandingKey,
  findBrandingKeyById,
  findPeriod,
  findPeriodById,
  insertPeriod,
  listPeriods,
  periodCodeExists,
  saveBrandingKey,
  savePeriod,
  type BrandingKind,
  type Period,
  type PeriodFields,
} from '../repositories/periods';
import { countSetup } from '../repositories/period-setup';
import { can, forbidden } from './access-scope';
import type { Clock } from './transactions';

const defaultClock: Clock = { now: () => new Date().toISOString(), newId: () => crypto.randomUUID() };

const CODE_PATTERN = /^[A-Z0-9]{3,20}$/;
const MAX_TARGET = 1_000_000_000_000_000;
export const MAX_BRANDING_BYTES = 2 * 1024 * 1024;

/** Ukuran hasil olahan: logo tampil setinggi 64 px, jadi 128 px tetap tajam di layar rapat. */
const LOGO_MAX_HEIGHT = 128;
const LOGO_MAX_WIDTH = 512;
const FAVICON_SIZE = 64;
const MIN_SOURCE_PX = 32;

const KIND_LABEL: Record<BrandingKind, string> = { logo: 'Logo', favicon: 'Favicon' };

function requireManager(user: CurrentUser) {
  if (!can(user, 'periods:manage')) throw forbidden();
}

function readTarget(body: Record<string, unknown>): number {
  const raw = body.targetAmount;
  const value = typeof raw === 'string' ? Number(raw.replace(/[.\s]/g, '')) : raw;
  if (raw === undefined || raw === null || raw === '') throw invalidInput('Ada isian wajib yang masih kosong.', { targetAmount: 'Wajib diisi.' });
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_TARGET) {
    throw invalidInput('Periksa lagi isian yang ditandai.', { targetAmount: 'Isi angka rupiah bulat, tanpa koma.' });
  }
  return value;
}

function readFields(body: Record<string, unknown>): PeriodFields {
  const errors: Record<string, string> = {};
  const name = bodyText(body, 'name', { max: 100 });
  if (!name) errors.name = 'Wajib diisi.';
  else if (name.length < 3) errors.name = 'Minimal 3 karakter.';
  const dates: Record<'startsOn' | 'endsOn', string> = { startsOn: '', endsOn: '' };
  for (const field of ['startsOn', 'endsOn'] as const) {
    const value = bodyText(body, field);
    if (!value) errors[field] = 'Wajib diisi.';
    else if (!isCalendarDate(value)) errors[field] = 'Tanggal tidak valid.';
    else dates[field] = value;
  }
  if (dates.startsOn && dates.endsOn && dates.endsOn < dates.startsOn) errors.endsOn = 'Harus sama atau setelah tanggal mulai.';
  let targetAmount = 0;
  try {
    targetAmount = readTarget(body);
  } catch (error) {
    if (error instanceof AppError && error.details?.targetAmount) errors.targetAmount = error.details.targetAmount;
    else throw error;
  }
  if (Object.keys(errors).length > 0) throw invalidInput('Periksa lagi isian yang ditandai.', errors);
  return { name: name!, startsOn: dates.startsOn, endsOn: dates.endsOn, targetAmount };
}

export interface PeriodSummary extends Period {
  campaignCount: number;
  targetCount: number;
}

export async function listPeriodsFor(db: D1Database, user: CurrentUser): Promise<PeriodSummary[]> {
  requireManager(user);
  const periods = await listPeriods(db);
  return Promise.all(
    periods.map(async period => {
      const setup = await countSetup(db, period.id);
      return { ...period, campaignCount: setup.campaigns, targetCount: setup.targets };
    }),
  );
}

/** Periode baru selalu tidak aktif; periode aktif tetap yang lama sampai diganti. */
export async function createPeriod(db: D1Database, user: CurrentUser, body: Record<string, unknown>, clock: Clock = defaultClock): Promise<Period> {
  requireManager(user);
  const rawCode = bodyText(body, 'code', { max: 20 });
  const code = rawCode?.toUpperCase() ?? '';
  let fields: PeriodFields | null = null;
  const errors: Record<string, string> = {};
  if (!code) errors.code = 'Wajib diisi.';
  else if (!CODE_PATTERN.test(code)) errors.code = 'Pakai 3–20 huruf atau angka tanpa spasi, mis. REF2027.';
  try {
    fields = readFields(body);
  } catch (error) {
    if (!(error instanceof AppError) || !error.details) throw error;
    Object.assign(errors, error.details);
  }
  if (Object.keys(errors).length > 0) throw invalidInput('Periksa lagi isian yang ditandai.', errors);
  if (await periodCodeExists(db, code)) throw invalidInput('Kode periode sudah dipakai.', { code: `Kode ${code} sudah ada.` });

  const id = clock.newId();
  const now = clock.now();
  await insertPeriod(db, { id, code, ...fields! }, { id: clock.newId(), userId: user.id, action: 'period.create', details: { code, ...fields } }, now);
  return (await findPeriodById(db, id))!;
}

export async function updatePeriodFor(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = defaultClock,
): Promise<Period> {
  requireManager(user);
  const before = await findPeriodById(db, id);
  if (!before) throw notFound('Periode');
  const fields = readFields(body);
  if (fields.startsOn !== before.startsOn || fields.endsOn !== before.endsOn) {
    const outside = await countRecordsOutside(db, id, fields.startsOn, fields.endsOn);
    if (outside > 0) {
      throw invalidInput(`Ada ${outside} transaksi, event, atau kemitraan yang tanggalnya di luar rentang baru. Lebarkan rentangnya.`, {
        startsOn: 'Rentang terlalu sempit.',
        endsOn: 'Rentang terlalu sempit.',
      });
    }
  }
  const changes = Object.fromEntries(
    (Object.keys(fields) as (keyof PeriodFields)[]).filter(key => fields[key] !== before[key]).map(key => [key, { from: before[key], to: fields[key] }]),
  );
  if (Object.keys(changes).length > 0) {
    await savePeriod(db, id, fields, { id: clock.newId(), userId: user.id, action: 'period.update', details: changes }, clock.now());
  }
  return (await findPeriodById(db, id))!;
}

function readKind(value: FormDataEntryValue | null): BrandingKind {
  if (typeof value === 'string' && (BRANDING_KINDS as readonly string[]).includes(value)) return value as BrandingKind;
  throw invalidInput('Jenis gambar tidak dikenal.');
}

async function processImage(images: ImagesBinding, kind: BrandingKind, bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const stream = () => new Blob([bytes]).stream();
  let info: Awaited<ReturnType<ImagesBinding['info']>>;
  try {
    info = await images.info(stream());
  } catch {
    throw invalidInput('Gambar tidak bisa dibaca. Coba simpan ulang sebagai PNG.', { file: 'Gambar rusak atau tidak didukung.' });
  }
  if ('width' in info && (info.width < MIN_SOURCE_PX || info.height < MIN_SOURCE_PX)) {
    throw invalidInput(`Gambar terlalu kecil.`, { file: `Minimal ${MIN_SOURCE_PX}×${MIN_SOURCE_PX} piksel; ini ${info.width}×${info.height}.` });
  }
  try {
    const result =
      kind === 'logo'
        ? await images
            .input(stream())
            .transform({ height: LOGO_MAX_HEIGHT, width: LOGO_MAX_WIDTH, fit: 'scale-down' })
            .output({ format: 'image/webp', quality: 90 })
        : await images
            .input(stream())
            .transform({ width: FAVICON_SIZE, height: FAVICON_SIZE, fit: 'contain' })
            .output({ format: 'image/png' });
    return await result.response().arrayBuffer();
  } catch (error) {
    console.error('Gambar branding gagal diolah:', error instanceof Error ? error.message : error);
    throw invalidInput('Gambar gagal diolah. Coba gambar lain atau simpan ulang sebagai PNG.', { file: 'Gagal diolah.' });
  }
}

/**
 * Ganti atau hapus logo/favicon satu periode. Gambar diolah dulu (dikecilkan, diubah ke
 * WebP/PNG) supaya ringan, lalu disimpan dengan kunci baru; berkas lama dihapus.
 */
export async function updateBranding(
  db: D1Database,
  bucket: R2Bucket,
  images: ImagesBinding,
  user: CurrentUser,
  id: string,
  form: FormData,
  clock: Clock = defaultClock,
): Promise<Period> {
  requireManager(user);
  const period = await findPeriodById(db, id);
  if (!period) throw notFound('Periode');
  const kind = readKind(form.get('kind'));
  const previous = await findBrandingKeyById(db, id, kind);
  const now = clock.now();

  if (form.get('remove') === '1') {
    await saveBrandingKey(db, id, kind, null, { id: clock.newId(), userId: user.id, action: `period.${kind}_remove`, details: null }, now);
  } else {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) throw invalidInput('Pilih gambar dulu.', { file: 'Wajib diisi.' });
    if (file.size > MAX_BRANDING_BYTES) throw invalidInput('Gambar terlalu besar.', { file: 'Maksimal 2 MB.' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sniffed = sniffFileKind(bytes, file.name);
    if (sniffed !== 'png' && sniffed !== 'jpeg' && sniffed !== 'webp') {
      throw invalidInput('Format gambar tidak didukung.', { file: 'Pakai PNG, JPG, atau WebP.' });
    }
    const processed = await processImage(images, kind, bytes);
    const extension = kind === 'logo' ? 'webp' : 'png';
    const key = brandingKey(id, kind, clock.newId(), extension);
    await bucket.put(key, processed, {
      httpMetadata: { contentType: kind === 'logo' ? 'image/webp' : 'image/png' },
    });
    try {
      await saveBrandingKey(
        db,
        id,
        kind,
        key,
        { id: clock.newId(), userId: user.id, action: `period.${kind}_update`, details: { originalName: file.name.slice(0, 200), size: file.size } },
        now,
      );
    } catch (error) {
      await bucket.delete(key).catch(() => undefined);
      throw error;
    }
  }
  // Berkas lama tidak dipakai lagi. Kalau gagal dihapus, hanya jadi sampah kecil di R2.
  if (previous && !previous.startsWith(ASSET_PREFIX)) {
    await bucket.delete(previous).catch(error => console.warn(`${KIND_LABEL[kind]} lama gagal dihapus:`, previous, error));
  }
  return (await findPeriodById(db, id))!;
}

export interface BrandingFile {
  body: ReadableStream;
  contentType: string;
  etag: string;
  /** true kalau URL yang diminta memuat versi terbaru, jadi boleh di-cache lama. */
  current: boolean;
}

/** Logo/favicon untuk rute publik. Hanya berkas branding yang bisa dibaca dari sini. */
export async function openBranding(
  db: D1Database,
  bucket: R2Bucket,
  code: string,
  kind: string,
  requestedVersion: string | null,
): Promise<BrandingFile> {
  if (!(BRANDING_KINDS as readonly string[]).includes(kind)) throw notFound('Gambar');
  const key = await findBrandingKey(db, code, kind as BrandingKind);
  if (!key || key.startsWith(ASSET_PREFIX)) throw notFound('Gambar');
  const object = await bucket.get(key);
  if (!object) {
    console.error('Gambar branding ada di D1 tapi tidak ada di R2:', key);
    throw notFound('Gambar');
  }
  return {
    body: object.body,
    contentType: object.httpMetadata?.contentType ?? 'application/octet-stream',
    etag: object.httpEtag,
    current: requestedVersion === brandingVersion(key),
  };
}

/** Nama, logo, dan favicon periode aktif; dipakai halaman login dan favicon sebelum login. */
export async function activeBranding(db: D1Database) {
  const period = await findPeriod(db);
  return { name: period?.name ?? null, logoUrl: period?.logoUrl ?? null, faviconUrl: period?.faviconUrl ?? null };
}
