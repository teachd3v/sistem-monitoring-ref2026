export type BrandingKind = 'logo' | 'favicon';
export const BRANDING_KINDS: readonly BrandingKind[] = ['logo', 'favicon'];

export interface Period {
  id: string;
  code: string;
  name: string;
  startsOn: string;
  endsOn: string;
  targetAmount: number;
  timezone: string;
  isActive: boolean;
  /** null kalau periode ini belum punya logo. */
  logoUrl: string | null;
  faviconUrl: string | null;
}

export interface PeriodTarget {
  label: string;
  startsOn: string;
  endsOn: string;
  cumulativeTarget: number;
}

interface PeriodRow {
  id: string;
  code: string;
  name: string;
  starts_on: string;
  ends_on: string;
  target_amount: number;
  timezone: string;
  is_active: number;
  logo_key: string | null;
  favicon_key: string | null;
}

const PERIOD_COLUMNS = 'id, code, name, starts_on, ends_on, target_amount, timezone, is_active, logo_key, favicon_key';

/** Berkas bawaan aplikasi (folder public), bukan objek R2. */
export const ASSET_PREFIX = 'asset:';

/** Kunci R2 baru untuk setiap upload, jadi URL-nya bisa di-cache selamanya. */
export const brandingKey = (periodId: string, kind: BrandingKind, id: string, extension: string) =>
  `branding/${periodId}/${kind}/${id}.${extension}`;

/** Versi = nama berkas tanpa ekstensi; berubah setiap kali logo diganti. */
export const brandingVersion = (key: string) => key.slice(key.lastIndexOf('/') + 1).replace(/.[a-z0-9]+$/i, '');

export function brandingUrl(code: string, kind: BrandingKind, key: string | null): string | null {
  if (!key) return null;
  if (key.startsWith(ASSET_PREFIX)) return key.slice(ASSET_PREFIX.length);
  return `/api/branding/${encodeURIComponent(code)}/${kind}?v=${encodeURIComponent(brandingVersion(key))}`;
}

function toPeriod(row: PeriodRow): Period {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    targetAmount: row.target_amount,
    timezone: row.timezone,
    isActive: row.is_active === 1,
    logoUrl: brandingUrl(row.code, 'logo', row.logo_key),
    faviconUrl: brandingUrl(row.code, 'favicon', row.favicon_key),
  };
}

export async function listPeriods(db: D1Database): Promise<Period[]> {
  const { results } = await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods ORDER BY starts_on DESC`).all<PeriodRow>();
  return results.map(toPeriod);
}

/** Periode menurut kode, atau periode aktif kalau kode kosong. */
export async function findPeriod(db: D1Database, code?: string | null): Promise<Period | null> {
  const row = code
    ? await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE code = ?`).bind(code).first<PeriodRow>()
    : await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE is_active = 1`).first<PeriodRow>();
  return row ? toPeriod(row) : null;
}

export async function listPeriodTargets(db: D1Database, periodId: string): Promise<PeriodTarget[]> {
  const { results } = await db
    .prepare(
      'SELECT label, starts_on, ends_on, cumulative_target FROM period_targets WHERE period_id = ? ORDER BY starts_on',
    )
    .bind(periodId)
    .all<{ label: string; starts_on: string; ends_on: string; cumulative_target: number }>();
  return results.map(row => ({
    label: row.label,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    cumulativeTarget: row.cumulative_target,
  }));
}

export async function findPeriodById(db: D1Database, id: string): Promise<Period | null> {
  const row = await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE id = ?`).bind(id).first<PeriodRow>();
  return row ? toPeriod(row) : null;
}

export async function findBrandingKey(db: D1Database, code: string, kind: BrandingKind): Promise<string | null> {
  const column = kind === 'logo' ? 'logo_key' : 'favicon_key';
  const row = await db.prepare(`SELECT ${column} AS key FROM periods WHERE code = ?`).bind(code).first<{ key: string | null }>();
  return row?.key ?? null;
}

export async function findBrandingKeyById(db: D1Database, id: string, kind: BrandingKind): Promise<string | null> {
  const column = kind === 'logo' ? 'logo_key' : 'favicon_key';
  const row = await db.prepare(`SELECT ${column} AS key FROM periods WHERE id = ?`).bind(id).first<{ key: string | null }>();
  return row?.key ?? null;
}

export async function periodCodeExists(db: D1Database, code: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 FROM periods WHERE code = ?').bind(code).first()) !== null;
}

/** Jumlah transaksi, event, dan kemitraan periode ini yang tanggalnya di luar rentang baru. */
export async function countRecordsOutside(db: D1Database, periodId: string, startsOn: string, endsOn: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM transactions WHERE period_id = ?1 AND (substr(transacted_at, 1, 10) < ?2 OR substr(transacted_at, 1, 10) > ?3))
       + (SELECT COUNT(*) FROM events WHERE period_id = ?1 AND (held_on < ?2 OR held_on > ?3))
       + (SELECT COUNT(*) FROM partnerships WHERE period_id = ?1 AND (agreed_on < ?2 OR agreed_on > ?3)) AS total`,
    )
    .bind(periodId, startsOn, endsOn)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export interface PeriodAudit {
  id: string;
  userId: string;
  action: string;
  details: Record<string, unknown> | null;
}

function auditStatement(db: D1Database, periodId: string, audit: PeriodAudit, now: string) {
  return db
    .prepare(
      `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, 'period', ?, ?, ?)`,
    )
    .bind(audit.id, audit.userId, audit.action, periodId, audit.details ? JSON.stringify(audit.details) : null, now);
}

export interface PeriodFields {
  name: string;
  startsOn: string;
  endsOn: string;
  targetAmount: number;
}

export async function insertPeriod(db: D1Database, period: PeriodFields & { id: string; code: string }, audit: PeriodAudit, now: string) {
  await db.batch([
    db
      .prepare('INSERT INTO periods (id, code, name, starts_on, ends_on, target_amount, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
      .bind(period.id, period.code, period.name, period.startsOn, period.endsOn, period.targetAmount, now),
    auditStatement(db, period.id, audit, now),
  ]);
}

export async function savePeriod(db: D1Database, id: string, fields: PeriodFields, audit: PeriodAudit, now: string) {
  await db.batch([
    db
      .prepare('UPDATE periods SET name = ?, starts_on = ?, ends_on = ?, target_amount = ? WHERE id = ?')
      .bind(fields.name, fields.startsOn, fields.endsOn, fields.targetAmount, id),
    auditStatement(db, id, audit, now),
  ]);
}

export async function saveBrandingKey(db: D1Database, id: string, kind: BrandingKind, key: string | null, audit: PeriodAudit, now: string) {
  const column = kind === 'logo' ? 'logo_key' : 'favicon_key';
  await db.batch([db.prepare(`UPDATE periods SET ${column} = ? WHERE id = ?`).bind(key, id), auditStatement(db, id, audit, now)]);
}
