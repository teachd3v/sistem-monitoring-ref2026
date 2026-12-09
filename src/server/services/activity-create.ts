import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput } from '../errors';
import {
  AGREEMENT_KINDS,
  DOCUMENTATION_KINDS,
  fileKind,
  MAX_FILE_BYTES,
  MAX_FILES_PER_KIND,
  sniffFileKind,
  type FileKindName,
} from '../files';
import { isCalendarDate } from '../input';
import { findPeriod } from '../repositories/periods';
import { organExists } from '../repositories/reference';
import { can, forbidden } from './access-scope';
import type { Clock } from './transactions';

interface Upload {
  kind: 'documentation' | 'agreement';
  key: string;
  contentType: string;
  bytes: Uint8Array;
  originalName: string;
  sortOrder: number;
}

function text(form: FormData, name: string, label: string, max: number, required = true): string {
  const value = form.get(name);
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed && required) throw invalidInput('Ada isian wajib yang masih kosong.', { [name]: `${label} wajib diisi.` });
  if (trimmed.length > max) throw invalidInput('Ada isian yang terlalu panjang.', { [name]: `Maksimal ${max} karakter.` });
  return trimmed;
}

function date(form: FormData, name: string, label: string): string {
  const value = text(form, name, label, 10);
  if (!isCalendarDate(value)) {
    throw invalidInput('Tanggal tidak valid.', { [name]: `${label} harus tanggal yang benar.` });
  }
  return value;
}

async function readFiles(
  form: FormData,
  field: string,
  kind: Upload['kind'],
  allowed: FileKindName[],
  keyPrefix: string,
  newId: () => string,
): Promise<Upload[]> {
  const files = form.getAll(field).filter((item): item is File => typeof item !== 'string' && item.size > 0);
  if (files.length > MAX_FILES_PER_KIND) {
    throw invalidInput(`Maksimal ${MAX_FILES_PER_KIND} berkas per isian.`, { [field]: `Terpilih ${files.length} berkas.` });
  }
  const uploads: Upload[] = [];
  for (const [index, file] of files.entries()) {
    if (file.size > MAX_FILE_BYTES) {
      throw invalidInput('Ada berkas yang terlalu besar.', { [field]: `${file.name} lebih dari 10 MB.` });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sniffed = sniffFileKind(bytes, file.name);
    if (!sniffed || !allowed.includes(sniffed)) {
      throw invalidInput('Ada berkas yang jenisnya tidak didukung.', {
        [field]: `${file.name} bukan ${allowed.includes('docx') ? 'PDF, Word, atau gambar' : 'gambar atau PDF'}.`,
      });
    }
    const { contentType, extension } = fileKind(sniffed);
    uploads.push({
      kind,
      key: `${keyPrefix}/${newId()}.${extension}`,
      contentType,
      bytes,
      originalName: file.name.slice(0, 200),
      sortOrder: index,
    });
  }
  return uploads;
}

async function storeWithRollback(
  bucket: R2Bucket,
  uploads: Upload[],
  save: () => Promise<unknown>,
) {
  const stored: string[] = [];
  try {
    for (const upload of uploads) {
      await bucket.put(upload.key, upload.bytes, { httpMetadata: { contentType: upload.contentType } });
      stored.push(upload.key);
    }
    await save();
  } catch (error) {
    // Jangan tinggalkan berkas yatim di R2 kalau penyimpanan data gagal.
    if (stored.length > 0) await bucket.delete(stored).catch(cleanup => console.error('Gagal membersihkan R2:', cleanup));
    throw error;
  }
}

function attachmentStatements(
  db: D1Database,
  uploads: Upload[],
  owner: { column: 'event_id' | 'partnership_id'; id: string },
  userId: string,
  now: string,
  newId: () => string,
) {
  return uploads.map(upload =>
    db
      .prepare(
        `INSERT INTO attachments (id, ${owner.column}, kind, r2_key, content_type, size_bytes, original_name, sort_order, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(newId(), owner.id, upload.kind, upload.key, upload.contentType, upload.bytes.byteLength, upload.originalName, upload.sortOrder, userId, now),
  );
}

async function common(db: D1Database, user: CurrentUser, form: FormData) {
  if (!can(user, 'activities:create')) throw forbidden();
  const period = await findPeriod(db);
  if (!period) throw new AppError('conflict', 'Belum ada periode kampanye yang aktif. Hubungi admin.');
  const organId = text(form, 'organId', 'Organ pelaksana', 64);
  if (user.role === 'viewer' && user.organId !== organId) {
    throw new AppError('forbidden', 'Kamu hanya bisa melaporkan kegiatan organmu sendiri.');
  }
  if (!(await organExists(db, organId))) throw invalidInput('Organ tidak dikenal.', { organId: 'Pilih organ yang tersedia.' });
  return { period, organId };
}

const defaultClock: Clock = { now: () => new Date().toISOString(), newId: () => crypto.randomUUID() };

/** Angka di awal teks peserta, mis. "120 santri" → 120. */
export function leadingCount(value: string): number | null {
  const match = value.trim().match(/^(\d{1,7})(?!\d)/);
  return match ? Number(match[1]) : null;
}

export async function createEvent(db: D1Database, bucket: R2Bucket, user: CurrentUser, form: FormData, clock: Clock = defaultClock) {
  const { period, organId } = await common(db, user, form);
  const name = text(form, 'name', 'Nama event', 200);
  const location = text(form, 'location', 'Lokasi', 200);
  const heldOn = date(form, 'heldOn', 'Tanggal pelaksanaan');
  const participants = text(form, 'participants', 'Peserta', 1000);
  const picName = text(form, 'picName', 'PIC report', 120);
  const uploads = await readFiles(form, 'documentation', 'documentation', DOCUMENTATION_KINDS, `${period.code.toLowerCase()}/events`, clock.newId);

  const id = clock.newId();
  const now = clock.now();
  await storeWithRollback(bucket, uploads, () =>
    db.batch([
      db
        .prepare(
          `INSERT INTO events (id, period_id, name, location, held_on, participants, participant_count, organ_id, pic_name, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, period.id, name, location, heldOn, participants, leadingCount(participants), organId, picName, user.id, now),
      ...attachmentStatements(db, uploads, { column: 'event_id', id }, user.id, now, clock.newId),
      db
        .prepare(
          `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
           VALUES (?, ?, 'event.create', 'event', ?, ?, ?)`,
        )
        .bind(clock.newId(), user.id, id, JSON.stringify({ name, files: uploads.length }), now),
    ]),
  );
  return { id, name, attachments: uploads.length };
}

export async function createPartnership(
  db: D1Database,
  bucket: R2Bucket,
  user: CurrentUser,
  form: FormData,
  clock: Clock = defaultClock,
) {
  const { period, organId } = await common(db, user, form);
  const partnerName = text(form, 'partnerName', 'Nama mitra', 200);
  const agreedOn = date(form, 'agreedOn', 'Tanggal kerja sama');
  const picName = text(form, 'picName', 'PIC report', 120);
  const prefix = `${period.code.toLowerCase()}/partnerships`;
  const uploads = [
    ...(await readFiles(form, 'agreement', 'agreement', AGREEMENT_KINDS, prefix, clock.newId)),
    ...(await readFiles(form, 'documentation', 'documentation', DOCUMENTATION_KINDS, prefix, clock.newId)),
  ];

  const id = clock.newId();
  const now = clock.now();
  await storeWithRollback(bucket, uploads, () =>
    db.batch([
      db
        .prepare(
          `INSERT INTO partnerships (id, period_id, partner_name, agreed_on, organ_id, pic_name, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, period.id, partnerName, agreedOn, organId, picName, user.id, now),
      ...attachmentStatements(db, uploads, { column: 'partnership_id', id }, user.id, now, clock.newId),
      db
        .prepare(
          `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
           VALUES (?, ?, 'partnership.create', 'partnership', ?, ?, ?)`,
        )
        .bind(clock.newId(), user.id, id, JSON.stringify({ partnerName, files: uploads.length }), now),
    ]),
  );
  return { id, partnerName, attachments: uploads.length };
}
