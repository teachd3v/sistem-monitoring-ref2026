export interface Organ {
  id: string;
  code: string;
  name: string;
}

export interface Campaign {
  id: string;
  name: string;
  organId: string;
  defaultDonationType: string;
  uniqueCode: string | null;
}

export interface DonationType {
  code: string;
  label: string;
}

export async function listOrgans(db: D1Database): Promise<Organ[]> {
  const { results } = await db
    .prepare('SELECT id, code, name FROM organs WHERE is_active = 1 ORDER BY name')
    .all<Organ>();
  return results;
}

export async function listCampaigns(db: D1Database, periodId: string): Promise<Campaign[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, organ_id AS organId, default_donation_type AS defaultDonationType, unique_code AS uniqueCode
       FROM campaigns WHERE period_id = ? AND is_active = 1 ORDER BY name`,
    )
    .bind(periodId)
    .all<Campaign>();
  return results;
}

export async function findCampaign(db: D1Database, id: string): Promise<(Campaign & { periodId: string }) | null> {
  return db
    .prepare(
      `SELECT id, period_id AS periodId, name, organ_id AS organId,
              default_donation_type AS defaultDonationType, unique_code AS uniqueCode
       FROM campaigns WHERE id = ?`,
    )
    .bind(id)
    .first<Campaign & { periodId: string }>();
}

export async function listDonationTypes(db: D1Database): Promise<DonationType[]> {
  const { results } = await db.prepare('SELECT code, label FROM donation_types ORDER BY label').all<DonationType>();
  return results;
}

export async function organExists(db: D1Database, id: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS ok FROM organs WHERE id = ?').bind(id).first()) !== null;
}

export async function donationTypeExists(db: D1Database, code: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS ok FROM donation_types WHERE code = ?').bind(code).first()) !== null;
}
