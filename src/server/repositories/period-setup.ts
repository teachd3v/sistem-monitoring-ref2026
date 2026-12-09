// Isi satu periode yang disiapkan admin: campaign dan target mingguan.
import type { PeriodAudit } from './periods';

export interface ManagedCampaign {
  id: string;
  periodId: string;
  name: string;
  organId: string;
  defaultDonationType: string;
  uniqueCode: string | null;
  isActive: boolean;
  /** Jumlah transaksi yang memakai campaign ini. */
  transactionCount: number;
}

interface CampaignRow {
  id: string;
  period_id: string;
  name: string;
  organ_id: string;
  default_donation_type: string;
  unique_code: string | null;
  is_active: number;
  transaction_count: number;
}

const toCampaign = (row: CampaignRow): ManagedCampaign => ({
  id: row.id,
  periodId: row.period_id,
  name: row.name,
  organId: row.organ_id,
  defaultDonationType: row.default_donation_type,
  uniqueCode: row.unique_code,
  isActive: row.is_active === 1,
  transactionCount: row.transaction_count,
});

const SELECT_CAMPAIGN = `
  SELECT c.id, c.period_id, c.name, c.organ_id, c.default_donation_type, c.unique_code, c.is_active,
         (SELECT COUNT(*) FROM transactions t WHERE t.campaign_id = c.id) AS transaction_count
    FROM campaigns c`;

export async function listManagedCampaigns(db: D1Database, periodId: string): Promise<ManagedCampaign[]> {
  const { results } = await db.prepare(`${SELECT_CAMPAIGN} WHERE c.period_id = ? ORDER BY c.is_active DESC, c.name`).bind(periodId).all<CampaignRow>();
  return results.map(toCampaign);
}

export async function findManagedCampaign(db: D1Database, id: string): Promise<ManagedCampaign | null> {
  const row = await db.prepare(`${SELECT_CAMPAIGN} WHERE c.id = ?`).bind(id).first<CampaignRow>();
  return row ? toCampaign(row) : null;
}

/** Campaign lain di periode yang sama yang sudah memakai nama (tanpa beda huruf besar) atau kode unik ini. */
export async function findCampaignClash(db: D1Database, periodId: string, name: string, uniqueCode: string | null, exceptId: string | null) {
  const row = await db
    .prepare(
      `SELECT
         MAX(CASE WHEN lower(name) = lower(?2) THEN 1 ELSE 0 END) AS name_taken,
         MAX(CASE WHEN ?3 IS NOT NULL AND unique_code = ?3 THEN name END) AS code_owner
       FROM campaigns WHERE period_id = ?1 AND id IS NOT ?4`,
    )
    .bind(periodId, name, uniqueCode, exceptId)
    .first<{ name_taken: number | null; code_owner: string | null }>();
  return { nameTaken: row?.name_taken === 1, codeOwner: row?.code_owner ?? null };
}

export async function organIsActive(db: D1Database, id: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 FROM organs WHERE id = ? AND is_active = 1').bind(id).first()) !== null;
}

export async function donationTypeExists(db: D1Database, code: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 FROM donation_types WHERE code = ?').bind(code).first()) !== null;
}

function auditStatement(db: D1Database, entityType: string, entityId: string, audit: PeriodAudit, now: string) {
  return db
    .prepare(
      `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(audit.id, audit.userId, audit.action, entityType, entityId, audit.details ? JSON.stringify(audit.details) : null, now);
}

export interface CampaignFields {
  name: string;
  organId: string;
  defaultDonationType: string;
  uniqueCode: string | null;
  isActive: boolean;
}

export async function insertCampaign(db: D1Database, campaign: CampaignFields & { id: string; periodId: string }, audit: PeriodAudit, now: string) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO campaigns (id, period_id, name, organ_id, default_donation_type, unique_code, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        campaign.id,
        campaign.periodId,
        campaign.name,
        campaign.organId,
        campaign.defaultDonationType,
        campaign.uniqueCode,
        campaign.isActive ? 1 : 0,
        now,
      ),
    auditStatement(db, 'campaign', campaign.id, audit, now),
  ]);
}

export async function saveCampaign(db: D1Database, id: string, fields: CampaignFields, audit: PeriodAudit, now: string) {
  await db.batch([
    db
      .prepare('UPDATE campaigns SET name = ?, organ_id = ?, default_donation_type = ?, unique_code = ?, is_active = ? WHERE id = ?')
      .bind(fields.name, fields.organId, fields.defaultDonationType, fields.uniqueCode, fields.isActive ? 1 : 0, id),
    auditStatement(db, 'campaign', id, audit, now),
  ]);
}

/**
 * Salin campaign aktif dari periode lain. Campaign yang namanya sudah ada dilewati; kode unik
 * yang sudah dipakai di periode tujuan dikosongkan supaya tidak bentrok.
 */
export async function copyCampaigns(db: D1Database, fromPeriodId: string, toPeriodId: string, newId: () => string, audit: PeriodAudit, now: string) {
  const { results: source } = await db
    .prepare('SELECT name, organ_id, default_donation_type, unique_code FROM campaigns WHERE period_id = ? AND is_active = 1 ORDER BY name')
    .bind(fromPeriodId)
    .all<{ name: string; organ_id: string; default_donation_type: string; unique_code: string | null }>();
  const { results: existing } = await db
    .prepare('SELECT lower(name) AS name, unique_code FROM campaigns WHERE period_id = ?')
    .bind(toPeriodId)
    .all<{ name: string; unique_code: string | null }>();
  const names = new Set(existing.map(row => row.name));
  const codes = new Set(existing.map(row => row.unique_code).filter(Boolean));
  const inserts: D1PreparedStatement[] = [];
  let codesCleared = 0;
  for (const row of source) {
    if (names.has(row.name.toLowerCase())) continue;
    names.add(row.name.toLowerCase());
    let code = row.unique_code;
    if (code && codes.has(code)) {
      code = null;
      codesCleared++;
    }
    if (code) codes.add(code);
    inserts.push(
      db
        .prepare(
          `INSERT INTO campaigns (id, period_id, name, organ_id, default_donation_type, unique_code, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .bind(newId(), toPeriodId, row.name, row.organ_id, row.default_donation_type, code, now),
    );
  }
  const copied = inserts.length;
  if (copied > 0) {
    await db.batch([...inserts, auditStatement(db, 'period', toPeriodId, { ...audit, details: { fromPeriodId, copied, codesCleared } }, now)]);
  }
  return { copied, skipped: source.length - copied, codesCleared };
}

export interface TargetRow {
  label: string;
  startsOn: string;
  endsOn: string;
  cumulativeTarget: number;
}

/** Ganti seluruh target mingguan periode sekaligus. */
export async function replaceTargets(db: D1Database, periodId: string, targets: TargetRow[], newId: () => string, audit: PeriodAudit, now: string) {
  await db.batch([
    db.prepare('DELETE FROM period_targets WHERE period_id = ?').bind(periodId),
    ...targets.map(target =>
      db
        .prepare('INSERT INTO period_targets (id, period_id, label, starts_on, ends_on, cumulative_target) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId(), periodId, target.label, target.startsOn, target.endsOn, target.cumulativeTarget),
    ),
    auditStatement(db, 'period', periodId, audit, now),
  ]);
}

export async function countSetup(db: D1Database, periodId: string) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM campaigns WHERE period_id = ?1 AND is_active = 1) AS campaigns,
              (SELECT COUNT(*) FROM period_targets WHERE period_id = ?1) AS targets`,
    )
    .bind(periodId)
    .first<{ campaigns: number; targets: number }>();
  return { campaigns: row?.campaigns ?? 0, targets: row?.targets ?? 0 };
}

/** Jadikan satu periode aktif; periode aktif sebelumnya otomatis tidak aktif lagi. */
export async function activatePeriod(db: D1Database, periodId: string, audit: PeriodAudit, now: string) {
  await db.batch([
    db.prepare('UPDATE periods SET is_active = 0 WHERE is_active = 1 AND id <> ?').bind(periodId),
    db.prepare('UPDATE periods SET is_active = 1 WHERE id = ?').bind(periodId),
    auditStatement(db, 'period', periodId, audit, now),
  ]);
}
